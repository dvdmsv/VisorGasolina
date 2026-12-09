/**
 * Combustibles soportados. La clave es el segmento de ruta y `campoApi` es el nombre exacto
 * del campo en la respuesta del Ministerio.
 */
export interface Combustible {
  ruta: string;
  campoApi: string;
  etiqueta: string;
  /**
   * Identificador del producto en la API. Permite pedir el listado nacional de un solo
   * combustible (4,3 MB) en lugar del de todos (12,2 MB), que es lo que necesita la
   * búsqueda por ubicación.
   */
  idProducto: string;
  /**
   * Si se echa al depósito para moverse. El AdBlue no: con él no tienen sentido la calculadora de
   * ahorro, que suma el combustible gastado en llegar, ni el orden por coste total.
   */
  esCarburante: boolean;
}

export const COMBUSTIBLES: readonly Combustible[] = [
  { ruta: 'diesel', campoApi: 'Precio Gasoleo A', etiqueta: 'Diésel/Gasoil', idProducto: '4', esCarburante: true },
  { ruta: 'dieselPremium', campoApi: 'Precio Gasoleo Premium', etiqueta: 'Diésel Premium', idProducto: '5', esCarburante: true },
  { ruta: 'gasolina95', campoApi: 'Precio Gasolina 95 E5', etiqueta: 'Gasolina 95', idProducto: '1', esCarburante: true },
  { ruta: 'gasolina98', campoApi: 'Precio Gasolina 98 E5', etiqueta: 'Gasolina 98', idProducto: '3', esCarburante: true },
  // Añadidos en diciembre de 2026, por número de estaciones que los venden en toda España. Se
  // dejaron fuera la gasolina 95 E10 (28 estaciones) y el GNC (92, y se vende por kilo).
  { ruta: 'gasolina95Premium', campoApi: 'Precio Gasolina 95 E5 Premium', etiqueta: 'Gasolina 95 Premium', idProducto: '20', esCarburante: true },
  { ruta: 'dieselRenovable', campoApi: 'Precio Diésel Renovable', etiqueta: 'Diésel renovable', idProducto: '27', esCarburante: true },
  { ruta: 'glp', campoApi: 'Precio Gases licuados del petróleo', etiqueta: 'GLP (autogás)', idProducto: '17', esCarburante: true },
  { ruta: 'adblue', campoApi: 'Precio Adblue', etiqueta: 'AdBlue', idProducto: '26', esCarburante: false }
];

export const COMBUSTIBLE_POR_DEFECTO = COMBUSTIBLES[0];

/**
 * Valida un campo de combustible que viene de una preferencia guardada. Sin esta comprobación,
 * un valor corrupto o ausente hace que el parseo de la respuesta lance un TypeError.
 */
export function campoCombustibleValido(campo: string | null | undefined): string {
  const combustible = COMBUSTIBLES.find(c => c.campoApi === campo);
  return combustible ? combustible.campoApi : COMBUSTIBLE_POR_DEFECTO.campoApi;
}

export function rutaValida(ruta: string | null | undefined): boolean {
  return COMBUSTIBLES.some(c => c.ruta === ruta);
}

/** Producto de la API correspondiente al campo guardado en preferencias. */
export function productoDeCombustible(campo: string | null | undefined): string {
  const combustible = COMBUSTIBLES.find(c => c.campoApi === campo);
  return (combustible ?? COMBUSTIBLE_POR_DEFECTO).idProducto;
}

/** Si con este combustible tienen sentido la calculadora de ahorro y el coste total. */
export function esCarburante(campo: string | null | undefined): boolean {
  const combustible = COMBUSTIBLES.find(c => c.campoApi === campo);
  return (combustible ?? COMBUSTIBLE_POR_DEFECTO).esCarburante;
}

/** Nombre legible del combustible a partir del campo guardado en preferencias. */
export function etiquetaCombustible(campo: string | null | undefined): string {
  const combustible = COMBUSTIBLES.find(c => c.campoApi === campo);
  return (combustible ?? COMBUSTIBLE_POR_DEFECTO).etiqueta;
}
