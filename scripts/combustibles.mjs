/**
 * Lista blanca de combustibles para los scripts, leída del código de la aplicación
 * (src/app/clases/combustibles.ts) para que no haya una copia que se quede atrás. Antes, el
 * histórico tenía su propia lista: al añadir un combustible a la web había que acordarse de
 * añadirlo también aquí.
 */
import { readFile } from 'node:fs/promises';

export async function combustiblesDeLaAplicacion() {
  const fuente = await readFile(new URL('../src/app/clases/combustibles.ts', import.meta.url), 'utf8');
  const combustibles = [...fuente.matchAll(/campoApi:\s*'([^']+)'[^}]*idProducto:\s*'(\d+)'/g)]
    .map(([, campo, idProducto]) => ({ campo, idProducto }));
  if (combustibles.length === 0) {
    throw new Error('no se ha podido leer la lista de combustibles de src/app/clases/combustibles.ts');
  }
  return combustibles;
}
