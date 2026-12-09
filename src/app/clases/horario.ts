/**
 * Horario de apertura de una gasolinera, a partir del texto libre que publica el Ministerio.
 *
 * Medido sobre el listado nacional (11.545 estaciones), hay 1.174 formatos distintos, pero todos
 * siguen la misma gramática: tramos separados por «;», cada uno «DÍAS: FRANJAS», donde DÍAS es una
 * letra (L M X J V S D) o un rango («L-V», «S-D») y FRANJAS es «24H» o «HH:MM-HH:MM», unidas por
 * « y » si el horario es partido:
 *
 *   L-D: 24H
 *   L-V: 06:00-22:00; S-D: 07:00-22:00
 *   L-V: 08:00-13:30 y 15:30-20:00; S: 08:00-13:30
 *
 * Lo que no encaja se trata como desconocido y la aplicación no afirma nada de esa estación.
 */

/** Minutos desde las 00:00: [apertura, cierre). El cierre puede ser 1440, la medianoche. */
export type Franja = readonly [number, number];

/** Siete días, de lunes (0) a domingo (6), cada uno con sus franjas ordenadas. */
export type HorarioSemanal = readonly (readonly Franja[])[];

export type EstadoApertura = 'siempre' | 'abierta' | 'cerrada' | 'desconocido';

export interface Apertura {
  estado: EstadoApertura;
  /** Texto corto para la etiqueta: «24 h», «Abierta · cierra a las 22:00»… Vacío si desconocido. */
  etiqueta: string;
}

const DIAS = 'LMXJVSD';
const NOMBRES_DIA = ['el lunes', 'el martes', 'el miércoles', 'el jueves', 'el viernes', 'el sábado', 'el domingo'];
const MINUTOS_DIA = 1440;

const TRAMO = /^([LMXJVSD])(?:\s*-\s*([LMXJVSD]))?\s*:\s*(.+)$/i;
const FRANJA = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/;

/** Las mismas cadenas se repiten miles de veces: se interpretan una sola vez. */
const cache = new Map<string, HorarioSemanal | null>();

export function interpretarHorario(texto: string | null | undefined): HorarioSemanal | null {
  if (typeof texto !== 'string') {
    return null;
  }
  const clave = texto.trim();
  if (!cache.has(clave)) {
    cache.set(clave, interpretar(clave));
  }
  return cache.get(clave)!;
}

function interpretar(texto: string): HorarioSemanal | null {
  const tramos = texto.split(';').map(t => t.trim()).filter(t => t !== '');
  if (tramos.length === 0) {
    return null;
  }

  const semana: Franja[][] = Array.from({ length: 7 }, () => []);
  for (const tramo of tramos) {
    const partes = TRAMO.exec(tramo);
    if (partes === null) {
      return null;
    }
    const desde = DIAS.indexOf(partes[1].toUpperCase());
    const hasta = partes[2] === undefined ? desde : DIAS.indexOf(partes[2].toUpperCase());

    const franjas: Franja[] = [];
    for (const textoFranja of partes[3].split(/\s+y\s+/i)) {
      const franja = interpretarFranja(textoFranja.trim());
      if (franja === null) {
        return null;
      }
      franjas.push(franja);
    }

    // Un rango puede dar la vuelta a la semana («V-L»).
    for (let i = 0; i < 7; i++) {
      const dia = (desde + i) % 7;
      for (const [inicio, fin] of franjas) {
        if (fin > inicio) {
          semana[dia].push([inicio, fin]);
        } else {
          // Cruza la medianoche («22:00-06:00»): lo de después de las 00:00 es del día siguiente.
          semana[dia].push([inicio, MINUTOS_DIA]);
          if (fin > 0) {
            semana[(dia + 1) % 7].push([0, fin]);
          }
        }
      }
      if (dia === hasta) {
        break;
      }
    }
  }

  // Un único tramo de un solo día («L: 24H», unas 400 estaciones) es ambiguo: lo más probable es
  // que quien lo rellenó quisiera decir «todos los días», pero no se puede afirmar. Mejor no decir
  // nada que dar por cerrada una gasolinera abierta.
  if (tramos.length === 1 && semana.filter(d => d.length > 0).length === 1) {
    return null;
  }

  return semana.map(fusionar);
}

function interpretarFranja(texto: string): Franja | null {
  if (/^24\s*H$/i.test(texto)) {
    return [0, MINUTOS_DIA];
  }
  const partes = FRANJA.exec(texto);
  if (partes === null) {
    return null;
  }
  const [h1, m1, h2, m2] = partes.slice(1).map(Number);
  if (h1 > 24 || h2 > 24 || m1 > 59 || m2 > 59) {
    return null;
  }
  const inicio = h1 * 60 + m1;
  let fin = h2 * 60 + m2;
  // «23:59» y «24:00» quieren decir hasta medianoche. «00:00-00:00» son las 24 horas.
  if (fin === 23 * 60 + 59 || fin === MINUTOS_DIA) {
    fin = MINUTOS_DIA;
  }
  if (inicio === fin || (inicio === 0 && fin === 0)) {
    return [0, MINUTOS_DIA];
  }
  return [Math.min(inicio, MINUTOS_DIA), fin];
}

