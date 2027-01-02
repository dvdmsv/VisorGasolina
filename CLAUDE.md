# CLAUDE.md

Guía para trabajar en este repositorio. El contexto funcional está en [`README.md`](README.md) y el
análisis de riesgos en [`docs/auditoria.md`](docs/auditoria.md).

## Resumen

SPA de Angular 22 sin backend que consulta la API pública de carburantes del Ministerio. Todo el
estado del usuario vive en `localStorage`. Se despliega en Netlify.

## Comandos

```bash
npm start           # desarrollo en http://localhost:4200
npm run build       # build de producción
npm test            # Vitest (una pasada, sin watch)
npm run verificar:css  # comprueba que no falta ningún módulo de Bootstrap (necesita build)
npm audit           # debe quedar en 0 vulnerabilidades
npm run vigilar:api # comprueba que la API del Ministerio responde lo que espera la web

npm run recolectar:historico   # descarga fechas nuevas a datos/dias/ (ver «El histórico»)
npm run generar:historico      # transpone datos/dias/ a una serie por estación (lo hace el build)
```

### Probar la interfaz en un navegador real

`npm run probar:navegador [ancho]` recorre la aplicación y hace 56 comprobaciones que los tests
unitarios no pueden ver: que la CSP no bloquea las teselas, que Leaflet y SweetAlert2 no viajan en
el paquete inicial, que el mapa dibuja marcadores y atribución, que el tema arrastra al mapa y a las
alertas, que un filtro sin resultados se explica, que guardar y quitar un favorito avisa y pide
confirmación, y que no se pide ningún listado nacional. Necesita tres cosas en marcha:

```bash
npm run build
npm run servir:cabeceras &     # sirve el build con la CSP real de netlify.toml, en :4330
chrome --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/perfil &
npm run probar:navegador 390   # y 1440 para escritorio
```

Vale cualquier Chrome o Chromium. Si no hay uno instalado, sirve el de Playwright
(`npx playwright install chromium`, que lo deja en `~/.cache/ms-playwright/chromium-*/`); en WSL
hay que añadirle `--no-sandbox`. Con `BASE=https://visorgasolina.netlify.app` la misma batería se
pasa **contra producción**, sin build ni servidor local.

**El perfil de Chrome debe ser nuevo en cada tanda**: el permiso de geolocalización y la caché en
disco se arrastran entre ejecuciones y dan falsos negativos (la propia batería vacía
`localStorage` y `caches`, pero no puede rehacer el perfil).

## Arquitectura

```
src/
  styles.scss            importación modular de Bootstrap + parciales propios
  styles/
    _tokens.scss         variables propias (colores de precio, radios)
    _tarjetas.scss       estilos compartidos por la tabla y las tarjetas
  app/
    app.routes.ts        rutas; favoritos y política se cargan con loadComponent
    clases/              modelos y funciones puras
      combustibles.ts    lista blanca de combustibles (ruta, campo de la API, etiqueta)
      respuesta-api.ts   forma real de las respuestas del Ministerio
      mapeo.ts           conversión de la respuesta a modelos de dominio
      texto.ts           comoNombrePropio y paraBuscar (búsquedas sin tildes)
    servicios/
      api-gasolineras    peticiones, caché y reintentos
      favoritos          favoritos en localStorage (signal)
      preferencias       preferencias en localStorage (signal)
      theme              modo claro/oscuro vía data-bs-theme
      ubicacion          geolocalización, distancias y cálculo de ahorro
      pantalla           si toca tabla o tarjetas, según el ancho
      cache-respuestas   copia del listado nacional en disco, con caducidad
      precarga           adelanta esa descarga en segundo plano
      alertas            SweetAlert2 con el tema aplicado, cargado bajo demanda
    compartido/
      select-buscable    desplegable con buscador (sustituye a mat-select)
      icono              iconos SVG embebidos
      precio.pipe        formato de precio español: 1,739 €
      mapa-gasolineras   mapa con Leaflet, cargado bajo demanda
    vistas/              componentes de página
```

