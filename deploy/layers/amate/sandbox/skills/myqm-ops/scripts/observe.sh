#!/usr/bin/env bash
set -uo pipefail

STATE="${MYQM_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/myqm-canary}"
LOG="$STATE/observations.log"

say() { printf '  %s\n' "$*"; }

debt() {
  [ -f "$LOG" ] || return 0
  awk -F'\t' '
    $1 == "owed" { sha = $3; at = $2; n++ }
    $1 == "observed" { sha = ""; n = 0 }
    END { if (sha != "") printf "%s\t%s\t%d\n", sha, at, n }
  ' "$LOG"
}

case "${1:-}" in
  --owe)
    sha="${2:?--owe には sha が要る}"
    mkdir -p "$STATE" 2>/dev/null && printf 'owed\t%s\t%s\n' "$(date +%FT%T%z)" "$sha" >> "$LOG" || {
      say "✗ **観測の借りを記録できない**: $LOG"
      exit 1
    }
    say "観測の借り: ${sha}（本番の画面を数えて scripts/observe.sh で記録するまで、次の入れ替えと取り込みが鳴る）"
    exit 0
    ;;
  --owed)
    if [ ! -d "$STATE" ]; then
      say "観測の借りは確かめていない: 入れ替えの記録の置き場が無い（${STATE}）"
      say "    → 器の中か、canary を走らせていない機械。本番機で見るか MYQM_STATE_DIR を渡す"
      exit 3
    fi
    owed="$(debt)"
    if [ -z "$owed" ]; then
      say "✓ 観測の借りは無い（${LOG}）"
      exit 0
    fi
    IFS=$'\t' read -r sha at n <<< "$owed"
    say "✗ **本番 $sha の画面を観測していない**（$at に入れ替えた）"
    [ "$n" -gt 1 ] && say "    その前の $((n - 1)) 回の入れ替えも観測されないまま"
    say "    → ログインしたブラウザで browser/visible-english.txt を数え、scripts/observe.sh $sha <誰> < 画面ごとの行"
    exit 1
    ;;
  -* | "")
    say "✗ 使い方: observe.sh <sha> <誰> < 画面ごとの行 ／ observe.sh --owed ／ observe.sh --owe <sha>"
    exit 2
    ;;
esac

want="$1"
who="${2:-}"
[ -n "$who" ] || { say "✗ 誰が観測したかが無い"; say "    → observe.sh <sha> <誰> < 画面ごとの行"; exit 2; }
[ "${#want}" -ge 7 ] || { say "✗ sha が短すぎる: ${want}（7 字以上）"; exit 2; }
owed="$(debt)"
[ -n "$owed" ] || { say "✗ 観測の借りが無い（${LOG}）。入れ替えていない版の観測は記録しない"; exit 2; }
IFS=$'\t' read -r sha _ <<< "$owed"
case "$sha" in
  "$want"*) ;;
  *) say "✗ 借りは $sha に在る。$want ではない"; exit 2 ;;
esac

summary="$(node -e '
  const lines = require("node:fs").readFileSync(0, "utf8").split("\n").filter((l) => l.trim());
  const screens = lines.map((line, i) => {
    let v = JSON.parse(line);
    if (typeof v === "string") v = JSON.parse(v);
    const ok = v && typeof v.path === "string" && Array.isArray(v.english) &&
      v.english.every((e) => Array.isArray(e) && typeof e[0] === "string" && Number.isInteger(e[1]) && e[1] > 0);
    if (!ok) throw new Error(`${i + 1} 行目が visible-english.txt の結果の形でない: ${line}`);
    return v;
  });
  if (screens.length === 0) throw new Error("画面が 1 つも無い");
  const flat = (s) => s.replace(/[\t\n]+/g, " ");
  const left = screens.flatMap((s) => s.english.map(([text, n]) => `${flat(s.path)} ${flat(text)} ×${n}`));
  const count = screens.reduce((sum, s) => sum + s.english.reduce((m, [, n]) => m + n, 0), 0);
  process.stdout.write([screens.length, screens.map((s) => flat(s.path)).join(","), count, left.join(" | ")].join("\t"));
' 2>&1)" || { say "✗ 画面の行が読めない"; printf '%s\n' "$summary" | grep -E 'Error' | sed -n 1p | sed 's/^/    /'; exit 2; }

IFS=$'\t' read -r screens paths count left <<< "$summary"
printf 'observed\t%s\t%s\t%s\t%s\t%s\t%s\n' "$(date +%FT%T%z)" "$sha" "$who" "$paths" "$count" "${left:-}" >> "$LOG" || {
  say "✗ **観測を記録できない**: $LOG"
  exit 1
}
say "✓ 記録した: $sha を $who が観測。画面 ${screens}（${paths}）、英語 $count 件"
[ "$count" -gt 0 ] && say "    残った英語: $left" && say "    → 訳を足す"
exit 0
