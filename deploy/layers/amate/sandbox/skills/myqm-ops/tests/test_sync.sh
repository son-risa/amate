#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TOOL="$HERE/../scripts/sync.sh"
ROOT="$(cd "$HERE/../../../../../../.." && pwd)"
[ -f "$TOOL" ] || { echo "  ✗ sync.sh が無い: $TOOL"; exit 2; }

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
export MYQM_STATE_DIR="$T/canary-state"
OBSERVE="$HERE/../scripts/observe.sh"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
fail=0
passed=0
ok()  { printf '  ✓ %-10s %s\n' "$1" "$2"; passed=$((passed + 1)); }
bad() { printf '  ✗ %-10s %s\n' "$1" "$2"; fail=1; }

pass_test() { mkdir -p "$(dirname "$1")"; printf 'import { test } from "node:test";\ntest("holds", () => {});\n' > "$1"; }
seed() {
  local w="$1"
  mkdir -p "$w/deploy/layers/amate/test"
  cp "$ROOT/deploy/layers/amate/new-surface.ts" "$w/deploy/layers/amate/"
  cp "$ROOT/deploy/layers/amate/surfaces.ts" "$ROOT/deploy/layers/amate/fork-lines-lost.ts" "$ROOT/deploy/layers/amate/program.ts" "$ROOT/deploy/layers/amate/plugin-routes.ts" "$w/deploy/layers/amate/"
  mkdir -p "$w/.vicara/ledger"
  cp "$ROOT/.vicara/ledger/plugin-routes.json" "$w/.vicara/ledger/"
  ln -s "$ROOT/node_modules" "$w/node_modules"
  cp "$ROOT/deploy/layers/amate/test/route-tables.ts" "$w/deploy/layers/amate/test/"
  for f in deploy/layers/amate/test/core-message-ja \
           deploy/layers/amate/test/route-auth deploy/layers/amate/test/audit-call-path \
           deploy/layers/amate/test/promise-table plugins/web-ui/test/admin/i18n plugins/web-ui/test/admin/operator-data-i18n \
           plugins/web-ui/test/admin/dense-list-i18n \
           plugins/web-ui/test/bare-copy plugins/web-ui/test/i18n-source plugins/web-ui/test/i18n plugins/web-ui/test/rendered-ja \
           plugins/auth/test/i18n test/plugin-env-readers cli/test/upstream-owned; do
    pass_test "$w/$f.test.ts"
  done
  mkdir -p "$w/scripts"
  printf 'import { spawnSync } from "node:child_process";\nconst files = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--jobs");\nprocess.exit(spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" }).status ?? 1);\n' > "$w/scripts/run-pg-tests.mjs"
  printf '{"type":"module","scripts":{"lint:ox":"true","lint":"true","format:check":"true","typecheck":"true"}}\n' > "$w/package.json"
  for p in auth portal web-ui; do mkdir -p "$w/plugins/$p"; printf '{"type":"module","scripts":{"typecheck":"true"}}\n' > "$w/plugins/$p/package.json"; done
  printf 'shared line\n' > "$w/src.txt"
}

git init -q --bare -b main "$T/origin.git"
git init -q --bare -b main "$T/upstream.git"
W="$T/work"
git init -q -b main "$W"
g() { git -C "$W" -c user.email=t@t -c user.name=t "$@"; }
seed "$W"
g add -A && g commit -qm base
g remote add origin "$T/origin.git"
g remote add upstream "$T/upstream.git"
g push -q origin main
g push -q upstream main:main
g branch -q production
BASE="$(g rev-parse HEAD)"

g commit -q --allow-empty -m fork-ahead && g push -q origin main
FORK="$(g rev-parse HEAD)"

U="$T/up"; git clone -q "$T/upstream.git" "$U"
gu() { git -C "$U" -c user.email=t@t -c user.name=t "$@"; }
printf 'upstream only\n' > "$U/new.txt"; gu add -A; gu commit -qm up1; gu push -q origin main

