#!/usr/bin/env bash
set -uo pipefail

REPO=yc-software/qm
LIMIT=500
MARK_FILE="${MYQM_ISSUES_MARK:-$HOME/.local/state/myqm-ops/issues-mark}"
ADVANCE=0
[ "${1:-}" = "--mark" ] && ADVANCE=1

if [ ! -s "$MARK_FILE" ]; then
  printf '  ✗ 前に読んだ時点の印が無い: %s\n' "$MARK_FILE" >&2
  printf '      → 初めてなら、読み始める時点を UTC で書く（例は 14 日前）:\n' >&2
  printf '        mkdir -p "%s" && node -e '\''console.log(new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 19) + "Z")'\'' > "%s"\n' "$(dirname "$MARK_FILE")" "$MARK_FILE" >&2
  exit 2
fi
SINCE="$(tr -d '[:space:]' < "$MARK_FILE")"
NOW="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
ERR="$(mktemp)"
trap 'rm -f "$ERR"' EXIT

if ! got="$(gh --repo "$REPO" issue list --state all --limit "$LIMIT" --search "updated:>=$SINCE" \
  --json number,title,state,createdAt,closedAt,labels,comments,url 2> "$ERR")"; then
  printf '  ✗ issue の一覧を取れない: %s\n' "$(cat "$ERR")" >&2
  exit 2
fi

printf '%s' "$got" | node -e '
  const [since, limit, repo] = process.argv.slice(1);
  const rows = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (rows.length >= Number(limit)) {
    console.error(`  ✗ ${rows.length} 件で、一度に引ける上限 ${limit} 件に届いた。残りを落とすので、印を進めない`);
    console.error(`      → 印は動かさない。区間を区切って読む: gh --repo ${repo} issue list --state all --limit ${limit} --search "updated:${since}..<途中の時刻>" を読み終えたら、印を <途中の時刻> に書き換えて打ち直す`);
    process.exit(2);
  }
  const safety = /secur|vulnerab|secret|token|credential|leak|exfiltrat|inject|auth|permission|privilege|xss|csrf|ssrf/i;
  const cell = (v) => String(v ?? "").replace(/\s+/g, " ");
  let flagged = 0;
  for (const i of rows.sort((a, b) => a.number - b.number)) {
    const what = [];
    if (i.createdAt >= since) what.push("新しい");
    if (i.closedAt && i.closedAt >= since) what.push("閉じた");
    const fresh = (i.comments ?? []).filter((c) => c.createdAt >= since).length;
    if (fresh) what.push(`コメント ${fresh}`);
    if (!what.length) what.push("ほかの変化");
    const labels = (i.labels ?? []).map((l) => cell(l.name));
    const safe = labels.some((l) => safety.test(l));
    if (safe) flagged++;
    console.log([safe ? "安全" : "", i.number, i.state, what.join("・"), labels.join(","), cell(i.title), cell(i.url)].join("\t"));
  }
  console.error(`  ${since} から ${rows.length} 件（安全の印 ${flagged} 件）`);
' "$SINCE" "$LIMIT" "$REPO" || exit 2

if [ "$ADVANCE" = 1 ]; then
  printf '%s\n' "$NOW" > "$MARK_FILE"
  printf '  ✓ 読んだ時点の印を %s に進めた\n' "$NOW" >&2
else
  printf '  → 読み終えたら --mark を付けて打ち直し、印を進める（読む前に進めない）\n' >&2
fi
