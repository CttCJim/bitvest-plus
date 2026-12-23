#!/usr/bin/env bash
# End-to-end test: loads the real unpacked extension in headless Edge, points
# bitvest.io at a local stand-in page (mock.html) and drives it over CDP.
# Needs Node 22+, openssl and Microsoft Edge. Run from anywhere:
#   bash tests/e2e/run.sh
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
EXT="$(cd "$HERE/../.." && pwd)"
EDGE="${EDGE:-/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe}"
WORK="$(mktemp -d)"

# Self-signed cert for the stand-in. Run from $HERE with bare filenames, since
# MSYS_NO_PATHCONV (needed for the /CN= subject) also stops path conversion.
[ -f "$HERE/key.pem" ] || (cd "$HERE" && MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout key.pem -out cert.pem -days 30 -subj "/CN=bitvest.io" \
  -addext "subjectAltName=DNS:bitvest.io" >/dev/null 2>&1)

node "$HERE/server.js" & SERVER=$!
# Wait for the stand-in server, or Edge loads an error page instead.
for _ in $(seq 1 40); do curl -sk https://127.0.0.1:8443/ >/dev/null && break; sleep 0.25; done
"$EDGE" --headless=new --mute-audio --disable-gpu --no-first-run --user-data-dir="$WORK/profile" \
  --remote-debugging-port=9334 --host-resolver-rules="MAP bitvest.io 127.0.0.1:8443" \
  --ignore-certificate-errors --load-extension="$(cygpath -w "$EXT" 2>/dev/null || echo "$EXT")" \
  --window-size=1600,900 https://bitvest.io/ >/dev/null 2>&1 & EDGE_PID=$!

timeout 480 node "$HERE/drive.js"; STATUS=$?
kill "$EDGE_PID" "$SERVER" 2>/dev/null
# Edge's child processes on Windows: stop only those using this run's profile.
command -v powershell >/dev/null && powershell -NoProfile -Command \
  "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { \$_.CommandLine -like '*$(basename "$WORK")*' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }"
exit $STATUS
