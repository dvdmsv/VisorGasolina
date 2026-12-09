#!/usr/bin/env bash
# Arranca un Chrome headless con un perfil nuevo, pasa la batería del navegador y lo cierra.
#   scripts/probar-en-chrome.sh [ancho]
# Usa $CHROME si está definido; si no, el primero que encuentre (en la CI, google-chrome).
# Necesita el build servido en :4330 (npm run servir:cabeceras), o BASE apuntando a otro sitio.
set -euo pipefail

ancho="${1:-390}"
chrome="${CHROME:-$(command -v google-chrome chromium chromium-browser 2>/dev/null | head -1 || true)}"
if [ -z "$chrome" ]; then
  echo "No hay Chrome. Define CHROME, por ejemplo con el de Playwright:" >&2
  echo "  CHROME=\$(ls ~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome | tail -1)" >&2
  exit 1
fi

perfil="$(mktemp -d)"
"$chrome" --headless=new --no-sandbox --remote-debugging-port=9222 --user-data-dir="$perfil" \
  > "$perfil.log" 2>&1 &
pid=$!

# La limpieza no debe cambiar el resultado: Chrome sigue escribiendo en el perfil unos instantes
# después de cerrarse, y un `rm` que choca con él no es un fallo de la batería.
limpiar() {
  local estado=$?
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  sleep 1
  rm -rf "$perfil" "$perfil.log" 2>/dev/null || true
  exit "$estado"
}
trap limpiar EXIT

for _ in $(seq 30); do
  curl -sf -o /dev/null http://localhost:9222/json/version && break
  sleep 1
done

node scripts/probar-en-navegador.mjs "$ancho"
