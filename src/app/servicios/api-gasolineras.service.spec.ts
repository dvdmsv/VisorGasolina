import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiGasolinerasService, VIGENCIA_LISTADO_MS } from './api-gasolineras.service';
import { CacheRespuestasService } from './cache-respuestas.service';
import { RespuestaEstaciones } from '../clases/respuesta-api';

const BASE = 'https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes';

const respuestaVacia: RespuestaEstaciones = {
  Fecha: '21/09/2026 9:00:00',
  ResultadoConsulta: 'OK',
  ListaEESSPrecio: []
};

/** Basta una estación: lo que importa es que la lista no llegue vacía. */
const respuestaConDatos = {
  ...respuestaVacia,
  ListaEESSPrecio: [{ IDEESS: '1' }]
} as unknown as RespuestaEstaciones;

describe('ApiGasolinerasService', () => {
  let servicio: ApiGasolinerasService;
  let http: HttpTestingController;
  let cache: CacheRespuestasService;

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    servicio = TestBed.inject(ApiGasolinerasService);
    http = TestBed.inject(HttpTestingController);
    cache = TestBed.inject(CacheRespuestasService);
    vi.spyOn(cache, 'leer').mockResolvedValue(null);
    vi.spyOn(cache, 'estaFresca').mockResolvedValue(false);
    vi.spyOn(cache, 'guardar').mockResolvedValue();
  });

  afterEach(() => http.verify());

  it('rechaza un IDProvincia que no sea numérico, sin llegar a llamar a la API', async () => {
    // Evita que un valor manipulado acabe concatenado en la URL.
    await expect(firstValueOf(servicio.getGasolinerasProvincia('28; drop'))).rejects.toThrow('IDProvincia inválido');
    http.expectNone(() => true);
  });

  it('rechaza un IDMunicipio que no sea numérico', async () => {
    await expect(firstValueOf(servicio.getGasolinerasLocalidad('../../otro'))).rejects.toThrow('IDMunicipio inválido');
    http.expectNone(() => true);
  });

  it('comparte una sola petición entre getGasolinerasProvincia y getLocalidades', () => {
    const recibidas: RespuestaEstaciones[] = [];
    servicio.getGasolinerasProvincia('28').subscribe(r => recibidas.push(r));
    servicio.getLocalidades('28').subscribe(r => recibidas.push(r));

    http.expectOne(`${BASE}/EstacionesTerrestres/FiltroProvincia/28`).flush(respuestaConDatos);

    expect(recibidas).toHaveLength(2);
  });

  it('no repite la petición de una provincia ya consultada', () => {
    servicio.getGasolinerasProvincia('28').subscribe();
    http.expectOne(`${BASE}/EstacionesTerrestres/FiltroProvincia/28`).flush(respuestaConDatos);

    servicio.getGasolinerasProvincia('28').subscribe();
    http.expectNone(`${BASE}/EstacionesTerrestres/FiltroProvincia/28`);
  });

  it('pide de nuevo los datos tras borrar la caché', () => {
    servicio.getGasolinerasProvincia('28').subscribe();
    http.expectOne(`${BASE}/EstacionesTerrestres/FiltroProvincia/28`).flush(respuestaConDatos);

    servicio.borrarCache();
    servicio.getGasolinerasProvincia('28').subscribe();
    http.expectOne(`${BASE}/EstacionesTerrestres/FiltroProvincia/28`).flush(respuestaConDatos);
  });

  it('reutiliza la respuesta cacheada de provincias', () => {
    servicio.getProvincias().subscribe();
    http.expectOne(`${BASE}/Listados/Provincias/`).flush([]);

    servicio.getProvincias().subscribe();
    http.expectNone(`${BASE}/Listados/Provincias/`);
  });

  it('reintenta cuando la sede responde con un error', async () => {
    vi.useFakeTimers();
    const recibidas: RespuestaEstaciones[] = [];
    servicio.getGasolinerasLocalidad('4276').subscribe(r => recibidas.push(r));

    http.expectOne(`${BASE}/EstacionesTerrestres/FiltroMunicipio/4276`)
      .flush('fallo', { status: 503, statusText: 'Service Unavailable' });

    await vi.advanceTimersByTimeAsync(2000);

    http.expectOne(`${BASE}/EstacionesTerrestres/FiltroMunicipio/4276`).flush(respuestaConDatos);
    expect(recibidas).toHaveLength(1);
    vi.useRealTimers();
  });

  describe('respaldo con el último día publicado si el listado llega vacío', () => {
    const HIST = `${BASE}/EstacionesTerrestresHist`;
    const deAyer = { ...respuestaConDatos, Fecha: '16/12/2026 0:00:00' };

    beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-17T12:00:00Z'), toFake: ['Date'] }));
    afterEach(() => vi.useRealTimers());

    it('provincia: pide el histórico de ayer y entrega su respuesta', () => {
      const recibidas: RespuestaEstaciones[] = [];
      servicio.getGasolinerasProvincia('28').subscribe(r => recibidas.push(r));

      http.expectOne(`${BASE}/EstacionesTerrestres/FiltroProvincia/28`).flush(respuestaVacia);
      http.expectOne(`${HIST}/FiltroProvincia/16-12-2026/28`).flush(deAyer);

      expect(recibidas).toEqual([deAyer]);
    });

    it('municipio: usa el mismo filtro sobre el histórico', () => {
      const recibidas: RespuestaEstaciones[] = [];
      servicio.getGasolinerasLocalidad('4354').subscribe(r => recibidas.push(r));

      http.expectOne(`${BASE}/EstacionesTerrestres/FiltroMunicipio/4354`).flush(respuestaVacia);
      http.expectOne(`${HIST}/FiltroMunicipio/16-12-2026/4354`).flush(deAyer);

      expect(recibidas).toEqual([deAyer]);
    });

    it('si ayer aún no está publicado, prueba anteayer', () => {
      const recibidas: RespuestaEstaciones[] = [];
      servicio.getGasolinerasProvincia('28').subscribe(r => recibidas.push(r));

      http.expectOne(`${BASE}/EstacionesTerrestres/FiltroProvincia/28`).flush(respuestaVacia);
      http.expectOne(`${HIST}/FiltroProvincia/16-12-2026/28`)
        .flush({ ResultadoConsulta: 'fecha posterior' }, { status: 400, statusText: 'Bad Request' });
      http.expectOne(`${HIST}/FiltroProvincia/15-12-2026/28`).flush(deAyer);

      expect(recibidas).toEqual([deAyer]);
    });

    it('si el histórico también falla, es un error y no una lista vacía', () => {
      let error: unknown = null;
      servicio.getGasolinerasProvincia('28').subscribe({ error: e => (error = e) });

      http.expectOne(`${BASE}/EstacionesTerrestres/FiltroProvincia/28`).flush(respuestaVacia);
      http.expectOne(`${HIST}/FiltroProvincia/16-12-2026/28`).flush('', { status: 503, statusText: 'x' });
      http.expectOne(`${HIST}/FiltroProvincia/15-12-2026/28`).flush('', { status: 503, statusText: 'x' });

      expect(error).not.toBeNull();
    });

    it('con datos del momento no toca el histórico', () => {
      servicio.getGasolinerasProvincia('28').subscribe();
      http.expectOne(`${BASE}/EstacionesTerrestres/FiltroProvincia/28`).flush(respuestaConDatos);
      http.expectNone(r => r.url.includes('EstacionesTerrestresHist'));
    });
  });

  describe('gasolineras de una provincia y un combustible', () => {
    // Gasóleo A en Soria: 16 KB, frente a los 4,3 MB del listado nacional del mismo
    // combustible y los 12,2 MB del listado completo.
    const PROVINCIA = '42';
    const PRODUCTO = '4';
    const URL = `${BASE}/EstacionesTerrestres/FiltroProvinciaProducto/${PROVINCIA}/${PRODUCTO}`;

    it('las pide como texto, para guardarlas sin volver a serializarlas', async () => {
      servicio.getGasolinerasProvinciaProducto(PROVINCIA, PRODUCTO).subscribe();
      await Promise.resolve();

      const peticion = http.expectOne(URL);
      expect(peticion.request.responseType).toBe('text');
      peticion.flush(JSON.stringify(respuestaConDatos));
    });

    it('guarda lo descargado para las visitas siguientes', async () => {
      servicio.getGasolinerasProvinciaProducto(PROVINCIA, PRODUCTO).subscribe();
      await Promise.resolve();
      http.expectOne(URL).flush(JSON.stringify(respuestaConDatos));

      expect(cache.guardar).toHaveBeenCalledWith(URL, JSON.stringify(respuestaConDatos));
    });

    it('sirve la copia guardada sin tocar la red', async () => {
      vi.mocked(cache.leer).mockResolvedValue(JSON.stringify(respuestaConDatos));

      const recibido = await new Promise(resolver =>
        servicio.getGasolinerasProvinciaProducto(PROVINCIA, PRODUCTO).subscribe(resolver)
      );

      expect(recibido).toEqual(respuestaConDatos);
      http.expectNone(URL);
    });

    it('descarga de nuevo si la copia guardada está corrupta', async () => {
      vi.mocked(cache.leer).mockResolvedValue('{"ListaEESS');
      vi.spyOn(cache, 'borrar').mockResolvedValue();

      servicio.getGasolinerasProvinciaProducto(PROVINCIA, PRODUCTO).subscribe();
      await Promise.resolve();
      await Promise.resolve();

      expect(cache.borrar).toHaveBeenCalledWith(URL);
      http.expectOne(URL).flush(JSON.stringify(respuestaConDatos));
    });

    it('no repite la petición de una provincia y combustible ya consultados', async () => {
      servicio.getGasolinerasProvinciaProducto(PROVINCIA, PRODUCTO).subscribe();
      await Promise.resolve();
      http.expectOne(URL).flush(JSON.stringify(respuestaConDatos));

      servicio.getGasolinerasProvinciaProducto(PROVINCIA, PRODUCTO).subscribe();
      await Promise.resolve();

      http.expectNone(URL);
      expect(servicio.provinciaProductoEnCache(PROVINCIA, PRODUCTO)).toBe(true);
    });

    it('cachea cada combinación por separado', async () => {
      servicio.getGasolinerasProvinciaProducto('42', '4').subscribe();
      await Promise.resolve();
      http.expectOne(`${BASE}/EstacionesTerrestres/FiltroProvinciaProducto/42/4`).flush(JSON.stringify(respuestaConDatos));

      servicio.getGasolinerasProvinciaProducto('42', '1').subscribe();
      await Promise.resolve();
      http.expectOne(`${BASE}/EstacionesTerrestres/FiltroProvinciaProducto/42/1`).flush(JSON.stringify(respuestaConDatos));

      expect(servicio.provinciaProductoEnCache('42', '3')).toBe(false);
    });

    it('no guarda una respuesta vacía', async () => {
      vi.useFakeTimers({ now: new Date('2026-12-17T12:00:00Z'), toFake: ['Date'] });
      servicio.getGasolinerasProvinciaProducto(PROVINCIA, PRODUCTO).subscribe();
      await Promise.resolve();
      http.expectOne(URL).flush(JSON.stringify(respuestaVacia));
      http.expectOne(`${BASE}/EstacionesTerrestresHist/FiltroProvinciaProducto/16-12-2026/42/4`).flush(respuestaConDatos);

      expect(cache.guardar).not.toHaveBeenCalled();
      vi.useRealTimers();
    });

    it('descarta una copia guardada vacía', async () => {
      vi.mocked(cache.leer).mockResolvedValue(JSON.stringify(respuestaVacia));
      vi.spyOn(cache, 'borrar').mockResolvedValue();

      servicio.getGasolinerasProvinciaProducto(PROVINCIA, PRODUCTO).subscribe();
      await Promise.resolve();
      await Promise.resolve();

      expect(cache.borrar).toHaveBeenCalledWith(URL);
      http.expectOne(URL).flush(JSON.stringify(respuestaConDatos));
    });

    it('rechaza identificadores que no sean numéricos, sin llamar a la API', async () => {
      await expect(firstValueOf(servicio.getGasolinerasProvinciaProducto('28; drop', '4')))
        .rejects.toThrow('IDProvincia o IDProducto inválido');
      http.expectNone(() => true);
    });
  });
});

function firstValueOf<T>(observable: { subscribe: Function }): Promise<T> {
  return new Promise<T>((resolver, rechazar) => {
    observable.subscribe({ next: resolver, error: rechazar });
  });
}
