#!/usr/bin/env bash
# Re-capture test/golden/baseline.json from the pre-refactor code (doc/SPEC-DB-REFACTOR.md §2).
# Needs a worktree of feature/finance-document-exports with its own node_modules, .env pointing at
# rice_refactor_base, P0 seeds and test/golden/reset-db.sh.   usage: BASE_API=<worktree> test/golden/baseline.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
here=$(pwd); base=${BASE_API:?set BASE_API to the baseline worktree}
lsof -ti tcp:4200 | xargs kill 2>/dev/null || true
(cd "$base" && ./test/golden/reset-db.sh >/dev/null)
(cd "$base" && APP_HOST=127.0.0.1 APP_PORT=4200 TZ=Asia/Bangkok SOAP_HOSTNAME=rice-soap.fixture.test SOAP_PATH=/mock \
  SOAP_ACTION=GetPaperlessData SOAP_ORGAN_CODE=LOCAL \
  node --env-file=.env --require ./prisma/mock-government-soap.cjs dist/src/main.js >/tmp/rice-base-api.log 2>&1 &)
for _ in $(seq 1 40); do curl -sf -o /dev/null http://127.0.0.1:4200/api && break; sleep 0.5; done
RICE_API_URL=http://127.0.0.1:4200 node test/golden/golden.cjs capture test/golden/out/base-a.json
(cd "$base" && ./test/golden/reset-db.sh >/dev/null)
RICE_API_URL=http://127.0.0.1:4200 node test/golden/golden.cjs capture test/golden/out/base-b.json
lsof -ti tcp:4200 | xargs kill 2>/dev/null || true
node test/golden/golden.cjs compare test/golden/out/base-a.json test/golden/out/base-b.json P0
cp test/golden/out/base-a.json test/golden/baseline.json
echo "baseline updated"
