#!/usr/bin/env bash
# Prueba el instalador en un Mac de usar y tirar (el de GitHub): instala Orquesta de verdad. No lo ejecutes en el tuyo.
set -euo pipefail
[ -n "${CI:-}" ] || { echo "Solo para las pruebas de GitHub"; exit 1; }
cd "$(dirname "$0")/.."
bien() { echo "✓ $*"; }; mal() { echo "✗ $*"; tail -n 30 ~/.orquesta/motor.log 2>/dev/null; exit 1; }
api() { curl -fsS --max-time 5 "$@"; }
export PATH=/usr/bin:/bin:/usr/sbin:/sbin # como lo lanza una app: sin Homebrew ni el Node de GitHub
# Un Mac vacío: sin el Node ni el tmux que trae el de GitHub.
for p in node npm npx tmux; do for d in /opt/homebrew/bin /usr/local/bin; do [ ! -e "$d/$p" ] || sudo mv "$d/$p" "$d/$p.quitado"; done; done

bash scripts/instalar.sh | tee uno.log
[ "$(tail -n 1 uno.log)" = LISTO ] || mal "no acaba en LISTO"
api http://127.0.0.1:18110/api/version && echo && bien "responde"
~/.local/bin/node -v && ~/.local/bin/tmux -V && bien "con su Node y su tmux" || mal "programas"
[ -f ~/.orquesta/motor/server/package.json ] && [ ! -e ~/orquesta ] && bien "instalado en ~/.orquesta/motor" || mal "carpeta"
[ "$(stat -f %Lp ~/.orquesta)" = 700 ] && bien "datos privados" || mal "permisos de ~/.orquesta"

pid() { launchctl print "gui/$(id -u)/app.orquesta.motor" | awk '/^\tpid = /{print $3}'; }
antes=$(pid); kill -9 "$antes"
for _ in $(seq 60); do sleep 0.5; ahora=$(pid); [ -n "$ahora" ] && [ "$ahora" != "$antes" ] && api -o /dev/null http://127.0.0.1:18110/api/version 2>/dev/null && break; done
[ -n "$ahora" ] && [ "$ahora" != "$antes" ] && bien "si se cae, vuelve" || mal "no vuelve al caerse"

bash scripts/instalar.sh > dos.log; [ "$(tail -n 1 dos.log)" = LISTO ] && bien "se puede repetir" || mal "repetir"

# La terminal, desde el motor que ha arrancado launchd: con su tmux y con las tildes bien.
~/.local/bin/node scripts/probar-sesion-mac.mjs || mal "una sesión"

pgrep -qf 'tmux.*-L orquesta' || mal "no hay tmux que cerrar"
bash scripts/instalar.sh apagar
! pgrep -qf 'tmux.*-L orquesta' && bien "cierra sus sesiones" || mal "quedan sesiones"
! api -o /dev/null http://127.0.0.1:18110/api/version 2>/dev/null && [ ! -e ~/Library/LaunchAgents/app.orquesta.motor.plist ] && [ -f ~/.orquesta/orquesta.db ] && bien "se apaga sin borrar nada" || mal "apagar"
