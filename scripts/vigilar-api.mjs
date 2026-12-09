#!/usr/bin/env node
/**
 * Comprueba que la API del Ministerio sigue respondiendo lo que la aplicación espera.
 *
 * En diciembre de 2026 el Ministerio cambió de dominio, el antiguo empezó a responder 503 y nadie
 * se enteró en una semana. Además, un cambio de formato no da ningún error visible en la web:
 * deja la lista vacía o los precios mal (ver docs/auditoria.md, 1.2). Este script pide lo mismo
 * que la web y dice qué ha cambiado. Lo ejecuta a diario .github/workflows/vigilancia-api.yml.
 *
 *   node scripts/vigilar-api.mjs
 *   BASE=https://otro.dominio/ServiciosRESTCarburantes/PreciosCarburantes node scripts/vigilar-api.mjs
 *
 * Si se cambia el dominio de la API, hay que cambiarlo también aquí (y en los sitios que lista
 * CLAUDE.md).
 */
import { readFile } from 'node:fs/promises';

const BASE = process.env.BASE ??
  'https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes';
/** El navegador manda Origin y la API tiene que contestar con CORS, o la web no puede leer nada. */
const ORIGEN = 'https://visorgasolina.netlify.app';
const TIEMPO_MAXIMO_MS = 60_000;
/** Soria: pocas estaciones (una respuesta pequeña) y Madrid: la provincia más grande. */
const PROVINCIA_PEQUENA = '42';
const PROVINCIA_GRANDE = '28';

/**
 * La lista blanca de combustibles sale del propio código de la aplicación, para vigilar
 * exactamente los campos que lee y no una copia que se quede atrás.
 */
async function combustiblesDeLaAplicacion() {
  const fuente = await readFile(new URL('../src/app/clases/combustibles.ts', import.meta.url), 'utf8');
  const combustibles = [...fuente.matchAll(/campoApi:\s*'([^']+)'[^}]*idProducto:\s*'(\d+)'/g)]
    .map(([, campo, idProducto]) => ({ campo, idProducto }));
  if (combustibles.length === 0) {
    throw new Error('no se ha podido leer la lista de combustibles de src/app/clases/combustibles.ts');
  }
  return combustibles;
}

const fallos = [];
const avisar = (ruta, problema) => fallos.push(`${ruta}: ${problema}`);

async function pedir(ruta) {
  let respuesta;
  try {
    respuesta = await fetch(`${BASE}/${ruta}`, {
      headers: { Origin: ORIGEN, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS)
    });
  } catch (error) {
    avisar(ruta, `no responde (${error.cause?.code ?? error.name}: ${error.message})`);
    return null;
  }
  if (!respuesta.ok) {
    avisar(ruta, `HTTP ${respuesta.status} ${respuesta.statusText}`);
    return null;
  }
  const cors = respuesta.headers.get('access-control-allow-origin');
  if (cors !== '*' && cors !== ORIGEN) {
    avisar(ruta, `sin CORS para el navegador (Access-Control-Allow-Origin: ${cors ?? 'ausente'})`);
  }
  try {
    return await respuesta.json();
  } catch {
    avisar(ruta, `no devuelve JSON (Content-Type: ${respuesta.headers.get('content-type')})`);
    return null;
  }
}

/** Texto con coma decimal, como «1,459» o «-3,480944». */
const conComaDecimal = valor => typeof valor === 'string' && /^-?\d+,\d+$/.test(valor.trim());

