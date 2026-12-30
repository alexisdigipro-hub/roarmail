#!/bin/bash
# The real app, from end to end, against a made-up mail server on this computer. Linux, as root (a cloud session).
# Needs: apt-get update && apt-get install -y --no-install-recommends dovecot-core dovecot-imapd xvfb
#        npm install && npm run build
# APP=<folder> tests another copy, e.g. the app.asar of a release, unpacked. Pictures and logs stay in $E2E_DIR.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); export E2E_DIR=${E2E_DIR:-/tmp/roarmail-e2e}; D=$E2E_DIR
. "$HERE/server.sh"
node "$HERE/seed.cjs" 300
export PLAYWRIGHT=${PLAYWRIGHT:-$(node -p "require.resolve('playwright')" 2>/dev/null || echo playwright)}
xvfb-run -a node "$HERE/walk.cjs"
