/**
 * Fechas en los formatos de la API del Ministerio, siempre en la hora de la España peninsular,
 * que es la que usa el Ministerio para decidir qué día está publicado.
 */

const ZONA = 'Europe/Madrid';

interface Dia {
  anio: number;
  mes: number;
  dia: number;
}

const dosCifras = (n: number) => String(n).padStart(2, '0');

function diaEnEspana(ahora: Date): Dia {
  const partes = new Intl.DateTimeFormat('en-GB', {
    timeZone: ZONA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(ahora);
  const valor = (tipo: string) => Number(partes.find(p => p.type === tipo)?.value);
  return { anio: valor('year'), mes: valor('month'), dia: valor('day') };
}

/**
 * Fecha de hace `diasAtras` días en el formato de las rutas del histórico (dd-MM-aaaa).
 * Se resta sobre el día de España, no sobre el instante: a las 00:30 en Madrid todavía es
 * el día anterior en UTC.
 */
export function fechaHistorico(ahora: Date, diasAtras: number): string {
  const { anio, mes, dia } = diaEnEspana(ahora);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia - diasAtras));
  return `${dosCifras(fecha.getUTCDate())}-${dosCifras(fecha.getUTCMonth() + 1)}-${fecha.getUTCFullYear()}`;
}

/** El día del campo `Fecha` de una respuesta («16/12/2026 0:00:00») como aaaa-mm-dd. */
export function diaIsoDeFechaApi(fechaApi: string): string | null {
  const coincidencia = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(fechaApi.trim());
  if (!coincidencia) {
    return null;
  }
  const [dia, mes, anio] = coincidencia.slice(1);
  return `${anio}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
}

/**
 * Si el campo `Fecha` de una respuesta («16/12/2026 0:00:00») no es de hoy, devuelve ese día
 * legible («16 de diciembre»); si es de hoy o no se entiende, null.
 */
export function diaSiNoEsHoy(fechaApi: string, ahora: Date): string | null {
  const coincidencia = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(fechaApi.trim());
  if (!coincidencia) {
    return null;
  }
  const [dia, mes, anio] = coincidencia.slice(1).map(Number);
  const hoy = diaEnEspana(ahora);
  if (dia === hoy.dia && mes === hoy.mes && anio === hoy.anio) {
    return null;
  }
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(anio, mes - 1, dia)));
}
