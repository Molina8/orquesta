#!/bin/bash
# statusLine de Claude Code para sesiones de Orquesta: reenvía el JSON al servidor y pinta una línea corta.
url="$1"
input=$(cat)
printf '%s' "$input" | curl -s -m 2 -X POST -H 'Content-Type: application/json' --data-binary @- "$url" >/dev/null 2>&1
printf 'Orquesta · %s · contexto %s%%\n' "$(jq -r '.model.display_name // "?"' <<<"$input")" "$(jq -r '.context_window.used_percentage // 0 | floor' <<<"$input")"
