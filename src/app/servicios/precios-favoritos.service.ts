import { Injectable, inject } from '@angular/core';
import { Observable, catchError, combineLatest, forkJoin, map, of, switchMap } from 'rxjs';
import { Gasolinera } from '../clases/gasolinera';
import { productoDeCombustible } from '../clases/combustibles';
import { diaIsoDeFechaApi, diaSiNoEsHoy } from '../clases/fecha-api';
import { comoNombrePropio, mapearGasolineras } from '../clases/mapeo';
import { PuntoSerie, puntosDe, resumirSerie } from '../compartido/ficha-gasolinera/historico.util';
import { ApiGasolinerasService, CAMPO_PRECIO_PRODUCTO } from './api-gasolineras.service';
import { HistoricoService } from './historico.service';

/** Precio de hoy de un favorito y cuánto ha cambiado en la última semana. */
export interface PrecioFavorito {
  /**
   * `listo`: hay precio de hoy. `sin-precio`: la API no trae esa gasolinera con ese combustible
   * (cerró o dejó de venderlo). `error`: no se pudo consultar.
   */
  estado: 'listo' | 'sin-precio' | 'error';
  precioHoy: number | null;
  /** En euros, positiva si ha subido; null si el histórico no llega a una semana. */
  variacionSemana: number | null;
  /**
   * Día de los precios («16 de diciembre») si no son de hoy: cuando el Ministerio no publica el
   * listado del momento, la API entrega el del último día publicado.
   */
  dia: string | null;
}

/** Clave de un favorito: las coordenadas, que es como los identifica FavoritosService. */
export const claveFavorito = (g: Pick<Gasolinera, 'latitud' | 'longitud'>) => `${g.latitud}|${g.longitud}`;

/** Fecha de hoy en España, en el formato de las fechas del histórico (aaaa-mm-dd). */
export function hoyEnEspana(ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(ahora);
}

/**
 * Variación de la semana medida desde hoy: el precio de hoy se añade como último punto de la
 * serie. Sin él, la referencia sería el último día recolectado, que puede ir con retraso.
 */
export function variacionSemanal(puntos: readonly PuntoSerie[], precioHoy: number, hoy: string): number | null {
  const anteriores = puntos.filter(p => p.fecha < hoy);
  return resumirSerie([...anteriores, { fecha: hoy, precio: precioHoy }])?.diferencia ?? null;
}

@Injectable({
  providedIn: 'root'
})
export class PreciosFavoritosService {
  private readonly api = inject(ApiGasolinerasService);
  private readonly historico = inject(HistoricoService);

  /**
   * Precio de hoy y tendencia de cada favorito, por su clave. Pide cada provincia y combustible
   * una sola vez, aunque haya varios favoritos en ella; las respuestas ya pasan por la caché de
   * media hora de la API.
   */
  consultar(favoritos: readonly Gasolinera[]): Observable<Map<string, PrecioFavorito>> {
    if (favoritos.length === 0) {
      return of(new Map());
    }
    return this.conProvincia(favoritos).pipe(
      switchMap(conProvincia => {
        const grupos = new Map<string, Gasolinera[]>();
        for (const favorito of conProvincia) {
          const clave = `${favorito.idProvincia ?? ''}/${productoDeCombustible(favorito.gasolina)}`;
          grupos.set(clave, [...(grupos.get(clave) ?? []), favorito]);
        }
        return forkJoin([...grupos.entries()].map(([clave, grupo]) => this.consultarGrupo(clave, grupo)));
      }),
      map(resultados => new Map(resultados.flat()))
    );
  }

  /**
   * Los favoritos guardados antes de existir `idProvincia` lo deducen del nombre de su provincia,
   * que coincide con el del listado de provincias (comprobado en las 52).
   */
  private conProvincia(favoritos: readonly Gasolinera[]): Observable<Gasolinera[]> {
    if (favoritos.every(f => f.idProvincia)) {
      return of([...favoritos]);
    }
    return this.api.getProvincias().pipe(
      map(provincias => {
        const porNombre = new Map(provincias.map(p => [comoNombrePropio(p.Provincia), p.IDPovincia]));
        return favoritos.map(f => (f.idProvincia ? f : { ...f, idProvincia: porNombre.get(f.provincia) }));
      }),
      catchError(() => of([...favoritos]))
    );
  }

  private consultarGrupo(clave: string, grupo: readonly Gasolinera[]): Observable<[string, PrecioFavorito][]> {
    const [idProvincia, idProducto] = clave.split('/');
    const fallo = (): [string, PrecioFavorito][] =>
      grupo.map(f => [claveFavorito(f), { estado: 'error', precioHoy: null, variacionSemana: null, dia: null }]);
    if (!idProvincia) {
      return of(fallo());
    }

    return this.api.getGasolinerasProvinciaProducto(idProvincia, idProducto).pipe(
      map(respuesta => {
        const dia = diaSiNoEsHoy(respuesta.Fecha ?? '', new Date());
        const diaIso = diaIsoDeFechaApi(respuesta.Fecha ?? '') ?? hoyEnEspana();
        const hoy = mapearGasolineras(respuesta.ListaEESSPrecio, CAMPO_PRECIO_PRODUCTO);
        const porId = new Map(hoy.filter(g => g.id).map(g => [g.id, g.precio]));
        const porCoordenadas = new Map(hoy.map(g => [claveFavorito(g), g.precio]));
        return grupo.map(f => ({
          dia,
          diaIso,
          favorito: f,
          precio: (f.id ? porId.get(f.id) : undefined) ?? porCoordenadas.get(claveFavorito(f)) ?? null
        }));
      }),
      switchMap(precios => combineLatest(precios.map(({ dia, diaIso, favorito, precio }) =>
        this.tendencia(favorito, idProducto, precio, diaIso).pipe(
          map((variacion): [string, PrecioFavorito] => [claveFavorito(favorito), {
            estado: precio === null ? 'sin-precio' : 'listo',
            precioHoy: precio,
            variacionSemana: variacion,
            dia: precio === null ? null : dia
          }])
        )
      ))),
      catchError(() => of(fallo()))
    );
  }

  /** La tendencia es un extra: si el histórico falla o no existe, el precio de hoy se ve igual. */
  private tendencia(
    favorito: Gasolinera,
    idProducto: string,
    precioHoy: number | null,
    diaIso: string
  ): Observable<number | null> {
    if (precioHoy === null || !favorito.id) {
      return of(null);
    }
    return this.historico.getHistorico(favorito.id, idProducto).pipe(
      map(({ fechas, precios }) => variacionSemanal(puntosDe(fechas, precios), precioHoy, diaIso)),
      catchError(() => of(null))
    );
  }
}