function comprobarEstaciones(ruta, datos, camposPrecio) {
  if (datos === null) {
    return []; // El fallo de la petición ya está apuntado.
  }
  const lista = datos.ListaEESSPrecio;
  if (!Array.isArray(lista)) {
    avisar(ruta, 'falta ListaEESSPrecio');
    return [];
  }
  if (lista.length < 10) {
    avisar(ruta, `solo ${lista.length} estaciones`);
    return lista;
  }
  if (typeof datos.Fecha !== 'string' || !/^\d{2}\/\d{2}\/\d{4} /.test(datos.Fecha)) {
    avisar(ruta, `Fecha con otro formato: ${JSON.stringify(datos.Fecha)}`);
  }

  // Los campos que lee src/app/clases/mapeo.ts, con sus tildes, espacios y paréntesis.
  const obligatorios = ['IDEESS', 'Rótulo', 'Dirección', 'Localidad', 'Municipio', 'Provincia',
    'Latitud', 'Longitud (WGS84)', 'IDProvincia', 'IDMunicipio', 'Horario'];
  for (const campo of [...obligatorios, ...camposPrecio]) {
    const presentes = lista.filter(e => campo in e).length;
    if (presentes < lista.length) {
      avisar(ruta, `el campo «${campo}» falta en ${lista.length - presentes} de ${lista.length} estaciones`);
    }
  }

  // Al menos el 90 % con coordenadas y precio en el formato que espera aNumero.
  const proporcion = (campo, n = lista) =>
    n.length === 0 ? 1 : n.filter(e => conComaDecimal(e[campo])).length / n.length;
  for (const campo of ['Latitud', 'Longitud (WGS84)']) {
    if (proporcion(campo) < 0.9) {
      avisar(ruta, `«${campo}» ya no llega como texto con coma decimal (${JSON.stringify(lista[0][campo])})`);
    }
  }
  for (const campo of camposPrecio) {
    const conPrecio = lista.filter(e => typeof e[campo] === 'string' && e[campo].trim() !== '');
    if (conPrecio.length > 0 && proporcion(campo, conPrecio) < 0.9) {
      avisar(ruta, `«${campo}» ya no llega como texto con coma decimal (${JSON.stringify(conPrecio[0][campo])})`);
    }
  }
  return lista;
}

const combustibles = await combustiblesDeLaAplicacion();

// --- Provincias ---
const provincias = await pedir('Listados/Provincias/');
if (provincias !== null) {
  if (!Array.isArray(provincias) || provincias.length < 50) {
    avisar('Listados/Provincias/', `se esperaban 52 provincias y llegan ${provincias?.length ?? 'ninguna'}`);
  } else if (!provincias.every(p => typeof p.IDPovincia === 'string' && typeof p.Provincia === 'string')) {
    // La API tiene un typo propio y la aplicación lo lee tal cual: si lo corrigen, se rompe.
    avisar('Listados/Provincias/', 'ha cambiado el campo IDPovincia (¿han corregido el typo?) o Provincia');
  }
}

// --- Provincia con todos los combustibles ---
const rutaProvincia = `EstacionesTerrestres/FiltroProvincia/${PROVINCIA_PEQUENA}`;
const estaciones = comprobarEstaciones(rutaProvincia, await pedir(rutaProvincia), combustibles.map(c => c.campo));
for (const { campo } of combustibles) {
  if (estaciones.length > 0 && !estaciones.some(e => conComaDecimal(e[campo]))) {
    avisar(rutaProvincia, `ninguna estación trae precio en «${campo}»`);
  }
}

// --- Municipio ---
const idMunicipio = estaciones[0]?.IDMunicipio;
if (idMunicipio) {
  const ruta = `EstacionesTerrestres/FiltroMunicipio/${idMunicipio}`;
  const datos = await pedir(ruta);
  const lista = datos?.ListaEESSPrecio;
  if (datos !== null && (!Array.isArray(lista) || lista.length === 0)) {
    avisar(ruta, 'no devuelve estaciones');
  }
}

// --- Provincia y producto: la búsqueda por ubicación ---
for (const { campo, idProducto } of combustibles) {
  const ruta = `EstacionesTerrestres/FiltroProvinciaProducto/${PROVINCIA_GRANDE}/${idProducto}`;
  const datos = await pedir(ruta);
  if (datos !== null) {
    const lista = comprobarEstaciones(ruta, datos, ['PrecioProducto']);
    console.log(`${campo}: ${lista.length} estaciones en Madrid`);
  }
}

if (fallos.length > 0) {
  console.error(`\nLa API del Ministerio ha cambiado o no responde (${BASE}):`);
  for (const fallo of fallos) {
    console.error(`  - ${fallo}`);
  }
  process.exit(1);
}
console.log(`\nCorrecto: la API responde lo que espera la aplicación (${BASE}).`);
