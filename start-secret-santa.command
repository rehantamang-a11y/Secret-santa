#!/bin/bash
set -e

cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  printf 'Install Node.js 22.13 or later, then open this launcher again.\n'
  exit 1
fi

if [[ -f dist/index.html && -f dist/assets/app.js && -f dist/assets/app.css ]]; then
  exec node server.mjs
fi

exec npm start
