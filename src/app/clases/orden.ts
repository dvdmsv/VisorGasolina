import { Gasolinera } from './gasolinera';

/** Cómo se ordena la lista de resultados. */
export type CriterioOrden = 'precio' | 'distancia' | 'coste';

export const ETIQUETAS_ORDEN: Readonly<Record<CriterioOrden, string>> = {
  precio: 'Precio',
  distancia: 'Distancia',
  coste: 'Coste total'
};

export interface ContextoOrden {
  /** Solo una búsqueda por ubicación conoce la distancia a cada gasolinera. */
  porUbicacion: boolean;
  /** El coste total solo existe con la calculadora de ahorro activa. */
  calculadora: boolean;
}

/** Criterios que tienen sentido con los datos que hay, en el orden en que se ofrecen. */
export function criteriosDisponibles({ porUbicacion, calculadora }: ContextoOrden): CriterioOrden[] {
  const criterios: CriterioOrden[] = ['precio'];
  if (porUbicacion) {
    criterios.push('distancia');
  }
  if (calculadora) {
    criterios.push('coste');
  }
  return criterios;
}

/**
 * El orden de siempre cuando el usuario no ha elegido otro, o cuando el elegido no se puede
 * aplicar: el coste con la calculadora, la distancia en «cerca de mí» y el precio en el resto.
 */
export function criterioPorDefecto({ porUbicacion, calculadora }: ContextoOrden): CriterioOrden {
  if (calculadora) {
    return 'coste';
  }
  return porUbicacion ? 'distancia' : 'precio';
}

/** El criterio elegido si se puede aplicar; si no, el de por defecto. */
export function criterioEfectivo(elegido: string | null | undefined, contexto: ContextoOrden): CriterioOrden {
  const disponibles = criteriosDisponibles(contexto);
  return disponibles.includes(elegido as CriterioOrden)
    ? (elegido as CriterioOrden)
    : criterioPorDefecto(contexto);
}

/** Valor por el que se ordena; lo que falta va al final. */
function clave(gasolinera: Gasolinera, criterio: CriterioOrden): number {
  switch (criterio) {
    case 'distancia':
      return gasolinera.distancia ?? Infinity;
    case 'coste':
      return gasolinera.costeTotal ?? Infinity;
    default:
      return gasolinera.precio;
  }
}

/**
 * Devuelve una copia ordenada. Los empates se deshacen por precio y luego por rótulo, para que
 * el orden no dependa de cómo llegaron los datos de la API.
 */
export function ordenar(gasolineras: readonly Gasolinera[], criterio: CriterioOrden): Gasolinera[] {
  return [...gasolineras].sort((a, b) =>
    clave(a, criterio) - clave(b, criterio) ||
    a.precio - b.precio ||
    a.rotulo.localeCompare(b.rotulo, 'es')
  );
}

/** La más barata por precio, sea cual sea el orden de la lista. */
export function masBarata(gasolineras: readonly Gasolinera[]): Gasolinera | undefined {
  return gasolineras.reduce<Gasolinera | undefined>(
    (mejor, g) => (mejor === undefined || g.precio < mejor.precio ? g : mejor),
    undefined
  );
}
