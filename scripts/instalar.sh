#!/usr/bin/env bash
# Instala Orquesta en un Linux con systemd, con el usuario que lo ejecuta, y la deja en marcha.
# Lo usa la app de escritorio por SSH al añadir un servidor vacío; a mano: bash scripts/instalar.sh
# Se puede repetir: lo que ya está hecho se respeta. Cada fase se anuncia con «PASO …» y un fallo, con «FALLO …».
set -euo pipefail

paso() { echo "PASO $*"; }
fallo() { echo "FALLO $*"; exit 1; }
hay() { command -v "$1" >/dev/null 2>&1; }
vale_node() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' >/dev/null 2>&1; }
responde() { curl -fsS --max-time 3 http://127.0.0.1:18110/manifest.webmanifest 2>/dev/null | grep -q Orquesta; }

main() {
  local repo=${ORQ_GIT:-https://github.com/Molina8/orquesta.git} dir=$HOME/orquesta
  local como='' bin=$HOME/.local/bin
  [ "$(uname -s)" = Linux ] || fallo "Ese servidor no es Linux"
  hay systemctl || fallo "Ese servidor no usa systemd, y Orquesta lo necesita"
  if [ "$(id -u)" = 0 ]; then bin=/usr/local/bin
  elif hay sudo && sudo -n true 2>/dev/null; then como='sudo -n'
  else como=no; fi
  mkdir -p "$bin"; export PATH="$HOME/.local/bin:$bin:$PATH"

  # Programas del sistema (make y g++ son para compilar la terminal).
  local faltan=() p
  for p in git curl tmux make g++ python3; do hay "$p" || faltan+=("$p"); done
  if [ ${#faltan[@]} -gt 0 ]; then
    paso "Instalando programas del sistema: ${faltan[*]}"
    if hay apt-get; then
      [ "$como" != no ] || fallo "Faltan programas y este usuario no puede instalarlos. Ejecuta allí: sudo apt-get install -y ${faltan[*]}"
      $como apt-get update -qq
      $como env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ca-certificates "${faltan[@]}" >/dev/null
    elif hay dnf; then
      local rpm=("${faltan[@]/g++/gcc-c++}")
      [ "$como" != no ] || fallo "Faltan programas y este usuario no puede instalarlos. Ejecuta allí: sudo dnf install -y ${rpm[*]}"
      $como dnf install -y -q "${rpm[@]}"
    else fallo "Instala antes en ese servidor: ${faltan[*]}"; fi
  fi

  # Node 22.13 o superior. Si no está, el oficial, en la carpeta del usuario y comprobando su suma.
  local node; node=$(command -v node || true)
  if [ -z "$node" ] || ! vale_node "$node"; then
    paso "Instalando Node.js"
    local arq
    case "$(uname -m)" in x86_64) arq=x64 ;; aarch64|arm64) arq=arm64 ;; *) fallo "Procesador no compatible: $(uname -m)" ;; esac
    local base=https://nodejs.org/dist/latest-v22.x destino=$HOME/.local/share/orquesta-node tmp linea
    tmp=$(mktemp -d)
    linea=$(curl -fsSL "$base/SHASUMS256.txt" | grep -E "linux-$arq\.tar\.gz$") || fallo "No se puede descargar Node.js"
    curl -fsSL "$base/${linea##* }" -o "$tmp/${linea##* }" || fallo "No se puede descargar Node.js"
    (cd "$tmp" && echo "$linea" | sha256sum -c --quiet) || fallo "La descarga de Node.js no es correcta"
    rm -rf "$destino"; mkdir -p "$destino"
    tar -xzf "$tmp/${linea##* }" -C "$destino" --strip-components=1
    rm -rf "$tmp"
    for p in node npm npx; do ln -sf "$destino/bin/$p" "$bin/$p"; done
    hash -r; node=$bin/node
  fi

  if [ ! -e "$dir" ]; then
    paso "Descargando Orquesta"
    git clone -q "$repo" "$dir"
  elif [ ! -f "$dir/server/package.json" ]; then fallo "Ya hay una carpeta ~/orquesta que no es de Orquesta"; fi
  paso "Preparando el servidor"
  (cd "$dir/server" && npm ci --no-audit --no-fund --loglevel=error)
  paso "Preparando la web"
  (cd "$dir/web" && npm ci --no-audit --no-fund --loglevel=error && npm run build >/dev/null)

  if [ ! -x "$HOME/.local/bin/claude" ]; then
    paso "Instalando Claude Code"
    curl -fsSL https://claude.ai/install.sh | bash >/dev/null 2>&1 || echo "AVISO Claude Code no se ha podido instalar: hazlo luego desde una terminal"
  fi

  paso "Poniéndola en marcha"
  local unidad=$HOME/.config/systemd/user/orquesta.service
  if [ ! -f "$unidad" ]; then
    mkdir -p "${unidad%/*}"
    cat > "$unidad" <<U
[Unit]
Description=Orquesta (orquestador de agentes de IA)

[Service]
WorkingDirectory=%h/orquesta/server
ExecStart=$node --disable-warning=ExperimentalWarning --import tsx %h/orquesta/server/src/index.ts
Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin
Restart=on-failure

[Install]
WantedBy=default.target
U
  fi
  # Que siga en marcha sin nadie conectado. También arranca el systemd del usuario, que hace falta justo después.
  loginctl enable-linger "$(id -un)" 2>/dev/null || { [ "$como" != no ] && $como loginctl enable-linger "$(id -un)"; } || fallo "No se puede dejar Orquesta siempre en marcha. Ejecuta allí: sudo loginctl enable-linger $(id -un)"
  export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
  local i
  for i in $(seq 20); do [ -S "$XDG_RUNTIME_DIR/systemd/private" ] && break; sleep 0.5; done
  systemctl --user daemon-reload
  systemctl --user enable -q orquesta
  systemctl --user restart orquesta
  for i in $(seq 60); do responde && { echo LISTO; return; }; sleep 0.5; done
  journalctl --user -u orquesta -n 15 --no-pager 2>/dev/null || true
  fallo "Orquesta se ha instalado, pero no arranca"
}

# Sin entrada: el guion llega por ella, y un programa que la leyera se comería lo que falta.
main </dev/null