`SelectorTablaComponent` es la vista principal: mantiene el estado en *signals* y deriva con
`computed` el filtrado, la paginación y el cálculo de costes. No debe volver a acumular lógica de
dominio: esa va a `clases/` (si es pura) o a un servicio.

Las ocho rutas de combustible comparten componente; el combustible activo lo decide la
preferencia guardada, no la ruta.

## Sistema de estilos

- **Bootstrap se importa por módulos** en `src/styles.scss` para no cargar lo que no se usa.
  Su personalización (paleta, tipografía, radios) va en variables SCSS **antes** de importar
  `variables`, de modo que todos los componentes derivan de ahí en lugar de parchearse después.
- **Riesgo conocido**: si una plantilla usa una clase cuyo módulo no está importado, el build pasa
  y el fallo solo se ve en pantalla. Ocurrió con `pagination` (la paginación salía como lista con
  viñetas) y `transitions` (`.collapse` no existía y el menú móvil no se plegaba). Por eso
  `npm run verificar:css` corre en CI: cruza las clases de las plantillas con el CSS compilado.
  Si añades una clase de Bootstrap nueva, importa su módulo.
- Los tokens propios viven en `src/styles/_tokens.scss` y lo compartido entre la vista de precios
  y la de favoritos en `src/styles/_tarjetas.scss`. Nada de copiar estilos entre componentes.
- El tema oscuro sale de `data-bs-theme`; no se añaden clases condicionales de tema en las
  plantillas ni `!important`.
- La tipografía es **Instrument Sans**, autoalojada con `@fontsource-variable/instrument-sans`.
  No añadir fuentes externas: la CSP solo permite `font-src 'self'`.
- Los precios y las distancias se formatean siempre con `PrecioPipe` o `DecimalPipe`; el locale
  `es-ES` se registra en `src/main.ts`.
- Los textos de la API llegan en mayúsculas: `comoNombrePropio` (`src/app/clases/texto.ts`) los
  hace legibles. El rótulo comercial se respeta tal cual.
- Toda búsqueda pasa por `paraBuscar` (`src/app/clases/texto.ts`), que ignora tildes y mayúsculas:
  «agreda» debe encontrar «Ágreda» tanto en los desplegables como en el filtro por nombre.
- La vista de resultados tiene cuatro estados (`inicial`, `cargando`, `listo`, `error`). Un fallo
  de la API usa `error`, nunca `listo` con la lista vacía: decir «no hay resultados» cuando el
  problema es del servidor confunde al usuario.

## El mapa

- Los resultados se ven como **lista o mapa**, con un conmutador que recuerda la elección en la
  preferencia `vista`.
- **El mapa dibuja `gasolineras()`, no `gasolinerasPagina()`**: todas las del filtro, y la
  paginación se oculta mientras está abierto. Paginarlo dejaba fuera la mayoría de las estaciones
  de una ciudad, que es justo lo que se va a buscar en un mapa. El peor caso es Madrid con 865
  estaciones (la provincia con más de España): medido, **706 ms en dibujarse y 61 fps al
  arrastrar**, así que no hace falta agrupar marcadores. Los popups se construyen al abrirlos
  (`bindPopup` con función), no los 865 por adelantado.
- **Leaflet se carga bajo demanda** con `@defer`, igual que SweetAlert2: son 42 KB más su hoja de
  estilos, y no entran en el paquete inicial. Se publica como **CommonJS**, así que al importarlo
  dinámicamente su API queda en `default` (ver `cargarLeaflet`); sin eso, `L.map` no es una función.
- El componente usa `ViewEncapsulation.None` porque el CSS de Leaflet tiene que alcanzar los
  elementos que crea fuera de Angular. Todos sus estilos cuelgan de `.mapa` para no escaparse.
- Los marcadores son `divIcon`, es decir, HTML: enseñan el precio con los colores de la lista y no
  descargan ninguna imagen. El más barato lleva mayor `zIndexOffset` para que no quede tapado.
