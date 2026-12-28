#!/usr/bin/env bash
# Instala Orquesta en un Linux con systemd o en un Mac, con el usuario que lo ejecuta, y la deja en marcha.
# Lo usan la app de escritorio, por SSH al añadir un servidor vacío, y la del Mac para trabajar en él; a mano: bash scripts/instalar.sh
# En un Mac no pide contraseña de administrador, y «instalar.sh apagar» para el motor y hace que no vuelva a arrancar; no borra nada.
# Se puede repetir: lo que ya está hecho se respeta. Cada fase se anuncia con «PASO …» y un fallo, con «FALLO …».
set -euo pipefail

paso() { echo "PASO $*"; }
fallo() { echo "FALLO $*"; exit 1; }
hay() { command -v "$1" >/dev/null 2>&1; }
vale_node() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' >/dev/null 2>&1; }
responde() { curl -fsS --max-time 3 http://127.0.0.1:18110/manifest.webmanifest 2>/dev/null | grep -q Orquesta; }

# ---------- en un Mac ----------
LAUNCHD=app.orquesta.motor
PLIST=$HOME/Library/LaunchAgents/$LAUNCHD.plist
apagar_mac() {
  launchctl bootout "gui/$(id -u)/$LAUNCHD" 2>/dev/null || true
  local i; for i in $(seq 40); do launchctl print "gui/$(id -u)/$LAUNCHD" >/dev/null 2>&1 || return 0; sleep 0.25; done
}
# Las sesiones viven en tmux y siguen aunque se pare el motor: al apagarlo, se cierran. La conversación queda guardada.
cerrar_tmux_mac() { TMUX_TMPDIR=$HOME/.orquesta/tmux PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH" tmux -L orquesta kill-server 2>/dev/null || true; }
# git es de las herramientas de Apple; tmux, de sus autores, con la suma comprobada. Lo que ya haya instalado se respeta.
programas_mac() {
  if [ "$(command -v git)" = /usr/bin/git ] && ! xcode-select -p >/dev/null 2>&1; then
    xcode-select --install >/dev/null 2>&1 || true
    fallo "Faltan las herramientas de desarrollo de Apple. Acepta la ventana que se ha abierto y, cuando termine, vuelve a intentarlo"
  fi
  hay tmux && return
  paso "Instalando tmux"
  local v=3.8a arq suma tmp
  case "$(uname -m)" in
    arm64) arq=arm64 suma=548ea629c0439c44d8fdae413af509aa26e1ede9fc579fd9bdd731ef7d918aa9 ;;
    *) arq=x86_64 suma=d672f75b75151c27554ba0bd2ed18077db3d4117546381ec38ae5e669b2a2aba ;;
  esac
  tmp=$(mktemp -d)
  curl -fsSL "https://github.com/tmux/tmux-builds/releases/download/v$v/tmux-$v-macos-$arq.tar.gz" -o "$tmp/tmux.tar.gz" || fallo "No se puede descargar tmux"
  echo "$suma  $tmp/tmux.tar.gz" | shasum -a 256 -c - >/dev/null 2>&1 || fallo "La descarga de tmux no es correcta"
  tar -xzf "$tmp/tmux.tar.gz" -C "$tmp"
  install -m 755 "$tmp/tmux" "$1/tmux"
  rm -rf "$tmp"
}
arrancar_mac() {
  local node=$1 dir=$2 datos=$HOME/.orquesta i
  mkdir -p "${PLIST%/*}" "$datos/tmux"; chmod 700 "$datos" "$datos/tmux"
  # LANG: sin él, tmux cambia las tildes por guiones. TMUX_TMPDIR: macOS vacía /tmp cada pocos días.
  cat > "$PLIST" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LAUNCHD</string>
  <key>ProgramArguments</key><array>
    <string>$node</string><string>--disable-warning=ExperimentalWarning</string><string>--import</string><string>tsx</string><string>$dir/server/src/index.ts</string>
  </array>
  <key>WorkingDirectory</key><string>$dir/server</string>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>LANG</key><string>en_US.UTF-8</string>
    <key>TMUX_TMPDIR</key><string>$datos/tmux</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>AbandonProcessGroup</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$datos/motor.log</string>
  <key>StandardErrorPath</key><string>$datos/motor.log</string>
</dict></plist>
P
  apagar_mac
  launchctl enable "gui/$(id -u)/$LAUNCHD"
  launchctl bootstrap "gui/$(id -u)" "$PLIST" || fallo "macOS no deja arrancar Orquesta"
  for i in $(seq 60); do responde && { echo LISTO; return; }; sleep 0.5; done
  tail -n 15 "$datos/motor.log" 2>/dev/null || true
  fallo "Orquesta se ha instalado, pero no arranca"
}