g checkout -q "$BASE"
out="$(MYQM_DIR="$W" MYQM_MAINLINE=production MYQM_SYNC_BRANCH=s1 bash "$TOOL" 2>&1)"; rc=$?
[ "$rc" = 0 ] && ok clean "衝突なしで入れば、そのまま点検が走って通る" || bad clean "衝突なしの取り込みが rc=$rc"
grep -q '点検はすべて通った' <<< "$out" && ok autorun "merge の直後に点検を自分で走らせる" || bad autorun "merge の後に点検が走っていない"
grep -q '観測の借りは確かめていない' <<< "$out" && ok unseen "入れ替えの記録が見えない所では、借りを確かめていないと言う（止めない）" || bad unseen "記録が見えないことを言わない"
[ "$(g merge-base s1 "$FORK")" = "$FORK" ] && ok base "枝は origin/main から切る（canary の MYQM_MAINLINE が立っていても、手元の古い production からは切らない）" || bad base "枝が origin/main を含まない"

printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("drops the promise", () => { assert.fail("promise lost"); });\n' > "$W/plugins/web-ui/test/i18n.test.ts"
cp "$ROOT/deploy/layers/amate/red-rows.ts" "$W/deploy/layers/amate/"
out="$(cd "$T" && MYQM_DIR=work bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && ok red "1 本でも赤なら rc=1" || bad red "赤い点検が rc=$rc"
grep -q 'drops the promise' <<< "$out" && ok names "赤い試験の名前を出す" || bad names "どの試験が赤いかを出していない"
rows="$(node "$ROOT/deploy/layers/amate/cut-card.ts" "$(sed -n 's/^ *赤の一覧: node .*cut-card\.ts //p' <<< "$out")" 2>&1)"
[ "$(wc -l <<< "$rows")" -eq 1 ] && grep -q 'i18n.test.ts › drops the promise.*promise lost' <<< "$rows" && ok rows "点検が案内した置き場から、赤い試験を 1 行ずつ、落ちた文つきで並べる" || bad rows "赤の一覧が出ない: $rows"
grep -q '✓ .*plugins/auth' <<< "$out" && ok goes-on "赤が出ても残りの点検を止めない（赤い web-ui の後の auth が走る）" || bad goes-on "赤の後の点検が走っていない"
rm "$W/deploy/layers/amate/red-rows.ts"
pass_test "$W/plugins/web-ui/test/i18n.test.ts"
cp "$W/package.json" "$T/package.json.ok"
printf '{"type":"module","scripts":{"lint:ox":"true","lint":"echo nested-ternary >&2; exit 1","format:check":"echo code-style-issues >&2; exit 1","typecheck":"true"}}\n' > "$W/package.json"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q '✗ .*npm run -s lint  (rc=1)' <<< "$out" && grep -q '✗ .*npm run -s format:check  (rc=1)' <<< "$out" && ok lint "eslint と format:check の赤も点検で赤（CI の Lint の job で初めて知らない）" || bad lint "lint か format:check の赤を通した（rc=${rc}）"
cp "$T/package.json.ok" "$W/package.json"

