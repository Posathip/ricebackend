#!/usr/bin/env bash
# Rebuild the local refactor DB from migrations and the fixture seeds (doc/SPEC-DB-REFACTOR.md).
# Refuses anything but the local rice_refactor* databases.
set -euo pipefail
cd "$(dirname "$0")/../.."
url=$(grep -E '^DATABASE_URL=' .env | cut -d= -f2-)
[[ "$url" =~ ^postgresql://rice_test:[^@]+@127\.0\.0\.1:55438/rice_refactor[a-z_]*$ ]] || { echo "refusing DATABASE_URL"; exit 1; }
npx prisma migrate reset --force --skip-seed --skip-generate >/dev/null
export RICE_FIXTURE_DATE=${RICE_FIXTURE_DATE:-2026-11-30}
export FINANCE_E2E_PASSWORD=${FINANCE_E2E_PASSWORD:-RiceF2026}
node --env-file=.env prisma/seed-local.cjs
node --env-file=.env prisma/seed-finance-local.cjs