- **Las teselas son de OpenStreetMap** (`tile.openstreetmap.org`), el único proveedor serio que
  funciona sin registrarse: CARTO devuelve una imagen de «API KEY REQUIRED» y Wikimedia responde
  403. Al comprobar un proveedor **no basta el código HTTP**: hay que mirar la imagen, o comparar el
  tamaño de dos teselas distintas (si pesan igual, es un aviso).
- OpenStreetMap no tiene mapa oscuro: el tema oscuro **invierte las teselas con un filtro CSS**
  sobre `.leaflet-tile-pane`, sin pedir nada a otro servidor. Hay que bajar la saturación o los
  bosques quedan en verde fosforescente.
- La atribución de OpenStreetMap es obligatoria y va visible en el propio mapa.
- **La rueda del ratón hace zoom** (`scrollWheelZoom: true`). Estuvo desactivada para que el mapa
  no atrapara el desplazamiento de la página, pero en escritorio parecía roto. El compromiso se
  asume a conciencia: en la vista de mapa el mapa es el contenido principal. Si alguna vez molesta,
  la alternativa es exigir Ctrl + rueda y avisarlo en pantalla, no volver a desactivarlo a secas.
- `img-src` de la CSP está abierto a `https://tile.openstreetmap.org`. Si se cambia de proveedor hay
  que tocar `netlify.toml` **y** `mapa.util.ts`, y revisar la política de privacidad: con el mapa,
  la aplicación dejó de poder decir que no hay terceros.
- El presupuesto `anyComponentStyle` está en 24 kB por la hoja de Leaflet (14,8 kB), no porque los
  estilos propios hayan crecido.

## El histórico de precios

- **El histórico es de la propia API**, no se recolecta desde cero:
  `EstacionesTerrestresHist/{dd-MM-yyyy}` devuelve el listado nacional de una fecha concreta y
  llega al menos hasta 2010. No está documentado, así que puede cambiar sin aviso.
- El `IDEESS` es **estable en el tiempo**: de las 8.099 estaciones de 2010, 7.035 siguen hoy y el
  100 % conserva dirección y municipio. Por eso es la clave del histórico. Está en
  `Gasolinera.id`, y es opcional porque los favoritos guardados antes de existir ese campo no lo
  tienen.
- **Son 12 MB por fecha, sin comprimir.** En el dominio nuevo el histórico sí acepta
  `FiltroProvincia`, `FiltroProvinciaProducto` y `FiltroMunicipio` (en el antiguo respondía 400), y
  así lo usa el respaldo de un solo día; pero la serie de una estación necesitaría una petición
  por fecha, y 90 días de una provincia grande pasan de 80 MB. De ahí
  la cadena en tres pasos:

```
API ──► datos/dias/{aaaa-mm-dd}.json ──► datos/generado/historico/{IDEESS}.json ──► navegador
     recolectar-historico.mjs      generar-historico.mjs (prebuild)      2,8 KB por ficha
           (a mano)                     (no toca la API)
```

- **Lo que se versiona está partido por fecha y lo que se descarga, por estación.** Son los dos
  formatos opuestos a propósito: por fecha nada se reescribe nunca y git no engorda; por estación
  el navegador baja 2,8 KB en vez de 1,3 MB. Partir por municipio no sirve: la mediana son 4
  series, pero Madrid capital tiene 710.
- **Se actualiza a mano**: `npm run recolectar:historico`, commit de `datos/dias/` y push. Hubo un
  workflow diario de GitHub y se retiró en diciembre de 2026, porque la API no acepta conexiones
  desde los runners de GitHub (`fetch failed`); desde una conexión doméstica en España sí. El script
  rellena solo los huecos, así que da igual cuántos días pasen entre una vez y otra.
- **El muestreo es decreciente**: diario los últimos 90 días y semanal hacia atrás. Dos años en
  diario serían 730 descargas de 12 MB para una resolución que nadie mira.
- `datos/generado/` **no se versiona**: lo rehace el `prebuild` en cada build, también en Netlify.
- **El eje horizontal del gráfico va por tiempo, no por posición en el array.** Con el muestreo
  decreciente, repartir los puntos a espacios iguales dedicaba media anchura a tres meses y la
  otra media a dos años: la curva mentía.
