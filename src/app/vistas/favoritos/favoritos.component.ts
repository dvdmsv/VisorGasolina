import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { startWith, switchMap } from 'rxjs';
import { RouterLink } from '@angular/router';
import { Gasolinera } from '../../clases/gasolinera';
import { COMBUSTIBLE_POR_DEFECTO, etiquetaCombustible } from '../../clases/combustibles';
import { FavoritosService } from '../../servicios/favoritos.service';
import { PreciosFavoritosService, claveFavorito } from '../../servicios/precios-favoritos.service';
import { AlertasService } from '../../servicios/alertas.service';
import { PantallaService } from '../../servicios/pantalla.service';
import { IconoComponent } from '../../compartido/icono/icono.component';
import { PrecioPipe } from '../../compartido/precio.pipe';
import { FichaGasolineraComponent } from '../../compartido/ficha-gasolinera/ficha-gasolinera.component';

@Component({
  selector: 'app-favoritos',
  templateUrl: './favoritos.component.html',
  styleUrl: './favoritos.component.scss',
  imports: [IconoComponent, PrecioPipe, DecimalPipe, RouterLink, FichaGasolineraComponent],
  providers: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FavoritosComponent {
  private readonly favoritosService = inject(FavoritosService);
  private readonly preciosFavoritos = inject(PreciosFavoritosService);
  private readonly alertas = inject(AlertasService);

  readonly esEscritorio = inject(PantallaService).esEscritorio;

  // El servicio es la única fuente de verdad: mantiene el signal sincronizado con localStorage.
  readonly gasolinerasFav = this.favoritosService.favoritos;
  readonly hayFavoritos = computed(() => this.gasolinerasFav().length > 0);

  /**
   * Precio de hoy y tendencia de cada favorito, o null mientras se consultan. Antes se enseñaba
   * el precio del día en que se guardó, que con las semanas dejaba de servir para nada.
   */
  private readonly precios = toSignal(
    toObservable(this.gasolinerasFav).pipe(
      switchMap(favoritos => this.preciosFavoritos.consultar(favoritos).pipe(startWith(null)))
    ),
    { initialValue: null }
  );

  readonly cargandoPrecios = computed(() => this.hayFavoritos() && this.precios() === null);
  /** Hay al menos un precio de hoy; si no, se avisa de que se ve el guardado. */
  readonly hayPreciosDeHoy = computed(() =>
    [...(this.precios()?.values() ?? [])].some(p => p.estado === 'listo'));

  /** Día de los precios si no son de hoy (ver PrecioFavorito.dia). */
  readonly diaPrecios = computed(() =>
    [...(this.precios()?.values() ?? [])].find(p => p.estado === 'listo' && p.dia)?.dia ?? null);

  /** Lo que pinta cada fila: el precio de hoy si lo hay, o el guardado como respaldo. */
  readonly filas = computed(() => {
    const precios = this.precios();
    const filas = this.gasolinerasFav().map(gasolinera => {
      const consulta = precios?.get(claveFavorito(gasolinera));
      const deHoy = consulta?.estado === 'listo' && consulta.precioHoy !== null;
      return {
        gasolinera,
        precio: deHoy ? consulta.precioHoy! : gasolinera.precio,
        deHoy,
        sinPrecioHoy: consulta?.estado === 'sin-precio',
        variacion: consulta?.variacionSemana ?? null,
        masBarata: false
      };
    });

    // La más barata hoy de cada combustible, si hay más de una con precio con el que comparar.
    for (const combustible of new Set(filas.map(f => f.gasolinera.gasolina))) {
      const conPrecio = filas.filter(f => f.deHoy && f.gasolinera.gasolina === combustible);
      if (conPrecio.length > 1) {
        const minimo = Math.min(...conPrecio.map(f => f.precio));
        conPrecio.filter(f => f.precio === minimo).forEach(f => (f.masBarata = true));
      }
    }
    return filas;
  });

  /** «3,2» céntimos, sin signo: la flecha ya dice si sube o baja. */
  centimos(variacion: number): number {
    return Math.abs(variacion * 100);
  }
  readonly rutaInicial = COMBUSTIBLE_POR_DEFECTO.ruta;

  readonly etiqueta = (campoApi: string) => etiquetaCombustible(campoApi);

  /** Favorita cuya ficha con el histórico está abierta. */
  readonly fichaAbierta = signal<Gasolinera | null>(null);

  /** Descarga los favoritos como fichero. Todo el estado vive en el navegador y se puede perder. */
  exportar() {
    const blob = new Blob([this.favoritosService.exportar()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `favoritos-visorgasolina-${new Date().toISOString().slice(0, 10)}.json`;
    enlace.click();
    URL.revokeObjectURL(url);
  }

  async importar(evento: Event) {
    const campo = evento.target as HTMLInputElement;
    const fichero = campo.files?.[0];
    if (!fichero) {
      return;
    }
    const anadidas = this.favoritosService.importar(await fichero.text());
    // El campo se limpia siempre: si no, elegir el mismo fichero dos veces no dispara el evento.
    campo.value = '';

    if (anadidas === null) {
      await this.alertas.error(
        'No se ha podido importar',
        'Ese fichero no parece una copia de favoritos de VisorGasolina.'
      );
      return;
    }
    if (anadidas === 0) {
      await this.alertas.exito('Ya tenías todas las gasolineras del fichero.');
      return;
    }
    await this.alertas.exito(
      anadidas === 1 ? 'Se ha añadido 1 gasolinera.' : `Se han añadido ${anadidas} gasolineras.`
    );
  }

  abrirFicha(gasolinera: Gasolinera) {
    this.fichaAbierta.set(gasolinera);
  }

  cerrarFicha() {
    this.fichaAbierta.set(null);
  }

  enlaceMapa(gasolinera: Gasolinera): string {
    return `https://www.google.es/maps/place/${gasolinera.latitud},${gasolinera.longitud}`;
  }

  async eliminar(gasolinera: Gasolinera) {
    const confirmado = await this.alertas.confirmar(`¿Quitar ${gasolinera.rotulo} de favoritos?`);
    if (!confirmado) {
      return;
    }
    this.favoritosService.deleteFavoritos(gasolinera);
    await this.alertas.exito(`${gasolinera.rotulo} quitada de favoritos`);
  }
}