/** Ordena las franjas de un día y junta las que se tocan o se solapan. */
function fusionar(franjas: readonly Franja[]): Franja[] {
  const ordenadas = [...franjas].sort((a, b) => a[0] - b[0]);
  const resultado: [number, number][] = [];
  for (const [inicio, fin] of ordenadas) {
    const ultima = resultado.at(-1);
    if (ultima !== undefined && inicio <= ultima[1]) {
      ultima[1] = Math.max(ultima[1], fin);
    } else {
      resultado.push([inicio, fin]);
    }
  }
  return resultado;
}

/** Canarias va una hora por detrás de la península, y su horario está en su hora local. */
const PROVINCIAS_CANARIAS = new Set(['35', '38']);

export function zonaHorariaDe(idProvincia: string | null | undefined): string {
  return PROVINCIAS_CANARIAS.has(idProvincia ?? '') ? 'Atlantic/Canary' : 'Europe/Madrid';
}

const formateadores = new Map<string, Intl.DateTimeFormat>();
const DIA_INGLES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Día de la semana (0 = lunes) y minuto del día en la zona horaria de la gasolinera. */
export function momentoLocal(ahora: Date, zona: string): { dia: number; minuto: number } {
  let formato = formateadores.get(zona);
  if (formato === undefined) {
    formato = new Intl.DateTimeFormat('en-GB', {
      timeZone: zona, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    formateadores.set(zona, formato);
  }
  const partes = Object.fromEntries(formato.formatToParts(ahora).map(p => [p.type, p.value]));
  return {
    dia: DIA_INGLES.indexOf(partes['weekday']),
    minuto: Number(partes['hour']) * 60 + Number(partes['minute'])
  };
}

const comoHora = (minuto: number) =>
  `${String(Math.floor(minuto / 60) % 24).padStart(2, '0')}:${String(minuto % 60).padStart(2, '0')}`;

const DESCONOCIDO: Apertura = { estado: 'desconocido', etiqueta: '' };

/** Si la gasolinera está abierta en este momento, y hasta cuándo o desde cuándo. */
export function estadoApertura(
  texto: string | null | undefined,
  ahora: Date,
  idProvincia?: string | null
): Apertura {
  const horario = interpretarHorario(texto);
  if (horario === null) {
    return DESCONOCIDO;
  }
  if (horario.every(dia => dia.length === 1 && dia[0][0] === 0 && dia[0][1] === MINUTOS_DIA)) {
    return { estado: 'siempre', etiqueta: '24 h' };
  }
  if (horario.every(dia => dia.length === 0)) {
    return DESCONOCIDO;
  }

  const { dia, minuto } = momentoLocal(ahora, zonaHorariaDe(idProvincia));
  const actual = horario[dia].find(([inicio, fin]) => minuto >= inicio && minuto < fin);

  if (actual !== undefined) {
    const cierre = buscarCierre(horario, dia, actual[1]);
    // Si cierra pasado mañana o más tarde, la hora sola confundiría: basta con «Abierta».
    return {
      estado: 'abierta',
      etiqueta: cierre === null || cierre.dias > 1 ? 'Abierta' : `Abierta · cierra a las ${comoHora(cierre.minuto)}`
    };
  }

  const apertura = buscarApertura(horario, dia, minuto);
  if (apertura === null) {
    return DESCONOCIDO;
  }
  const cuando = apertura.dias === 0 ? '' : apertura.dias === 1 ? 'mañana ' : `${NOMBRES_DIA[(dia + apertura.dias) % 7]} `;
  return { estado: 'cerrada', etiqueta: `Cerrada · abre ${cuando}a las ${comoHora(apertura.minuto)}` };
}

/**
 * Cuándo cierra de verdad: una franja que acaba a medianoche y sigue a las 00:00 del día siguiente
 * («22:00-06:00», o varios días seguidos de 24 h) no cierra a las 00:00.
 */
function buscarCierre(horario: HorarioSemanal, dia: number, fin: number): { dias: number; minuto: number } | null {
  let dias = 0;
  let cierre = fin;
  while (cierre === MINUTOS_DIA) {
    dias++;
    if (dias > 7) {
      return null;
    }
    const siguiente = horario[(dia + dias) % 7][0];
    if (siguiente === undefined || siguiente[0] !== 0) {
      // Cierra a medianoche: se cuenta como las 00:00 del día siguiente.
      return { dias, minuto: 0 };
    }
    cierre = siguiente[1];
  }
  return { dias, minuto: cierre };
}

function buscarApertura(horario: HorarioSemanal, dia: number, minuto: number): { dias: number; minuto: number } | null {
  for (let dias = 0; dias <= 7; dias++) {
    const franjas = horario[(dia + dias) % 7];
    const proxima = franjas.find(([inicio]) => dias > 0 || inicio > minuto);
    if (proxima !== undefined) {
      return { dias, minuto: proxima[0] };
    }
  }
  return null;
}