- **El `viewBox` del gráfico mide lo mismo que el elemento en pantalla**, medido con un
  `ResizeObserver`. Con un `viewBox` fijo y `preserveAspectRatio="none"`, el SVG se estiraba al
  ancho real y **deformaba todo el texto**, casi al doble en escritorio. Si se vuelve a fijar el
  `viewBox`, hay que volver a mirar los rótulos.
- Las marcas de fecha se anclan a su borde (`start`, `middle`, `end`): centradas, la primera
  pisaba la etiqueta del eje de precios y la última se salía. La batería lo comprueba con
  `getBBox()` de cada texto contra el `viewBox`.
- Al señalar el gráfico —puntero, dedo o flechas del teclado— sale el precio de ese día. Con un
  día señalado, **Escape solo suelta el indicador**; hace falta un segundo Escape para cerrar la
  ficha, porque cerrarla al intentar quitar el indicador hacía perder el gráfico.
- **Nada de `DatePipe` en la ficha**: arrastra el formateador de fechas de Angular al paquete
  inicial (10,7 kB) aunque el componente sea diferido. Las fechas se formatean con `Intl` en
  `historico.util.ts`.
- Si no hay fichero para una estación, es que es nueva: la ficha dice que no hay datos. Un 404
  **no se reintenta**, porque es una respuesta definitiva.

## Uso sin conexión (PWA): retirado, y por qué

**No hay service worker en producción.** Se implementó y funcionaba —verificado con la red
cortada: la aplicación arrancaba, recordaba la última búsqueda y el gráfico seguía disponible—,
pero hubo que retirarlo.

**Netlify inyecta un comentario publicitario de 326 bytes en el `index.html` servido** (1819 →
2145 bytes). El service worker de Angular compara el hash del fichero que generó el build con el
que recibe del servidor; al no coincidir se degrada a `EXISTING_CLIENTS_ONLY`, y en ese estado
**responde 504 a todo lo que no tenga cacheado**. El síntoma visible fue el mapa sin teselas
(0 de 18) aunque OpenStreetMap respondía en 40 ms y la CSP no bloqueaba nada.

Se diagnostica pidiendo `/ngsw/state` **desde el navegador** (con curl no vale: esa ruta la
atiende el propio worker):

```
Driver state: EXISTING_CLIENTS_ONLY (Degraded due to: Hash mismatch ... /index.html)
```

Lo probado y descartado: `[build.processing] skip_processing = true` **no** evita la inyección,
porque ocurre en el edge y no en el post-procesado; no hay ajuste documentado para desactivarla.

En su lugar se publica el **safety worker** de Angular con el nombre `ngsw-worker.js`: los
navegadores que ya tuvieran el anterior lo sustituyen por este, que se desregistra y borra sus
cachés. La cabecera `no-cache` de `ngsw-worker.js` en `netlify.toml` es lo que permite que ese
reemplazo llegue; sin ella habría quedado cacheado un año.

**Si se retoma**, no sirve `@angular/service-worker` tal cual: hace falta un worker propio que no
dependa de que el HTML servido sea byte a byte el que se generó, o un alojamiento que no toque el
HTML.

## Convenciones

- **Todo en español**: código, nombres de archivo, comentarios, commits y documentación.
- Componentes *standalone* con `ChangeDetectionStrategy.OnPush` e `inject()` en lugar de
  constructor injection.
- Los controles interactivos miden al menos `var(--vg-toque)` (44 px) de alto.
- Cuidado con los `effect`: si dentro se lee un signal que la propia acción reescribe, el efecto
  se repite sin fin. El efecto que reacciona a la ruta envuelve su trabajo en `untracked` por eso.
- Estado en *signals*; nada de `ChangeDetectorRef` manual.
- Plantillas con `@if` / `@for`; nada de `*ngIf` / `*ngFor`.
- El tema oscuro se resuelve con las variables de Bootstrap (`var(--bs-*)`) y `data-bs-theme`.
  No añadir clases condicionales de tema en las plantillas ni `!important`.
