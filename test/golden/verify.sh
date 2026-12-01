#!/usr/bin/env bash
# One verification round for a DB-refactor phase (doc/SPEC-DB-REFACTOR.md §2):
# build → fresh DB → golden capture/compare → fresh DB → jest + finance API → Playwright.
# Expects the web dev server on :8100 (VITE_RICE_API_URL=http://127.0.0.1:4100).
# usage: test/golden/verify.sh P1
set -uo pipefail
phase=${1:?phase}
cd "$(dirname "$0")/../.."
api=$(pwd); web="$api/../web"; out=test/golden/out; mkdir -p "$out"
export RICE_API_URL=http://127.0.0.1:4100 E2E_BASE_URL=http://127.0.0.1:8100 E2E_API_URL=http://127.0.0.1:4100
export FINANCE_E2E_EMAIL=rice-finance@example.test FINANCE_E2E_PASSWORD=RiceF2026
export E2E_EMAIL=rice-smoke@example.test E2E_PASSWORD=RiceT2026 RICE_FIXTURE_DATE=2026-11-30
status=0; step() { echo; echo "== $*"; }
fail() { echo "FAIL: $*"; status=1; }

step build
npx prisma generate >/dev/null && npm run build >"$out/build.log" 2>&1 || { tail -30 "$out/build.log"; exit 1; }

start_api() {
  lsof -ti tcp:4100 | xargs kill 2>/dev/null; sleep 1
  APP_HOST=127.0.0.1 APP_PORT=4100 TZ=Asia/Bangkok SOAP_HOSTNAME=rice-soap.fixture.test SOAP_PATH=/mock \
    SOAP_ACTION=GetPaperlessData SOAP_ORGAN_CODE=LOCAL \
    node --env-file=.env --require ./prisma/mock-government-soap.cjs dist/src/main.js >"$out/api.log" 2>&1 &
  for _ in $(seq 1 40); do curl -sf -o /dev/null http://127.0.0.1:4100/api && return 0; sleep 0.5; done
  tail -30 "$out/api.log"; exit 1
}

step "golden ($phase)"
./test/golden/reset-db.sh >/dev/null || exit 1
start_api
node test/golden/golden.cjs capture "$out/$phase.json" || fail capture
node test/golden/golden.cjs compare test/golden/baseline.json "$out/$phase.json" "$phase" || fail golden

step "jest + finance API"
./test/golden/reset-db.sh >/dev/null || exit 1
npx jest 2>&1 | grep -E "^Tests:|FAIL" ; [ "${PIPESTATUS[0]}" -eq 0 ] || fail jest
node --test test/finance.local.cjs 2>&1 | grep -E "^ℹ (pass|fail)|^✖" ; [ "${PIPESTATUS[0]}" -eq 0 ] || fail finance
node --test test/db-refactor.local.cjs 2>&1 | grep -E "^ℹ (pass|fail)|^✖" ; [ "${PIPESTATUS[0]}" -eq 0 ] || fail "declared changes"

step "web typecheck + Playwright"
./test/golden/reset-db.sh >/dev/null || exit 1
(cd "$web" && npx tsc -b) || fail "web tsc"
(cd "$web" && npx playwright test --workers=2 --reporter=line 2>&1 | tail -4; exit "${PIPESTATUS[0]}") || fail playwright

echo; [ $status -eq 0 ] && echo "VERIFY $phase: PASS" || echo "VERIFY $phase: FAIL"
exit $status
