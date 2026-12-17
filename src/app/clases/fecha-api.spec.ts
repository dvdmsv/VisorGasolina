import { describe, expect, it } from 'vitest';
import { diaIsoDeFechaApi, diaSiNoEsHoy, fechaHistorico } from './fecha-api';

describe('fechaHistorico', () => {
  it('resta días sobre el día de España', () => {
    const ahora = new Date('2026-12-17T12:00:00Z');
    expect(fechaHistorico(ahora, 1)).toBe('16-12-2026');
    expect(fechaHistorico(ahora, 2)).toBe('15-12-2026');
  });

  it('a las 00:30 en Madrid ya es el día siguiente, aunque en UTC no', () => {
    // 23:30 UTC del 16 son las 00:30 del 17 en Madrid (UTC+1 en invierno).
    expect(fechaHistorico(new Date('2026-12-16T23:30:00Z'), 1)).toBe('16-12-2026');
  });

  it('cruza meses y años', () => {
    expect(fechaHistorico(new Date('2027-01-01T10:00:00Z'), 1)).toBe('31-12-2026');
    expect(fechaHistorico(new Date('2026-03-01T10:00:00Z'), 1)).toBe('28-02-2026');
  });
});

describe('diaIsoDeFechaApi', () => {
  it('convierte el día de la respuesta a aaaa-mm-dd', () => {
    expect(diaIsoDeFechaApi('6/1/2027 9:30:00')).toBe('2027-01-06');
    expect(diaIsoDeFechaApi('16/12/2026 0:00:00')).toBe('2026-12-16');
    expect(diaIsoDeFechaApi('')).toBeNull();
  });
});

describe('diaSiNoEsHoy', () => {
  const ahora = new Date('2026-12-17T12:00:00Z');

  it('null si los datos son de hoy', () => {
    expect(diaSiNoEsHoy('17/12/2026 13:53:57', ahora)).toBeNull();
  });

  it('el día legible si son de otro día', () => {
    expect(diaSiNoEsHoy('16/12/2026 0:00:00', ahora)).toBe('16 de diciembre');
  });

  it('null si la fecha no se entiende', () => {
    expect(diaSiNoEsHoy('', ahora)).toBeNull();
    expect(diaSiNoEsHoy('ayer', ahora)).toBeNull();
  });
});