main() {
  local repo=${ORQ_GIT:-https://github.com/Molina8/orquesta.git} rama=${ORQ_RAMA:-main} dir=$HOME/orquesta mac='' so=linux
  local como='' bin=$HOME/.local/bin
  case "$(uname -s)" in
    # Fuera de ~/orquesta, que puede ser uno de los proyectos que se traen del servidor.
    Darwin) mac=1 so=darwin dir=$HOME/.orquesta/motor; [ "$(id -u)" != 0 ] || fallo "Instálalo con tu usuario, sin sudo"
      if [ "${1:-}" = apagar ]; then apagar_mac; cerrar_tmux_mac; rm -f "$PLIST"; echo LISTO; return; fi ;;
    Linux) hay systemctl || fallo "Ese servidor no usa systemd, y Orquesta lo necesita" ;;
    *) fallo "Ese servidor no es Linux ni un Mac" ;;
  esac
  if [ "$(id -u)" = 0 ]; then bin=/usr/local/bin
  elif [ -z "$mac" ] && hay sudo && sudo -n true 2>/dev/null; then como='sudo -n'
  else como=no; fi
  mkdir -p "$bin"; export PATH="$HOME/.local/bin:$bin:$PATH${mac:+:/opt/homebrew/bin:/usr/local/bin}"

  # Programas del sistema (make y g++ son para compilar la terminal).
  local faltan=() p
  if [ -n "$mac" ]; then programas_mac "$bin"
  else for p in git curl tmux make g++ python3; do hay "$p" || faltan+=("$p"); done; fi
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
    linea=$(curl -fsSL "$base/SHASUMS256.txt" | grep -E "$so-$arq\.tar\.gz$") || fallo "No se puede descargar Node.js"
    curl -fsSL "$base/${linea##* }" -o "$tmp/${linea##* }" || fallo "No se puede descargar Node.js"
    (cd "$tmp" && if [ -n "$mac" ]; then echo "$linea" | shasum -a 256 -c - >/dev/null; else echo "$linea" | sha256sum -c --quiet; fi) || fallo "La descarga de Node.js no es correcta"
    rm -rf "$destino"; mkdir -p "$destino"
    tar -xzf "$tmp/${linea##* }" -C "$destino" --strip-components=1
    rm -rf "$tmp"
    for p in node npm npx; do ln -sf "$destino/bin/$p" "$bin/$p"; done
    hash -r; node=$bin/node
  fi

  if [ ! -e "$dir" ]; then
    paso "Descargando Orquesta"
    git clone -q --branch "$rama" "$repo" "$dir"
  elif [ ! -f "$dir/server/package.json" ]; then fallo "Ya hay una carpeta ${dir/#$HOME/~} que no es de Orquesta"; fi
  paso "Preparando el servidor"
  (cd "$dir/server" && npm ci --no-audit --no-fund --loglevel=error)
  paso "Preparando la web"
  (cd "$dir/web" && npm ci --no-audit --no-fund --loglevel=error && npm run build >/dev/null)

  if [ ! -x "$HOME/.local/bin/claude" ]; then
    paso "Instalando Claude Code"
    curl -fsSL https://claude.ai/install.sh | bash >/dev/null 2>&1 || echo "AVISO Claude Code no se ha podido instalar: hazlo luego desde una terminal"
  fi

  paso "Poniéndola en marcha"
  if [ -n "$mac" ]; then arrancar_mac "$node" "$dir"; return; fi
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
main "$@" </dev/null
