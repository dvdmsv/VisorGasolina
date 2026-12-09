import { describe, expect, it } from 'vitest';
import {
  COMBUSTIBLE_POR_DEFECTO,
  campoCombustibleValido,
  COMBUSTIBLES,
  esCarburante,
  etiquetaCombustible,
  productoDeCombustible,
  rutaValida
} from './combustibles';

describe('COMBUSTIBLES', () => {
  // Cada uno es una ruta, un campo de la API y un producto: repetir cualquiera de los tres
  // mezclaría dos combustibles en la misma página o en el mismo histórico.
  it('no repite ruta, campo ni producto', () => {
    for (const clave of ['ruta', 'campoApi', 'idProducto'] as const) {
      expect(new Set(COMBUSTIBLES.map(c => c[clave])).size).toBe(COMBUSTIBLES.length);
    }
  });

  it('el diésel sigue siendo el combustible por defecto', () => {
    expect(COMBUSTIBLE_POR_DEFECTO.ruta).toBe('diesel');
  });

  it('el GLP usa su campo y su producto de la API', () => {
    expect(productoDeCombustible('Precio Gases licuados del petróleo')).toBe('17');
  });
});

describe('esCarburante', () => {
  it('el AdBlue no lo es: no se gasta en llegar a la gasolinera', () => {
    expect(esCarburante('Precio Adblue')).toBe(false);
  });

  it('los demás sí', () => {
    expect(esCarburante('Precio Gasoleo A')).toBe(true);
    expect(esCarburante('Precio Gases licuados del petróleo')).toBe(true);
  });
});

describe('campoCombustibleValido', () => {
  it('acepta un campo conocido', () => {
    expect(campoCombustibleValido('Precio Gasolina 95 E5')).toBe('Precio Gasolina 95 E5');
  });

  it('cae al combustible por defecto con una preferencia corrupta', () => {
    // Antes, un valor así provocaba un TypeError al parsear la respuesta de la API.
    expect(campoCombustibleValido('cualquier cosa')).toBe(COMBUSTIBLE_POR_DEFECTO.campoApi);
    expect(campoCombustibleValido('')).toBe(COMBUSTIBLE_POR_DEFECTO.campoApi);
    expect(campoCombustibleValido(null)).toBe(COMBUSTIBLE_POR_DEFECTO.campoApi);
    expect(campoCombustibleValido(undefined)).toBe(COMBUSTIBLE_POR_DEFECTO.campoApi);
  });
});

describe('etiquetaCombustible', () => {
  it('devuelve el nombre legible', () => {
    expect(etiquetaCombustible('Precio Gasoleo Premium')).toBe('Diésel Premium');
  });

  it('cae a la etiqueta por defecto si no reconoce el campo', () => {
    expect(etiquetaCombustible('otra cosa')).toBe(COMBUSTIBLE_POR_DEFECTO.etiqueta);
  });
});

describe('rutaValida', () => {
  it('reconoce las rutas de combustible', () => {
    expect(rutaValida('gasolina98')).toBe(true);
  });

  it('rechaza cualquier otra', () => {
    expect(rutaValida('favoritos')).toBe(false);
    expect(rutaValida('')).toBe(false);
    expect(rutaValida(null)).toBe(false);
  });
});
