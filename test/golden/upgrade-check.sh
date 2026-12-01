#!/usr/bin/env bash
# Data-migration proof (doc/SPEC-DB-REFACTOR.md §2): take the old-code DB after a full golden run
# (rice_refactor_base, filled by baseline.sh), copy it, apply this branch's migrations, and compare
# the final read-out with what the old code returned for the same data.   usage: test/golden/upgrade-check.sh P4
set -euo pipefail
phase=${1:?phase}
cd "$(dirname "$0")/../.."
out=test/golden/out
docker exec rice-local-spec-db psql -U rice_test -d postgres -qc "drop database if exists rice_refactor_upgrade" \
  -c "create database rice_refactor_upgrade template rice_refactor_base"
url=$(grep -E '^DATABASE_URL=' .env | cut -d= -f2-); up="${url%/*}/rice_refactor_upgrade"
DATABASE_URL="$up" npx prisma migrate deploy | tail -1
lsof -ti tcp:4300 | xargs kill 2>/dev/null || true
DATABASE_URL="$up" APP_HOST=127.0.0.1 APP_PORT=4300 TZ=Asia/Bangkok SOAP_HOSTNAME=rice-soap.fixture.test SOAP_PATH=/mock \
  SOAP_ACTION=GetPaperlessData SOAP_ORGAN_CODE=LOCAL \
  node --env-file=.env --require ./prisma/mock-government-soap.cjs dist/src/main.js >"$out/upgrade-api.log" 2>&1 &
for _ in $(seq 1 40); do curl -sf -o /dev/null http://127.0.0.1:4300/api && break; sleep 0.5; done
RICE_API_URL=http://127.0.0.1:4300 node test/golden/golden.cjs capture-reads "$out/upgrade-$phase.json"
lsof -ti tcp:4300 | xargs kill 2>/dev/null || true
node test/golden/golden.cjs after-reads test/golden/baseline.json "$out/baseline-after.json"
node test/golden/golden.cjs compare "$out/baseline-after.json" "$out/upgrade-$phase.json" "$phase"