mkdir -p "$T/aside" && mv "$W"/deploy/layers/amate/test/*.test.ts "$T/aside/"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && ok noglob "層の試験が 1 本も当たらなければ赤（node --test は 0 本で rc=0 を返す）" || bad noglob "当たらない glob を緑と読んだ（rc=${rc}）"
mv "$T/aside/"*.test.ts "$W/deploy/layers/amate/test/"

printf '<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> upstream/main\n' > "$W/src.txt"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 2 ] && grep -q 'src.txt' <<< "$out" && ok marker "衝突の印が残った file があれば点検せずに止める" || bad marker "衝突の印を見逃した（rc=${rc}）"
g checkout -q -- src.txt

printf 'ours\n=======\ntheirs\n' > "$W/src.txt"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 2 ] && ok separator "上下の印を消して区切りだけ残した解き残しも止める" || bad separator "区切りだけの解き残しを見逃した（rc=${rc}）"
g checkout -q -- src.txt
printf 'Title\n=======\n' > "$W/notes.md"; g add notes.md; g commit -qm notes
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 0 ] && ok heading "Markdown の見出しの下線は解き残しと読まない" || bad heading "見出しの下線で止まった（rc=${rc}）"
bash "$OBSERVE" --owe "$FORK" > /dev/null
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 0 ] && grep -q "✗ .*本番 $FORK の画面を観測していない" <<< "$out" && ok owed-check "点検でも観測していない本番を ✗ で名指しする（点検の判定は変えない）" || bad owed-check "点検が観測の借りを鳴らさない（rc=${rc}）"
out="$(MYQM_DIR="$W" MYQM_SYNC_BRANCH=s-owed bash "$TOOL" 2>&1)"; rc=$?
[ "$rc" = 2 ] && grep -q "✗ .*本番 $FORK の画面を観測していない" <<< "$out" && ! g rev-parse -q --verify s-owed > /dev/null && ok owed-merge "観測していない本番の上には取り込みを始めない（枝も切らない）" || bad owed-merge "観測の借りがあるのに取り込みを始めた（rc=${rc}）"
printf '{"path":"/","english":[]}\n' | bash "$OBSERVE" "$FORK" t > /dev/null
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 0 ] && ! grep -q '観測していない' <<< "$out" && ok observed "観測を記録すれば鳴りやむ" || bad observed "観測を記録しても鳴りやまない（rc=${rc}）"
printf '<<<<<<< HEAD\nnew\n>>>>>>> upstream/main\n' > "$W/fresh.txt"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 2 ] && grep -q 'fresh.txt' <<< "$out" && ok untracked "まだ add していない file の印も止める" || bad untracked "未追跡の file の印を見逃した（rc=${rc}）"
rm -f "$W/fresh.txt"

g checkout -q -b c1 "$BASE"; printf 'fork side\n' > "$W/src.txt"; g commit -qam fork-side
gu checkout -q main; printf 'upstream side\n' > "$U/src.txt"; gu commit -qam up-side; gu push -q origin main
g fetch -q upstream
g merge -q upstream/main > /dev/null 2>&1
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 2 ] && grep -q '解けていない' <<< "$out" && ok unmerged "衝突が解けていなければ点検せずに止める" || bad unmerged "解けていない衝突を見逃した（rc=${rc}）"
g merge --abort

g checkout -q "$FORK"
out="$(MYQM_DIR="$W" MYQM_SYNC_BASE=c1 MYQM_SYNC_BRANCH=s2 bash "$TOOL" 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q 'sync.sh --check' <<< "$out" && ok conflict "衝突したら止まり、解いた後の点検を案内する" || bad conflict "衝突の後に点検を案内していない（rc=${rc}）"
! grep -qiE 'patch|パッチ|carry' <<< "$out" && [ -n "$(g ls-files -u)" ] && ok conflict-open "衝突したら、merge を途中のまま残し、パッチの手順を案内しない" || bad conflict-open "衝突の後に merge が残っていないか、パッチの手順を案内した"
g merge --abort
g checkout -q -b c2 "$FORK"; mkdir -p "$W/src"; printf 'shared line\nthe line our fork added\n' > "$W/src.txt"; printf 'export const kept = "kept by our fork";\n' > "$W/src/kept.ts"; g add -A; g commit -qm fork-line
g merge -q --no-commit upstream/main > /dev/null 2>&1; printf 'upstream side\n' > "$W/src.txt"; : > "$W/cli/test/upstream-owned.test.ts"; g add -A
out="$(MYQM_DIR="$W" MYQM_SYNC_BASE=c2 bash "$TOOL" --check 2>&1)"
rows="$(sed -n 's/^.*落とした行は戻す: //p' <<< "$out")"
[ -s "$rows" ] && [ "$(grep -v '^test' "$rows" | cut -f1,2,4)" = "$(printf 'lost\tsrc.txt\tthe line our fork added')" ] && ok fork-line "解いた形から消えた、fork が足していた行だけを、file と行の表で出す" || bad fork-line "消えた fork の行の表が違う"
[ -s "$rows" ] && [ "$(grep '^test' "$rows" | cut -f2,4)" = "$(printf 'cli/test/upstream-owned.test.ts\tholds')" ] && ok lost-test "両方の版にあったのに消えた試験を、file と名前の表で出す" || bad lost-test "両方の版にあったのに消えた試験の表が違う"
g merge --abort 2>/dev/null

mkdir -p "$U/src/api/routes"
printf 'export const knob = env.NEW_KNOB;\n' > "$U/src/config.ts"
printf 'export const thingRoutes: ReadonlyArray<Route<ApiCtx>> = [\n  { method: "GET", path: "/v1/things", auth: "either", handle: listThings },\n];\n' > "$U/src/api/routes/things.ts"
gu add -A; gu commit -qm up-surface; gu push -q origin main
g checkout -q -b c4 "$FORK"; g fetch -q upstream; g merge -q --no-edit upstream/main > /dev/null 2>&1
ACK="$W/deploy/layers/amate/unwatched-surface-incoming.txt"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q '✗ 門なし: NEW_KNOB' <<< "$out" && ok unwatched "上流が足した面のうち、どの門も歩かない種類（環境変数）の項目があれば赤" || bad unwatched "門の無い新しい環境変数を通した（rc=${rc}）"
grep -q 'route-auth.test.ts.*が見る 1 件' <<< "$out" && grep -q 'GET /v1/things' <<< "$out" && ! grep -q '門なし: GET /v1/things' <<< "$out" && ok watched "門が全部を歩く種類（API の口）は、門の名前と並べて出すが赤にしない" || bad watched "門のある新しい口を、門と並べて出していない、または赤にした"
printf '# base %s\nenv\tNEW_KNOB\t試しの環境変数。既定で何もしない\nsource\tsrc/config.ts\t環境変数を読むだけの file\n' "$(g rev-parse upstream/main)" > "$ACK"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q '✗ 門なし: src/api/routes/things.ts' <<< "$out" && ! grep -q '✗ 門なし: src/config.ts' <<< "$out" && ok source "上流が足した src の file は、承知の一覧に無ければ赤" || bad source "承知していない src の新しい file を通した（rc=${rc}）"
printf 'source\tsrc/api/routes/things.ts\t口を 1 つ持つだけの file\n' >> "$ACK"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 0 ] && grep -q '✓ 承知: NEW_KNOB' <<< "$out" && ok acknowledged "今回の上流の base を押した承知の一覧に理由つきで載せれば緑" || bad acknowledged "承知した項目がまだ赤い（rc=${rc}）"
printf '# base %s\nenv\tNEW_KNOB\t前の取り込みで書いた理由\n' "$BASE" > "$ACK"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q '期限が切れた' <<< "$out" && ok expired "承知の一覧は次の取り込みで期限が切れる（base が今回の上流でなければ効かない）" || bad expired "前の取り込みの承知が今回も効いた（rc=${rc}）"
printf '# base %s\nenv\tNEW_KNOB\t理由\nenv\tGONE_KNOB\t上流が足していない名前\n' "$(g rev-parse upstream/main)" > "$ACK"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q '新しい面のどれも指していない: env GONE_KNOB' <<< "$out" && ok stale "今回の新しい面を指さない承知の行は赤（理由だけが残らない）" || bad stale "何も指さない承知の行を通した（rc=${rc}）"
rm -f "$ACK"

mkdir -p "$U/plugins/web-ui/src" "$U/plugins/web-ui/test"
printf 'export const shape = "upstream shape";\n' > "$U/plugins/web-ui/src/inbox.ts"
printf 'export const same = 1;\n' > "$U/plugins/web-ui/src/untouched.ts"
mkdir -p "$U/plugins/web-ui/server"; printf 'export const port = "upstream port";\n' > "$U/plugins/web-ui/server/index.ts"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { readFileSync } from "node:fs";\ntest("keeps the upstream shape of the server", () => { assert.match(readFileSync(new URL("../server/index.ts", import.meta.url), "utf8"), /upstream port/); });\n' > "$U/plugins/web-ui/test/server-shape.test.ts"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { readFileSync } from "node:fs";\ntest("keeps the upstream shape of inbox", () => { assert.match(readFileSync(new URL("../src/inbox.ts", import.meta.url), "utf8"), /upstream shape/); });\n' > "$U/plugins/web-ui/test/inbox-shape.test.ts"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { readFileSync } from "node:fs";\ntest("upstream test red on this tree", () => { readFileSync(new URL("../src/untouched.ts", import.meta.url)); assert.fail("an upstream test fails on this tree though the fork re-applied nothing it reads"); });\n' > "$U/plugins/web-ui/test/untouched-shape.test.ts"
gu add -A; gu commit -qm up-web-ui; gu push -q origin main
g checkout -q -b c3 "$FORK"; g fetch -q upstream; g merge -q --no-edit upstream/main > /dev/null 2>&1
printf 'export const shape = "fork shape";\n' > "$W/plugins/web-ui/src/inbox.ts"; printf 'export const port = "fork port";\n' > "$W/plugins/web-ui/server/index.ts"; g commit -qam reapply
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q 'keeps the upstream shape of inbox' <<< "$out" && ok reapplied "上流が変えた plugin の試験が、fork の形で持つ file を読むなら、点検が自分で拾って走らせる" || bad reapplied "fork の形の src を読む上流の試験が走っていない（rc=${rc}）"
grep -q 'keeps the upstream shape of the server' <<< "$out" && ok outside "src の外（server/ など）を読む試験も拾う" || bad outside "src の外の file を読む試験を拾っていない"
grep -q 'upstream test red on this tree' <<< "$out" && grep -q 'plugins/web-ui: 上流がこの取り込みで足したか変えた試験、fork が足したか変えた試験、約束の台帳が名指す試験 3 本' <<< "$out" && ok every "上流が足したか変えた試験は、fork が何も載せ直していない file を読むものも全部走らせ、上流そのものの赤も拾う（数を出す）" || bad every "上流が足したか変えた試験の一部しか走らせていない、または数を出していない"
g checkout -q -b c5 "$FORK"
mkdir -p "$W/plugins/portal/src" "$W/plugins/portal/test"
printf 'export const logout = "fork logout";\n' > "$W/plugins/portal/src/index.ts"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { readFileSync } from "node:fs";\ntest("keeps the fork logout", () => { assert.match(readFileSync(new URL("../src/index.ts", import.meta.url), "utf8"), /fork logout/); });\n' > "$W/plugins/portal/test/logout-source.test.ts"
printf '{"type":"module","scripts":{"typecheck":"true","test":"node --test"}}\n' > "$W/plugins/portal/package.json"
g add -A; g commit -qm fork-portal
mkdir -p "$U/plugins/portal/src"; printf 'export const logout = "upstream logout";\n' > "$U/plugins/portal/src/index.ts"
gu add -A; gu commit -qm up-portal; gu push -q origin main
g fetch -q upstream; g merge -q --no-edit -X theirs upstream/main > /dev/null 2>&1
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q 'keeps the fork logout' <<< "$out" && grep -q 'plugins/portal: 上流がこの取り込みで触ったので' <<< "$out" && ok plugin-full "上流が portal・admin・auth に触れたら、その plugin の試験を全部走らせ、fork だけが持つ試験の赤も拾う" || bad plugin-full "上流が触れた plugin の、fork だけが持つ試験を走らせていない（rc=${rc}）"

g checkout -q -b c6 "$FORK"
mkdir -p "$U/test"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("db env reaches no test", () => { assert.deepEqual(Object.keys(process.env).filter((k) => /(^|_)DATABASE|DB_URL|^PG/.test(k)), [], "db env leaked into a test"); });\ntest("an unlisted variable reaches no test", () => { assert.equal(process.env.LEAK_CANARY, undefined, "a variable sync.sh does not list reached a test"); });\ntest("a docker host that is set reaches the test, one that is not set stays unset", () => { assert.equal(process.env.DOCKER_HOST, "unix:///docker-canary.sock", "a set DOCKER_HOST did not reach the test"); assert.equal("VOLTA_HOME" in process.env, false, "an unset VOLTA_HOME reached the test as an empty value"); });\n' > "$U/test/db-env.test.ts"
gu add -A; gu commit -qm up-db-test; gu push -q origin main
g fetch -q upstream; g merge -q --no-edit -X theirs upstream/main > /dev/null 2>&1
out="$(env -u VOLTA_HOME DOCKER_HOST=unix:///docker-canary.sock LEAK_CANARY=must-not-reach DATABASE_URL=postgres://must-not-reach/prod DATABASE_POOL_URL=postgres://must-not-reach/pool PGHOST=must-not-reach MEMORABLE_E2E_DB_URL=postgres://must-not-reach/e2e MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
grep -qE 'core: 上流がこの取り込みで足したか変えた試験、fork が足したか変えた試験、約束の台帳が名指す試験 [1-9]' <<< "$out" && ! grep -q 'db env reaches no test' <<< "$out" && ok db-env "点検が回す試験には、DB の宛先の環境変数（名前に DATABASE か DB_URL を含むもの・PG で始まるもの）を渡さない" || bad db-env "DB の宛先が点検の回す試験に見えた、または core の試験を回していない（rc=${rc}）"
grep -qE 'core: 上流がこの取り込みで足したか変えた試験、fork が足したか変えた試験、約束の台帳が名指す試験 [1-9]' <<< "$out" && ! grep -q 'an unlisted variable reaches no test' <<< "$out" && ok env-allow "点検が回す試験には、sync.sh が名指す変数（PATH・HOME・TMPDIR・LANG・USER と試験の設定）だけを渡す" || bad env-allow "名指していない変数が点検の回す試験に見えた（rc=${rc}）"
grep -qE 'core: 上流がこの取り込みで足したか変えた試験、fork が足したか変えた試験、約束の台帳が名指す試験 [1-9]' <<< "$out" && ! grep -q 'a docker host that is set reaches the test' <<< "$out" && ok env-pass "Docker・Volta・SSH の変数は、立っていれば試験に渡し、立っていなければ渡さない" || bad env-pass "立っている Docker の変数が届かないか、立っていない変数が空で届いた（rc=${rc}）"

g checkout -q -b c7 "$FORK"
mkdir -p "$W/.vicara/ledger" "$W/plugins/web-ui/test"
printf '{"TST-1":{"file":"plugins/web-ui/test/promised.test.ts","promises":["PRM-1"]},"TST-2":{"file":"deploy/layers/amate/test/route-auth.test.ts","promises":["PRM-2"]}}\n' > "$W/.vicara/ledger/tests.json"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("fork promise on web-ui", () => { assert.fail("the promise the fork keeps on web-ui"); });\n' > "$W/plugins/web-ui/test/promised.test.ts"
g add -A; g commit -qm fork-promise
printf 'quiet\n' > "$U/quiet.txt"; gu add -A; gu commit -qm up-quiet; gu push -q origin main
g fetch -q upstream; g merge -q --no-edit -X theirs upstream/main > /dev/null 2>&1
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q 'fork promise on web-ui' <<< "$out" && grep -qE 'plugins/web-ui  node --test .*test/promised\.test\.ts' <<< "$out" && ok promised "上流が変えていなくても、約束の台帳が名指す web-ui の試験を点検が回す（web-ui は全部を回さないので、名指さないと漏れる）" || bad promised "約束の台帳が名指す web-ui の試験を回していない（rc=${rc}）: $(grep -E 'plugins/web-ui|fork promise' <<< "$out")"
printf 'import { test } from "node:test";\ntest("fork promise on web-ui", () => {});\n' > "$W/plugins/web-ui/test/promised.test.ts"
printf '{"TST-1":{"file":"plugins/web-ui/test/promised.test.ts","promises":["PRM-1"]},"TST-3":{"file":"test/moved-away.test.ts","promises":["PRM-3"]}}\n' > "$W/.vicara/ledger/tests.json"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q '約束の台帳が名指す試験 file が木に無い: TST-3 test/moved-away.test.ts' <<< "$out" && grep -q '✗ 約束の台帳が名指す試験を引けない: .*--promise-tests \.$' <<< "$out" && ok promise-gone "約束の台帳が名指す試験 file が木に無ければ（上流が消したか移した）、名指して赤" || bad promise-gone "台帳の file が木に無いのに名指さない（rc=${rc}）"
g checkout -q -- .vicara/ledger/tests.json plugins/web-ui/test/promised.test.ts
printf 'export const broken = ;\n' > "$W/deploy/layers/amate/new-surface.ts"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q '約束の台帳が名指す試験を引けない: .*--promise-tests \.$' <<< "$out" && grep -q '約束の台帳が名指す試験を引けない: .*--promise-tests plugins/web-ui$' <<< "$out" && ok promise-loud "約束の台帳の試験を引く道具が落ちたら、0 本と読まずに、core と plugin のどちらの道でも赤で名指す" || bad promise-loud "台帳を引けないのに黙った（rc=${rc}）"
g checkout -q -- deploy/layers/amate/new-surface.ts

mkdir -p "$W/cli/test"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("fork only cli", () => { assert.fail("a cli test only the fork has"); });\n' > "$W/cli/test/fork-only.test.ts"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("fork only core", () => { assert.fail("a core test only the fork has"); });\n' > "$W/test/fork-only.test.ts"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("fork case in an upstream cli test", () => { assert.fail("a case the fork added to an upstream cli test file"); });\n' > "$W/cli/test/upstream-owned.test.ts"
g add -A; g commit -qm fork-only-tests
out="$(MYQM_DIR="$W" bash "$TOOL" --plan 2>&1)"; rc=$?
[ "$rc" = 0 ] && grep -qE 'plan  cli  node --test .*test/fork-only\.test\.ts' <<< "$out" && grep -qE 'plan  cli  node --test .*test/upstream-owned\.test\.ts' <<< "$out" && grep -qE 'plan  \.  node scripts/run-pg-tests\.mjs .*test/fork-only\.test\.ts' <<< "$out" && ok fork-only "上流が変えていなくても、fork が足した試験と、上流の試験 file に fork が足した試験を、cli と core で点検に並べる（(21) の docker-secrets の漏れ）" || bad fork-only "fork が足したか変えた試験を並べていない（rc=${rc}）: $(grep -E 'plan  (cli|\.)  node' <<< "$out")"
! grep -q 'a cli test only the fork has' <<< "$out" && ! grep -qE '✓ [0-9]+秒' <<< "$out" && ok plan "--plan は並べるだけで、1 本も走らせない" || bad plan "--plan が試験を走らせた"
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q 'fork only cli' <<< "$out" && grep -q 'fork only core' <<< "$out" && grep -q 'fork case in an upstream cli test' <<< "$out" && ok fork-red "fork が足したか変えた試験の赤を点検が拾う" || bad fork-red "fork が足したか変えた試験の赤を拾っていない（rc=${rc}）"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("bracketed cli", () => { assert.fail("a cli test whose name holds glob characters"); });\n' > "$W/cli/test/odd[x].test.ts"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("spaced cli", () => { assert.fail("a cli test whose name holds a space"); });\n' > "$W/cli/test/with space.test.ts"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("extglob cli", () => { assert.fail("a cli test whose name holds an extended glob"); });\n' > "$W/cli/test/x+(y).test.ts"
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("japanese cli", () => { assert.fail("a cli test whose name is not ASCII"); });\n' > "$W/cli/test/日本語.test.ts"
g add -A; g commit -qm odd-names
out="$(MYQM_DIR="$W" bash "$TOOL" --check 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q 'fork only cli' <<< "$out" && grep -q 'spaced cli' <<< "$out" && grep -qF '✗ 名前に glob の字を含む試験は node --test が glob として読み、黙って走らない: test/odd[x].test.ts' <<< "$out" && grep -qF '✗ 名前に glob の字を含む試験は node --test が glob として読み、黙って走らない: test/x+(y).test.ts' <<< "$out" && grep -q 'japanese cli' <<< "$out" && ok odd-names "名前に glob の字（拡張 glob の +( を含む）を含む試験 file が在っても同じ行の試験は走り、その file は名指して赤。空白と日本語を含む名前も走る" || bad odd-names "名前の字で試験の行が走らない、または glob の字の file を黙って落とした（rc=${rc}）"
g rm -q "cli/test/odd[x].test.ts" "cli/test/with space.test.ts" "cli/test/x+(y).test.ts" "cli/test/日本語.test.ts"; g commit -qm drop-odd-names
out="$(MYQM_LIGHT_WEBUI=1 MYQM_DIR="$W" bash "$TOOL" --plan 2>&1)"; rc=$?
lightn="$(grep -c . "$HERE/../web-ui-light-tests.txt")"
[ "$rc" = 0 ] && [ "$(grep -cE 'plan  plugins/web-ui  node --test --test-concurrency=1 test/[a-z0-9-]+\.test\.ts$' <<< "$out")" = "$lightn" ] && ! grep -qE 'plan  plugins/web-ui  .*(i18n|rendered-ja|promised)\.test\.ts' <<< "$out" && grep -q 'plan  plugins/web-ui  npm run -s typecheck' <<< "$out" && grep -qE 'MYQM_LIGHT_WEBUI=1）で、上流が変えた試験・fork が足したか変えた試験・台帳の試験 [1-9][0-9]* 本は CI に任せる' <<< "$out" && ok light "本番機の摘みでは、web-ui の重い試験を外し、軽い門 ${lightn} 本を 1 file ずつ並べ、外した数を言う" || bad light "摘みの web-ui の並べ方が違う（rc=${rc}）: $(grep 'plugins/web-ui' <<< "$out")"

missing=""
while IFS='|' read -r at cmd; do
  set -f
  for word in $cmd; do
    case "$word" in
      *'*'*) matched="$(cd "$ROOT/$at" && compgen -G "$word" | wc -l | tr -d ' ')"
             [ "$matched" -gt 0 ] || missing="$missing $at/$word" ;;
      *.ts|*.sh) [ -f "$ROOT/$at/$word" ] || missing="$missing $at/$word" ;;
    esac
  done
  set +f
done < <(sed -n '/^CHECKS=(/,/^)/p' "$TOOL" | sed -n 's/^  "\(.*\)"$/\1/p')
lost=""
while IFS= read -r t; do [ -f "$ROOT/plugins/web-ui/test/$t.test.ts" ] || lost="$lost $t"; grep -q esbuild "$ROOT/plugins/web-ui/test/$t.test.ts" 2>/dev/null && lost="$lost $t(esbuild)"; done < "$HERE/../web-ui-light-tests.txt"
[ -z "$lost" ] && ok light-real "軽い門の一覧の試験はこの木に実在し、esbuild を名指さない" || bad light-real "軽い門の一覧が木と合わない:${lost}"
n_checked="$(sed -n '/^CHECKS=(/,/^)/p' "$TOOL" | grep -c '|' || true)"
if [ -z "$missing" ] && [ "$n_checked" -ge 5 ]; then ok real "点検に並べた試験は、この木に実在する（${n_checked} 行）"
else bad real "点検が名指す試験がこの木に無い:${missing}（読めた行 ${n_checked}）"; fi

echo
if [ "$fail" -eq 0 ]; then
  echo "  判定: ${passed} 本すべて期待どおり"
  exit 0
fi
echo "  判定: **sync.sh の点検が噛んでいない。** 上の ✗ を直すまで取り込みに使わないこと"
exit 1
