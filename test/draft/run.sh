#!/bin/bash
# The Edge Function roarmail-draft, whole, against the made-up mail server of ../e2e and a stand-in Supabase: nothing
# real is touched. Needs what ../e2e/run.sh needs, and deno (DENO=<path>); python3 with reportlab, python-docx,
# openpyxl, python-pptx and Pillow makes the files it opens.
set -e
ROOT=$(cd "$(dirname "$0")/../.." && pwd); HERE=$ROOT/test/e2e; export E2E_DIR=${E2E_DIR:-/tmp/roarmail-draft-test}; D=$E2E_DIR
. "$HERE/server.sh"
mkdir "$D/files"; python3 "$ROOT/test/draft/files.py" "$D/files"
PORT=4801 node "$ROOT/test/draft/supabase.mjs" & SB=$!
(cd "$ROOT/supabase/functions/roarmail-draft" && exec env -u HTTPS_PROXY -u HTTP_PROXY DENO_NO_PACKAGE_JSON=1 DENO_CERT="$D/ca.crt" SUPABASE_URL=http://localhost:4801 SUPABASE_SERVICE_ROLE_KEY=service SUPABASE_ANON_KEY=anon ARCHIVE_VAULT=http://localhost:4801/vault "${DENO:-deno}" run -A --no-lock --node-modules-dir=none index.ts > "$D/fn.log" 2>&1) & FN=$!
trap 'kill $SB $FN 2>/dev/null; stop' EXIT
for i in $(seq 40); do curl -s --noproxy localhost localhost:8000 >/dev/null && break; sleep 0.5; done
node "$ROOT/test/draft/walk.mjs" || { tail -20 "$D/fn.log"; exit 1; }