- Los estilos compartidos entre vistas van a `src/styles/`, no se copian entre componentes.
- La lista de resultados tiene dos formas, tabla y tarjetas. **Solo se dibuja una**, con
  `@if (esEscritorio())` sobre `PantallaService`: ocultar la otra con CSS obligaba a construir
  las dos, y Madrid (865 estaciones) llegaba así a unas 1.700 filas en el DOM.

## API del Ministerio: rarezas que hay que respetar

Base: `https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/`

- **El dominio cambió en diciembre de 2026.** El antiguo, `sedeaplicaciones.minetur.gob.es`, responde
  503 (el «Service Unavailable» de IIS, en 0,1 s) a toda la API aunque la raíz del servidor da 200.
  El nuevo sirve exactamente lo mismo y con `Access-Control-Allow-Origin: *`. Si vuelve a moverse,
  el dominio aparece en el servicio, en los tres scripts de `scripts/` que llaman a la API
  (histórico, límites y vigilancia), en los specs, en la CSP de `netlify.toml` y en la política de
  privacidad.
- **`npm run vigilar:api` comprueba a diario** (workflow `vigilancia-api.yml`, 07:00 UTC) que la API
  responde lo que espera la web: código 200, CORS, los campos con tilde, el typo `IDPovincia` y la
  coma decimal, para todos los combustibles de `clases/combustibles.ts`, que lee del propio código.
  Si sale en rojo, dice qué ha cambiado. Para probarlo contra otro servidor: `BASE=… npm run
  vigilar:api`.

- **El listado del momento puede llegar vacío para toda España** (`ListaEESSPrecio: []`, con
  200 y `ResultadoConsulta: OK`). Pasó el 17-12-2026 hasta las 14:00, también con el listado
  nacional, mientras el histórico seguía respondiendo. Por eso `ApiGasolinerasService` pide, si
  llega vacío, el mismo filtro sobre `EstacionesTerrestresHist/{filtro}/{dd-MM-aaaa}/…` de ayer
  (o anteayer, si ayer aún no está publicado), y la vista avisa con la `Fecha` de la respuesta de
  que los precios no son de hoy. Una lista vacía **no se guarda en la caché en disco**.
- Precios y coordenadas llegan como **texto con coma decimal** (`aNumero` en `clases/mapeo.ts`).
- Campos con tilde: `Rótulo`, `Dirección`. Campo con espacios y paréntesis: `Longitud (WGS84)`.
- **La API tiene un typo propio: devuelve `IDPovincia`**, sin la «r», en el listado de provincias y
  en cada estación. No es un error del proyecto; no lo "corrijas" al leer.
- Una estación que no sirve un combustible trae la cadena vacía en ese campo.
- **El horario es texto libre** (`Horario`): «L-D: 24H», «L-V: 08:00-13:30 y 15:30-20:00; S: …».
  `clases/horario.ts` lo interpreta: entiende el **95,6 %** de las estaciones. El resto son todas un
  único tramo de un solo día («L: 24H», 505 estaciones), que es ambiguo y se da por **desconocido**:
  no se etiqueta ni lo quita el filtro «Solo abiertas ahora», que solo descarta las que se sabe
  cerradas. Canarias (provincias 35 y 38) se compara con su propia hora. Medido sobre el listado
  nacional; si cambia el formato, volver a medirlo antes de tocar la gramática.
- **La búsqueda por ubicación pide solo las provincias cercanas**, no ningún listado nacional:
  `EstacionesTerrestres/FiltroProvinciaProducto/{idProvincia}/{idProducto}`, entre 16 y 322 KB por
  provincia. El listado completo (12,2 MB) y el de un solo combustible (4,3 MB) ya no se usan; la
  API además **no comprime** y responde `Cache-Control: private`.
- La provincia se deduce con `provinciasCercanas(latitud, longitud, radioKm)`
  (`clases/limites-provincias.ts`), una tabla de 1,8 KB con el rectángulo que ocupan las estaciones
  de cada provincia, ampliado con el radio de búsqueda. Ninguna fuera de España. **La regenera
  `npm run generar:limites`**, desde el listado completo y no desde el de un combustible: con el de
  gasóleo A, una estación de frontera que solo vendiera gasolina no ampliaba su provincia. No se
  edita a mano.
