#!/usr/bin/env bash
# Generate a migration from schema.prisma vs. existing migrations (non-interactive `migrate dev --create-only`).
# usage: test/golden/new-migration.sh <name>   → prints the folder; edit migration.sql for data steps.
set -euo pipefail
cd "$(dirname "$0")/../.."
url=$(grep -E '^DATABASE_URL=' .env | cut -d= -f2-)
shadow="${url%/*}/rice_refactor_shadow"
last=$(ls prisma/migrations | grep -E "^[0-9]{14}_" | tail -1 | cut -c1-14); dir="prisma/migrations/$((last + 100))_$1"
mkdir -p "$dir"
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "$shadow" --script | python3 -c '
import re, sys
# drop the no-op createdAt/updatedAt default rewrites Prisma emits for dbgenerated() defaults
sql = sys.stdin.read()
sql = re.sub(r"ALTER COLUMN \"(createdAt|updatedAt)\" SET DEFAULT timezone\(.Asia/Ho_Chi_Minh., now\(\)\)(,\n|;)", lambda m: "" if m.group(2) == ",\n" else ";", sql)
sql = re.sub(r"-- AlterTable\nALTER TABLE \"[^\"]+\" ;\n\n", "", sql)
sql = re.sub(r",\n;", ";", sql)
print(sql, end="")' > "$dir/migration.sql"
echo "$dir"
