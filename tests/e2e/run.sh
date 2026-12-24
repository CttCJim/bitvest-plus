#!/usr/bin/env bash
# End-to-end test: loads the real unpacked extension in headless Edge, points
# bitvest.io at a local stand-in page (mock.html) and drives it over CDP.
# Needs Node 22+, openssl and Microsoft Edge. Run from anywhere:
#   bash tests/e2e/run.sh              all parts, side by side, each in its own browser
#   PART=main|hover|quests|quests2 bash ...    just one of them
set -u
if [ -z "${PART:-}" ]; then
  HOVER_LOG="$(mktemp)" QUESTS_LOG="$(mktemp)" QUESTS2_LOG="$(mktemp)"
  # The certificate is made first, so the parts don't all try to.
  PART=cert bash "$0"
  PART=hover bash "$0" >"$HOVER_LOG" 2>&1 & HOVER=$!
  PART=quests bash "$0" >"$QUESTS_LOG" 2>&1 & QUESTS=$!
  PART=quests2 bash "$0" >"$QUESTS2_LOG" 2>&1 & QUESTS2=$!
  PART=main bash "$0"; A=$?
  wait "$HOVER"; B=$?
  wait "$QUESTS"; C=$?
  wait "$QUESTS2"; D=$?
  echo "--- values on hover"
  cat "$HOVER_LOG"; rm -f "$HOVER_LOG"
  echo "--- quest assist"
  cat "$QUESTS_LOG"; rm -f "$QUESTS_LOG"
  echo "--- quest assist, second half"
  cat "$QUESTS2_LOG"; rm -f "$QUESTS2_LOG"
  exit $((A || B || C || D))
fi
export PART WEB_PORT=8443 CDP_PORT=9334
[ "$PART" = hover ] && WEB_PORT=8444 CDP_PORT=9335
[ "$PART" = quests ] && WEB_PORT=8445 CDP_PORT=9336
[ "$PART" = quests2 ] && WEB_PORT=8446 CDP_PORT=9337
HERE="$(cd "$(dirname "$0")" && pwd)"
EXT="$(cd "$HERE/../.." && pwd)"
EDGE="${EDGE:-/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe}"
WORK="$(mktemp -d)"

# Self-signed cert for the stand-in. Run from $HERE with bare filenames, since
# MSYS_NO_PATHCONV (needed for the /CN= subject) also stops path conversion.
[ -f "$HERE/key.pem" ] || (cd "$HERE" && MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout key.pem -out cert.pem -days 30 -subj "/CN=bitvest.io" \
  -addext "subjectAltName=DNS:bitvest.io" >/dev/null 2>&1)

[ "$PART" = cert ] && exit 0

node "$HERE/server.js" & SERVER=$!
# Wait for the stand-in server, or Edge loads an error page instead.
for _ in $(seq 1 40); do curl -sk https://127.0.0.1:$WEB_PORT/ >/dev/null && break; sleep 0.25; done
"$EDGE" --headless=new --mute-audio --disable-gpu --no-first-run --user-data-dir="$WORK/profile" \
  --remote-debugging-port=$CDP_PORT --host-resolver-rules="MAP bitvest.io 127.0.0.1:$WEB_PORT" \
  --ignore-certificate-errors --load-extension="$(cygpath -w "$EXT" 2>/dev/null || echo "$EXT")" \
  --window-size=1600,900 https://bitvest.io/ >/dev/null 2>&1 & EDGE_PID=$!

timeout 480 node "$HERE/drive.js"; STATUS=$?
kill "$EDGE_PID" "$SERVER" 2>/dev/null
# Edge's child processes on Windows: stop only those using this run's profile.
command -v powershell >/dev/null && powershell -NoProfile -Command \
  "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { \$_.CommandLine -like '*$(basename "$WORK")*' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }"
exit $STATUS
