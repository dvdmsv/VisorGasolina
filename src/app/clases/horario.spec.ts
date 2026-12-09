import { describe, expect, it } from 'vitest';
import { estadoApertura, interpretarHorario, momentoLocal, zonaHorariaDe } from './horario';

// El 9 de diciembre de 2026 es miércoles. En invierno la península va a UTC+1 y Canarias a UTC+0.
const madrid = (dia: number, hora: string) => new Date(`2026-12-${String(dia).padStart(2, '0')}T${hora}:00+01:00`);

describe('interpretarHorario', () => {
  it('entiende el formato más común, todos los días 24 horas', () => {
    expect(interpretarHorario('L-D: 24H')).toEqual(Array(7).fill([[0, 1440]]));
  });

  it('reparte los rangos de días y deja cerrados los que no aparecen', () => {
    const horario = interpretarHorario('L-S: 08:00-22:00')!;
    expect(horario[0]).toEqual([[480, 1320]]);
    expect(horario[5]).toEqual([[480, 1320]]);
    expect(horario[6]).toEqual([]);
  });

  it('entiende varios tramos y el horario partido con «y»', () => {
    const horario = interpretarHorario('L-V: 08:00-13:30 y 15:30-20:00; S: 08:00-13:30')!;
    expect(horario[2]).toEqual([[480, 810], [930, 1200]]);
    expect(horario[5]).toEqual([[480, 810]]);
    expect(horario[6]).toEqual([]);
  });

  it('«23:59» y «00:00» como cierre quieren decir medianoche', () => {
    expect(interpretarHorario('L-D: 06:00-23:59')![0]).toEqual([[360, 1440]]);
    expect(interpretarHorario('L-D: 06:00-00:00')![0]).toEqual([[360, 1440]]);
  });

  it('una franja que cruza la medianoche sigue en el día siguiente', () => {
    const horario = interpretarHorario('V-S: 22:00-06:00; L-J: 07:00-21:00')!;
    expect(horario[3]).toEqual([[420, 1260]]); // jueves: solo el tramo L-J
    expect(horario[4]).toEqual([[1320, 1440]]); // viernes: abre a las 22:00
    expect(horario[5]).toEqual([[0, 360], [1320, 1440]]); // sábado
    expect(horario[6]).toEqual([[0, 360]]); // domingo de madrugada
  });

  it('un rango puede dar la vuelta a la semana', () => {
    const horario = interpretarHorario('V-L: 09:00-14:00; M-J: 10:00-12:00')!;
    expect(horario[6]).toEqual([[540, 840]]);
    expect(horario[0]).toEqual([[540, 840]]);
  });

  // 505 estaciones publican un solo tramo de un solo día. Casi seguro quieren decir «todos los
  // días», pero no se puede afirmar: es mejor no decir nada que darlas por cerradas.
  it('un único tramo de un solo día es ambiguo y se da por desconocido', () => {
    expect(interpretarHorario('L: 24H')).toBeNull();
    expect(interpretarHorario('L: 06:00-22:00')).toBeNull();
  });

  it('lo que no sigue la gramática es desconocido', () => {
    expect(interpretarHorario('')).toBeNull();
    expect(interpretarHorario('Consultar en tienda')).toBeNull();
    expect(interpretarHorario('L-D: 25:00-26:00')).toBeNull();
    expect(interpretarHorario(undefined)).toBeNull();
  });
});

describe('momentoLocal', () => {
  it('usa la hora peninsular', () => {
    expect(momentoLocal(madrid(9, '23:30'), 'Europe/Madrid')).toEqual({ dia: 2, minuto: 23 * 60 + 30 });
  });

  it('en Canarias es una hora menos', () => {
    expect(momentoLocal(madrid(9, '23:30'), 'Atlantic/Canary')).toEqual({ dia: 2, minuto: 22 * 60 + 30 });
  });

  it('las provincias de Las Palmas y Santa Cruz de Tenerife van por la hora canaria', () => {
    expect(zonaHorariaDe('35')).toBe('Atlantic/Canary');
    expect(zonaHorariaDe('38')).toBe('Atlantic/Canary');
    expect(zonaHorariaDe('28')).toBe('Europe/Madrid');
    expect(zonaHorariaDe(undefined)).toBe('Europe/Madrid');
  });
});

describe('estadoApertura', () => {
  it('24 horas todos los días', () => {
    expect(estadoApertura('L-D: 24H', madrid(9, '03:00'))).toEqual({ estado: 'siempre', etiqueta: '24 h' });
  });

  it('abierta, con la hora de cierre', () => {
    expect(estadoApertura('L-D: 06:00-22:00', madrid(9, '12:00')))
      .toEqual({ estado: 'abierta', etiqueta: 'Abierta · cierra a las 22:00' });
  });

  it('cerrada, abre más tarde hoy', () => {
    expect(estadoApertura('L-D: 06:00-22:00', madrid(9, '05:00')))
      .toEqual({ estado: 'cerrada', etiqueta: 'Cerrada · abre a las 06:00' });
  });

  it('cerrada, abre mañana', () => {
    expect(estadoApertura('L-D: 06:00-22:00', madrid(9, '22:00')))
      .toEqual({ estado: 'cerrada', etiqueta: 'Cerrada · abre mañana a las 06:00' });
  });

  it('cerrada varios días, dice qué día abre', () => {
    // Miércoles; solo abre los fines de semana.
    expect(estadoApertura('S-D: 07:00-15:00', madrid(9, '12:00')).etiqueta).toBe('Cerrada · abre el sábado a las 07:00');
  });

  it('en el hueco de un horario partido está cerrada', () => {
    expect(estadoApertura('L-V: 08:00-13:30 y 15:30-20:00', madrid(9, '14:00')).etiqueta)
      .toBe('Cerrada · abre a las 15:30');
  });

  it('si la franja sigue tras la medianoche, el cierre es el de la madrugada', () => {
    expect(estadoApertura('L-D: 06:00-02:00', madrid(9, '23:00')).etiqueta).toBe('Abierta · cierra a las 02:00');
  });

  it('a medianoche cierra a las 00:00', () => {
    expect(estadoApertura('L-D: 06:00-23:59', madrid(9, '23:30')).etiqueta).toBe('Abierta · cierra a las 00:00');
  });

  it('abierta 24 h entre semana: no da una hora de cierre de dentro de días', () => {
    expect(estadoApertura('L-V: 24H; S-D: 08:00-14:00', madrid(9, '10:00')).etiqueta).toBe('Abierta');
  });

  it('en Canarias se compara con la hora canaria', () => {
    // 22:30 en Madrid son 21:30 en Canarias: una gasolinera que cierra a las 22:00 sigue abierta allí.
    expect(estadoApertura('L-D: 07:00-22:00', madrid(9, '22:30'), '35').estado).toBe('abierta');
    expect(estadoApertura('L-D: 07:00-22:00', madrid(9, '22:30'), '28').estado).toBe('cerrada');
  });

  it('sin horario que se pueda leer, no se afirma nada', () => {
    expect(estadoApertura('L: 24H', madrid(9, '12:00'))).toEqual({ estado: 'desconocido', etiqueta: '' });
    expect(estadoApertura(undefined, madrid(9, '12:00')).estado).toBe('desconocido');
  });
});
