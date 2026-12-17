#!/usr/bin/env bash
# Instala pacotes apt no runner de CI com timeouts e retries.
# Mirrors do Ubuntu ocasionalmente travam sem retornar erro; limitar cada tentativa
# evita que o job fique preso ate o timeout global do workflow.
set -uo pipefail

options=(
  -o Acquire::Retries=3
  -o Acquire::http::Timeout=30
  -o Acquire::https::Timeout=30
  -o DPkg::Lock::Timeout=120
)

for attempt in 1 2 3; do
  if timeout 240 sudo apt-get "${options[@]}" update &&
    timeout 360 sudo apt-get "${options[@]}" install -y --no-install-recommends "$@"; then
    exit 0
  fi
  echo "::warning::apt tentativa ${attempt} falhou ou excedeu o tempo; tentando novamente"
  sleep 15
done
echo "::error::apt nao conseguiu instalar: $*"
exit 1
