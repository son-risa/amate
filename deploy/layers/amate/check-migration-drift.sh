#!/usr/bin/env bash
set -uo pipefail
trap '' PIPE

cd "$(dirname "$0")/../../.."

TREE="${1:-.}"
PSQL="${MYQM_PSQL:-/opt/homebrew/opt/postgresql@17/bin/psql}"
DB="${MYQM_DB:-qm}"

if [ ! -x "$PSQL" ]; then
  echo "check-migration-drift: psql not found at $PSQL; set MYQM_PSQL" >&2
  exit 3
fi

applied="$(mktemp)"
said="$(mktemp)"
trap 'rm -f "$applied" "$said"' EXIT

if ! "$PSQL" -XqAt -F $'\t' "$DB" \
  -c "SELECT id, checksum FROM qm_schema_migrations ORDER BY id" > "$applied" 2> "$said"; then
  echo "check-migration-drift: cannot read qm_schema_migrations from $DB" >&2
  sed 's/^/  /' "$said" >&2
  exit 3
fi

rows=$(grep -c "" "$applied")
if [ "${rows:-0}" -eq 0 ]; then
  echo "check-migration-drift: $DB records no migration, so nothing can be compared" >&2
  exit 3
fi

if [ ! -d "$TREE" ]; then
  echo "check-migration-drift: tree $TREE does not exist" >&2
  exit 3
fi

(cd "$TREE" && node --input-type=module - "$applied" <<'MJS') > "$said"
import { readFileSync } from "node:fs";
try {
  const gate = await import("./deploy/layers/amate/migration-drift.ts");
  const declared = gate.declaredMigrations();
  const applied = gate.parseAppliedRows(readFileSync(process.argv[2], "utf8"));
  if (![...applied.keys()].some((id) => declared.byId.has(id))) {
    console.error("no applied id matches a declared one, so the rows were not read as id and checksum");
    process.exit(3);
  }
  console.log(gate.report(declared, applied));
  console.log(gate.driftAgainst(declared.byId, applied).length ? "verdict=drift" : "verdict=agree");
} catch (error) {
  console.error(error);
  process.exit(3);
}
MJS
node_rc=$?
verdict="$(tail -n 1 "$said")"
sed '$d' "$said" || true

case "$node_rc:$verdict" in
  0:verdict=agree) rc=0 ;;
  0:verdict=drift) rc=1 ;;
  *) rc=3 ;;
esac

case "$rc" in
  0) echo "check-migration-drift: the running database agrees with every migration this tree declares" || true ;;
  1) echo "check-migration-drift: a migration this tree declares differs from the one the database applied" >&2 || true ;;
  *) echo "check-migration-drift: the comparison did not run (node rc=$node_rc), so nothing was judged" >&2 || true ;;
esac
exit "$rc"
