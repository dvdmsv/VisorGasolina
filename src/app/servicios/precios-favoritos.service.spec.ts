import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Gasolinera } from '../clases/gasolinera';
import { EstacionApi, RespuestaEstaciones } from '../clases/respuesta-api';
import { ApiGasolinerasService } from './api-gasolineras.service';
import { HistoricoService } from './historico.service';
import { PreciosFavoritosService, claveFavorito, hoyEnEspana, variacionSemanal } from './precios-favoritos.service';

function favorito(parcial: Partial<Gasolinera> = {}): Gasolinera {
  return {
    id: '1001', rotulo: 'REPSOL', localidad: 'Madrid', provincia: 'Madrid', idProvincia: '28',
    direccion: 'Calle Mayor, 1', precio: 1.5, latitud: 40.41, longitud: -3.7,
    gasolina: 'Precio Gasoleo A', ...parcial
  };
}

function estacionApi(id: string, precio: string, latitud = '40,41', longitud = '-3,7'): EstacionApi {
  return {
    IDEESS: id, 'Rótulo': 'REPSOL', 'Dirección': 'CALLE MAYOR, 1', Localidad: 'MADRID', Municipio: 'Madrid',
    Provincia: 'MADRID', IDMunicipio: '4276', IDProvincia: '28', IDPovincia: '28', IDCCAA: '13',
    CCAA: 'Madrid', Latitud: latitud, 'Longitud (WGS84)': longitud, Horario: 'L-D: 24H', PrecioProducto: precio
  } as EstacionApi;
}

/** El campo `Fecha` de hoy, como lo escribe la API («17/12/2026»). */
const HOY_API = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric'
}).format(new Date());

const respuesta = (...estaciones: EstacionApi[]): RespuestaEstaciones =>
  ({ Fecha: `${HOY_API} 10:00:00`, ListaEESSPrecio: estaciones, ResultadoConsulta: 'OK' });

describe('variacionSemanal', () => {
  const puntos = [
    { fecha: '2026-12-01', precio: 1.5 },
    { fecha: '2026-12-02', precio: 1.52 },
    { fecha: '2026-12-08', precio: 1.48 }
  ];

  it('compara el precio de hoy con el de hace una semana', () => {
    expect(variacionSemanal(puntos, 1.47, '2026-12-09')).toBe(-0.05);
  });

  it('si el histórico no llega a una semana, no hay variación', () => {
    expect(variacionSemanal([{ fecha: '2026-12-08', precio: 1.48 }], 1.47, '2026-12-09')).toBeNull();
  });

  it('ignora un punto del propio día para no compararse consigo mismo', () => {
    expect(variacionSemanal([...puntos, { fecha: '2026-12-09', precio: 9 }], 1.47, '2026-12-09')).toBe(-0.05);
  });
});

describe('hoyEnEspana', () => {
  it('usa el día de España aunque en UTC aún sea el anterior', () => {
    expect(hoyEnEspana(new Date('2026-12-08T23:30:00Z'))).toBe('2026-12-09');
  });
});

describe('PreciosFavoritosService', () => {
  const api = {
    getGasolinerasProvinciaProducto: vi.fn(),
    getProvincias: vi.fn()
  };
  const historico = { getHistorico: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    historico.getHistorico.mockReturnValue(of({ fechas: [], precios: undefined }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiGasolinerasService, useValue: api },
        { provide: HistoricoService, useValue: historico }
      ]
    });
  });

  const servicio = () => TestBed.inject(PreciosFavoritosService);

  it('da el precio de hoy buscando la gasolinera por su IDEESS', async () => {
    api.getGasolinerasProvinciaProducto.mockReturnValue(of(respuesta(estacionApi('1001', '1,439'))));

    const precios = await firstValueFrom(servicio().consultar([favorito()]));

    expect(precios.get(claveFavorito(favorito()))).toEqual({ estado: 'listo', precioHoy: 1.439, variacionSemana: null, dia: null });
    expect(api.getGasolinerasProvinciaProducto).toHaveBeenCalledWith('28', '4');
  });

  it('si la API entrega el último día publicado, dice de qué día son los precios', async () => {
    api.getGasolinerasProvinciaProducto.mockReturnValue(of({
      ...respuesta(estacionApi('1001', '1,439')),
      Fecha: '16/12/2025 0:00:00'
    }));

    const precios = await firstValueFrom(servicio().consultar([favorito()]));

    expect(precios.get(claveFavorito(favorito()))?.dia).toBe('16 de diciembre');
  });

  it('un favorito antiguo sin id se encuentra por coordenadas', async () => {
    api.getGasolinerasProvinciaProducto.mockReturnValue(of(respuesta(estacionApi('1001', '1,439'))));
    const antiguo = favorito({ id: undefined });

    const precios = await firstValueFrom(servicio().consultar([antiguo]));

    expect(precios.get(claveFavorito(antiguo))?.precioHoy).toBe(1.439);
  });

  it('pide cada provincia y combustible una sola vez', async () => {
    api.getGasolinerasProvinciaProducto.mockReturnValue(of(respuesta(
      estacionApi('1001', '1,439'), estacionApi('1002', '1,459', '40,5', '-3,6')
    )));

    await firstValueFrom(servicio().consultar([
      favorito(), favorito({ id: '1002', latitud: 40.5, longitud: -3.6 })
    ]));

    expect(api.getGasolinerasProvinciaProducto).toHaveBeenCalledTimes(1);
  });

  it('si la gasolinera ya no vende ese combustible, lo dice', async () => {
    api.getGasolinerasProvinciaProducto.mockReturnValue(of(respuesta(estacionApi('9999', '1,439', '41', '-2'))));

    const precios = await firstValueFrom(servicio().consultar([favorito()]));

    expect(precios.get(claveFavorito(favorito()))?.estado).toBe('sin-precio');
  });

  it('si la API falla, el favorito queda en error y no se pierde', async () => {
    api.getGasolinerasProvinciaProducto.mockReturnValue(throwError(() => new Error('503')));

    const precios = await firstValueFrom(servicio().consultar([favorito()]));

    expect(precios.get(claveFavorito(favorito()))?.estado).toBe('error');
  });

  it('deduce la provincia de un favorito antiguo por su nombre', async () => {
    api.getProvincias.mockReturnValue(of([{ IDPovincia: '42', Provincia: 'SORIA', IDCCAA: '07', CCAA: 'Castilla y León' }]));
    api.getGasolinerasProvinciaProducto.mockReturnValue(of(respuesta()));

    await firstValueFrom(servicio().consultar([favorito({ idProvincia: undefined, provincia: 'Soria' })]));

    expect(api.getGasolinerasProvinciaProducto).toHaveBeenCalledWith('42', '4');
  });

  it('añade la variación de la semana a partir del histórico', async () => {
    api.getGasolinerasProvinciaProducto.mockReturnValue(of(respuesta(estacionApi('1001', '1,439'))));
    const haceOcho = new Date(Date.now() - 8 * 86_400_000).toISOString().slice(0, 10);
    const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    historico.getHistorico.mockReturnValue(of({ fechas: [haceOcho, ayer], precios: [1489, 1449] }));

    const precios = await firstValueFrom(servicio().consultar([favorito()]));

    expect(precios.get(claveFavorito(favorito()))?.variacionSemana).toBe(-0.05);
  });
});