- **El radio lo elige el usuario** (5, 10, 20, 30 o 50 km; 20 por defecto), guardado en la
  preferencia `radio`. Cambiarlo con una búsqueda por ubicación abierta la repite sobre la misma
  posición, sin volver a pedir el GPS.
- **El margen se calcula con `margenEnGrados` (`clases/radio.ts`), nunca con una constante**: un
  grado de latitud son 111 km, pero uno de longitud son 111 km por el coseno de la latitud, unos
  85 km en Madrid. Con los 0,25° fijos de antes, la búsqueda cubría 28 km hacia el norte pero
  solo 21 hacia el este. Bastaba para 20 km; con un radio mayor perdía estaciones en silencio.
  Esto vale tanto para elegir provincias como para el prefiltro por caja del componente.
- **Contrastado contra el listado nacional en 70 combinaciones** (7 puntos —capital, límite de
  tres provincias, frontera con Portugal, una isla…—, 2 combustibles, los 5 radios): devuelve
  exactamente las mismas gasolineras. El margen fijo antiguo habría perdido 1.902 estaciones en
  esas mismas combinaciones; en Aranjuez a 50 km, 539 de 696.
- **No hay tope de resultados.** Hubo uno de 50, que con un radio amplio descartaba justo las
  gasolineras baratas más lejanas, que es para lo que se amplía. Madrid a 50 km son 923, que la
  paginación y el mapa aguantan.
- El precio llega en el campo único `CAMPO_PRECIO_PRODUCTO`, no en uno por combustible, y el
  `idProducto` de cada combustible está en `clases/combustibles.ts`.
- **Cuidado con los datos del Ministerio**: hay estaciones en (0,0) y alguna con la latitud y la
  longitud intercambiadas. `mapearGasolineras` descarta lo que cae fuera del territorio español.
- `PrecargaService` adelanta esas provincias al abrir, pero **solo si el permiso de ubicación ya
  estaba concedido** (`UbicacionService.permisoConcedido`, que pregunta a la Permissions API y, en
  Safari, a la preferencia `usaUbicacion`). Nunca se llama a `getCurrentPosition` a ciegas: sacaría
  el diálogo del navegador a quien acaba de entrar. Respeta `navigator.connection.saveData`.
- `CacheRespuestasService` guarda cada respuesta en disco media hora, que es cada cuánto cambian los
  precios: la segunda visita no descarga nada.
- Medido a 3 Mbps con 400 ms de latencia: un usuario nuevo ve resultados **1,5 s** después de pulsar
  el botón (410 KB en Madrid); en la segunda visita, **11 ms** y 0 KB. Sin permiso concedido, abrir
  la web no descarga ningún listado.
- Al probarlo en un navegador hay que vaciar también la caché en disco
  (`for (const c of await caches.keys()) await caches.delete(c)`), no solo `localStorage`.

## Despliegue y avisos

- **Cada push a `master` despliega a producción.** Trabajar en rama y validar la *deploy preview*.
- `netlify.toml` define una CSP estricta y el redirect SPA (`/* -> /index.html`), imprescindible
  desde que se retiró `HashLocationStrategy`. Un script en línea en `index.html` violaría la CSP:
  si hace falta lógica temprana, va en `AppComponent`.
- **`optimization.styles.inlineCritical` debe seguir en `false`**: inyecta un
  `<link onload="...">` en el HTML que `script-src 'self'` bloquea. Ya rompió producción una vez
  (commit `6f40193`). Para comprobarlo sin desplegar, sirve `dist/visor-gasolina/browser` con las
  cabeceras de `netlify.toml` y mira la consola.
- No hay fuentes ni recursos externos. Si se añade alguno, hay que abrir su dominio en la CSP.
- Los `budgets` de `angular.json` están ajustados al tamaño real del bundle: si el build avisa de
  que se supera, conviene mirar qué ha entrado antes de subir el límite.
- Al regenerar `package-lock.json`, ver la nota sobre `--legacy-peer-deps` en el README.
