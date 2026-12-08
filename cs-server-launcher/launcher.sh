#!/usr/bin/env sh
# CS Server Launcher - Linux / macOS
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js was not found. Install it for free from https://nodejs.org/ and try again."
  exit 1
fi
exec node server.js "$@"
