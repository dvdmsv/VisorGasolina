import { describe, expect, it } from 'vitest';
import { Gasolinera } from './gasolinera';
import { criterioEfectivo, criteriosDisponibles, masBarata, ordenar } from './orden';

function gasolinera(rotulo: string, precio: number, extra: Partial<Gasolinera> = {}): Gasolinera {
  return {
    rotulo, precio, localidad: '', provincia: '', direccion: '', latitud: 40, longitud: -3,
    gasolina: 'Precio Gasoleo A', ...extra
  };
}

describe('criteriosDisponibles', () => {
  it('sin ubicación ni calculadora solo se puede ordenar por precio', () => {
    expect(criteriosDisponibles({ porUbicacion: false, calculadora: false })).toEqual(['precio']);
  });

  it('la distancia solo existe en una búsqueda por ubicación', () => {
    expect(criteriosDisponibles({ porUbicacion: true, calculadora: false })).toEqual(['precio', 'distancia']);
  });

  it('el coste total solo existe con la calculadora', () => {
    expect(criteriosDisponibles({ porUbicacion: true, calculadora: true }))
      .toEqual(['precio', 'distancia', 'coste']);
  });
});

describe('criterioEfectivo', () => {
  it('respeta lo elegido si se puede aplicar', () => {
    expect(criterioEfectivo('precio', { porUbicacion: true, calculadora: false })).toBe('precio');
  });

  it('sin elección mantiene el orden de siempre: distancia en «cerca de mí»', () => {
    expect(criterioEfectivo('', { porUbicacion: true, calculadora: false })).toBe('distancia');
  });

  it('sin elección, la calculadora ordena por coste total', () => {
    expect(criterioEfectivo(null, { porUbicacion: true, calculadora: true })).toBe('coste');
  });

  // Quien eligió «distancia» y luego busca por provincia no tiene distancias: vuelve al precio.
  it('si lo elegido no se puede aplicar, usa el de por defecto', () => {
    expect(criterioEfectivo('distancia', { porUbicacion: false, calculadora: false })).toBe('precio');
  });

  it('ignora un valor guardado que no es un criterio', () => {
    expect(criterioEfectivo('basura', { porUbicacion: false, calculadora: false })).toBe('precio');
  });
});

describe('ordenar', () => {
  const cara = gasolinera('Cara', 1.6, { distancia: 1, costeTotal: 70 });
  const barata = gasolinera('Barata', 1.4, { distancia: 9, costeTotal: 65 });
  const media = gasolinera('Media', 1.5, { distancia: 4, costeTotal: 60 });

  it('por precio, de más barata a más cara', () => {
    expect(ordenar([cara, barata, media], 'precio').map(g => g.rotulo)).toEqual(['Barata', 'Media', 'Cara']);
  });

  it('por distancia, de más cerca a más lejos', () => {
    expect(ordenar([barata, media, cara], 'distancia').map(g => g.rotulo)).toEqual(['Cara', 'Media', 'Barata']);
  });

  it('por coste total, de menor a mayor', () => {
    expect(ordenar([cara, barata, media], 'coste').map(g => g.rotulo)).toEqual(['Media', 'Barata', 'Cara']);
  });

  it('lo que no tiene el dato va al final', () => {
    const sinDistancia = gasolinera('Sin distancia', 1.0);
    expect(ordenar([sinDistancia, cara], 'distancia').map(g => g.rotulo)).toEqual(['Cara', 'Sin distancia']);
  });

  it('desempata por precio y después por rótulo, sin depender del orden de llegada', () => {
    const a = gasolinera('Beta', 1.5, { distancia: 2 });
    const b = gasolinera('Alfa', 1.5, { distancia: 2 });
    const c = gasolinera('Gamma', 1.4, { distancia: 2 });
    expect(ordenar([a, b, c], 'distancia').map(g => g.rotulo)).toEqual(['Gamma', 'Alfa', 'Beta']);
    expect(ordenar([c, b, a], 'distancia').map(g => g.rotulo)).toEqual(['Gamma', 'Alfa', 'Beta']);
  });

  it('no modifica la lista original', () => {
    const lista = [cara, barata];
    ordenar(lista, 'precio');
    expect(lista).toEqual([cara, barata]);
  });
});

describe('masBarata', () => {
  it('encuentra la de menor precio aunque la lista vaya por distancia', () => {
    const cercana = gasolinera('Cercana', 1.6, { distancia: 1 });
    const lejana = gasolinera('Lejana', 1.4, { distancia: 15 });
    expect(masBarata([cercana, lejana])?.rotulo).toBe('Lejana');
  });

  it('sin gasolineras no hay ninguna', () => {
    expect(masBarata([])).toBeUndefined();
  });
});
