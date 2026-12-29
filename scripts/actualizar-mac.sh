#!/usr/bin/env bash
# Actualiza la app nativa del Mac: trae el código nuevo, lo compila con Xcode y cambia la app por la nueva.
# La app no va firmada con una cuenta de Apple, así que cada Mac se compila la suya.
# Lo abre en la Terminal el botón «Actualizar» de Ajustes › Versión. A mano: bash scripts/actualizar-mac.sh [rama]
# ORQ_CODIGO: carpeta del repositorio. ORQ_APP: dónde está la app.
set -euo pipefail

fallo() { printf '\nFALLO %s\n' "$*"; exit 1; }
hay() { command -v "$1" >/dev/null 2>&1; }

# Dentro de una función para que bash lo lea entero antes de empezar: el guion va dentro de la app que se cambia.
actualizar() {
  local rama=${1:-main} app=${ORQ_APP:-/Applications/Orquesta nativa.app} codigo=${ORQ_CODIGO:-} hecho=$HOME/Library/Caches/orquesta-nativa
  [ -n "$codigo" ] || codigo=$(dirname "$0")/..
  local nueva=$hecho/Build/Products/Release/Orquesta.app i
  # Al final, para no tapar lo que ya tengas.
  export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
  [ -e "$codigo/.git" ] && [ -f "$codigo/apple/project.yml" ] || fallo "No encuentro el código de Orquesta en $codigo. Si lo has movido, lanza desde allí: bash scripts/actualizar-mac.sh"
  codigo=$(cd "$codigo" && pwd)
  if ! xcodebuild -version >/dev/null 2>&1; then
    [ -d /Applications/Xcode.app ] || fallo "Hace falta Xcode, de la App Store"
    export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
    xcodebuild -version || fallo "Xcode no arranca: ábrelo una vez, acepta sus condiciones y vuelve a intentarlo"
  fi
  if ! hay xcodegen; then
    hay brew || fallo "Hace falta Homebrew: https://brew.sh"
    brew install xcodegen || fallo "No se ha podido instalar xcodegen"
  fi

  echo "Trayendo la última versión ($rama)…"
  { git -C "$codigo" fetch -q origin && git -C "$codigo" switch -q "$rama" && git -C "$codigo" pull -q --ff-only; } || fallo "No se ha podido traer la versión nueva a $codigo. Arriba está el motivo"
  echo "Compilando. Tarda unos minutos y puedes seguir usando la app…"
  { cd "$codigo/apple" && xcodegen -q && xcodebuild -quiet -project Orquesta.xcodeproj -scheme Orquesta-macOS -configuration Release -destination 'platform=macOS' -derivedDataPath "$hecho" build; } || fallo "No ha compilado. La app que tenías sigue igual"

  echo "Cambiando la app…"
  mkdir -p "$(dirname "$app")"
  rm -rf "$app.nueva"; ditto "$nueva" "$app.nueva" || { rm -rf "$app.nueva"; fallo "No se puede escribir en $(dirname "$app")"; }
  osascript -e "quit app id \"$(defaults read "$nueva/Contents/Info" CFBundleIdentifier)\"" >/dev/null 2>&1 || true
  for i in $(seq 30); do pgrep -f "$app/Contents/MacOS/" >/dev/null || break; sleep 0.5; done
  if pgrep -f "$app/Contents/MacOS/" >/dev/null; then rm -rf "$app.nueva"; fallo "Orquesta sigue abierta. Ciérrala y vuelve a intentarlo"; fi
  rm -rf "$app"; mv "$app.nueva" "$app"
  open "$app" || fallo "La app está actualizada, pero no se ha abierto. Ábrela desde $(dirname "$app")"
  printf '\nLISTO Orquesta %s. Ya puedes cerrar esta ventana.\n' "$(defaults read "$app/Contents/Info" CFBundleShortVersionString)"
  exit 0
}
actualizar "$@"
