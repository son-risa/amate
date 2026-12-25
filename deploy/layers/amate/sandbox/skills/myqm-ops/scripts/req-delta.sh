#!/usr/bin/env bash
set -uo pipefail

BEFORE="${1:-}"
AFTER="${2:-}"
[ -n "$BEFORE" ] && [ -n "$AFTER" ] || { printf '  ✗ 使い方: req-delta.sh <前の木> <後の木>\n' >&2; exit 2; }
LINKS_DIR="deploy/layers/amate/six-lists/links"
CONFIG="$LINKS_DIR/links.json"
LINKS="$(cd "$AFTER" && pwd)/.generated/req-tools/links.ts"
[ -f "$LINKS" ] || { printf '  ✗ 公開の結びの道具が無い: %s（後の木で six-lists/links/req-tools.sh を先に打つ）\n' "$LINKS" >&2; exit 2; }

(cd "$AFTER" && node "$LINKS_DIR/build.ts") || {
  printf '  ✗ 後の木で経路と約束の結びを作り直せない: %s\n' "$AFTER" >&2
  exit 2
}

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
for side in before after; do
  tree="$BEFORE"; [ "$side" = after ] && tree="$AFTER"
  (cd "$tree" && node "$LINKS" --config "$CONFIG" --root . --json) > "$T/$side.json" || {
    printf '  ✗ %s の木で結びを数えられない: %s\n' "$side" "$tree" >&2
    exit 2
  }
done

node -e '
  process.on("uncaughtException", (e) => { console.error(e); process.exit(2); });
  const { readFileSync } = require("node:fs");
  const words = JSON.parse(readFileSync(process.argv[3], "utf8")).words;
  const keys = (file) => {
    const h = JSON.parse(readFileSync(file, "utf8")).holes;
    return new Set([
      ...h.rows.flatMap((r) => r.without.map((id) => `${r.name} の${words.promise}の無い行 ${id}`)),
      ...h.routesWithoutRow.map((route) => `7 覧に行の無い経路 ${route}`),
      ...h.routesWithoutPromise.map((x) => `${words.promise}の無い経路 ${x.route}`),
      ...h.nfWithoutVerify.map((id) => `確かめ方の無い${words.nonfunctional} ${id}`),
      ...h.nfManualOnly.map((id) => `確かめ方が手だけの${words.nonfunctional} ${id}`),
    ]);
  };
  const before = keys(process.argv[1]);
  const added = [...keys(process.argv[2])].filter((k) => !before.has(k));
  if (added.length === 0) {
    console.log("✓ 新しい要件の穴は無い");
    process.exit(0);
  }
  console.log(`✗ 新しい要件の穴 ${added.length} 件。行は約束か settled.json の理由で、経路はその行の約束で閉じる`);
  for (const k of added) console.log(`- ${k}`);
  process.exit(1);
' "$T/before.json" "$T/after.json" "$AFTER/$CONFIG"
