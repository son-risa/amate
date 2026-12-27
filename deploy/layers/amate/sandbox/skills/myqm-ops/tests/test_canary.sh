#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SKILL="$HERE/.."
[ -x "$SKILL/scripts/canary.sh" ] || { echo "  ✗ canary.sh が無い"; exit 2; }

REAL_STATE="${XDG_STATE_HOME:-$HOME/.local/state}/myqm-canary"
real_state_of() { { [ -d "$REAL_STATE" ] && ls -A "$REAL_STATE" | sort; } 2>/dev/null || echo "**無い**"; }
real_state_before="$(real_state_of)"

if [ -z "${XDG_STATE_HOME:-}" ]; then
  echo "  ✗ **XDG_STATE_HOME が無い。** この試験は本物の置き場の隣で走ります: $REAL_STATE"
  echo "      → 付け忘れると canary.sh の既定がそこに落ちます。入口で止めます。"
  echo "      → XDG_STATE_HOME=\"\$(mktemp -d)\" RATCHET_STATE_DIR=\"\$(mktemp -d)\" を付けて走らせてください"
  exit 2
fi

T="$(mktemp -d)"
mkdir -p "$T/repo" "$T/bin" "$T/state" "$T/skill" "$T/good" "$T/bad"
cp "$SKILL/scripts/canary.sh" "$SKILL/scripts/parallel-swap.sh" "$SKILL/scripts/worktree.sh" "$T/skill/"
chmod +x "$T/skill/canary.sh"
cat > "$T/bin/launchctl" <<LAUNCHCTL
#!/bin/bash
touch "$T/restarted"
sha="\$(git -C "$T/repo" rev-parse HEAD)"
[ -f "$T/versions/\$sha/index.html" ] && cp "$T/versions/\$sha/index.html" "$T/live/index.html"
exit 0
LAUNCHCTL
chmod +x "$T/bin/launchctl"

cat > "$T/good/index.html" <<'HTML'
<html><body><script>
  const A = 1;
  function f() { return A; }
  f();
</script></body></html>
HTML
sed 's/function f() { return A; }/function f() { return A;/' "$T/good/index.html" > "$T/bad/index.html"

g() { git -C "$T/repo" -c user.email=t@t -c user.name=t "$@"; }
g init -q -b production .
mkdir -p "$T/repo/db/fork" && echo "SELECT 1;" > "$T/repo/db/fork/0001-Base.sql"
echo a > "$T/repo/a"; g add -A; g commit -qm one
OLD="$(g rev-parse HEAD)"
echo b > "$T/repo/b"; g add -A; g commit -qm two
NEW="$(g rev-parse HEAD)"

mkdir -p "$T/live" "$T/versions/$OLD" "$T/versions/$NEW"
cp "$T/good/index.html" "$T/live/index.html"
cp "$T/good/index.html" "$T/versions/$OLD/index.html"

mkdir -p "$T/live/assets"
cat > "$T/live/assets/main.mjs" <<'MJS'
const A = 1;
export function f() { return A; }
MJS
sed 's/return A; }/return A;/' "$T/live/assets/main.mjs" > "$T/live/assets/broken.mjs"

ext_html() { printf '<html><body><script type="module" crossorigin src="%s"></script></body></html>\n' "$1"; }

( cd "$T/live" && exec python3 -u -m http.server 0 --bind 127.0.0.1 > "$T/server.log" 2>&1 ) &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null; rm -rf "$T"' EXIT
mkdir -p "$T/os/Darwin" "$T/os/Linux"
for o in Darwin Linux; do printf '#!/bin/sh\necho %s\n' "$o" > "$T/os/$o/uname"; chmod +x "$T/os/$o/uname"; done
PATH="$T/os/Darwin:$PATH"
PORT=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  PORT="$(sed -n 's/.*port \([0-9][0-9]*\).*/\1/p' "$T/server.log" 2>/dev/null | sed -n 1p)"
  [ -n "$PORT" ] && break
  sleep 1
done
if [ -z "$PORT" ] || ! kill -0 "$SERVER" 2>/dev/null; then
  echo "  ✗ **この試験の面が立たなかった。** 別の走行の画面を読まないよう、ここで止めます"
  sed 's/^/      /' "$T/server.log" 2>/dev/null
  exit 2
fi
up=no
for _ in 1 2 3 4 5 6 7 8 9 10; do
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:$PORT/")" = 200 ] && { up=yes; break; }
  sleep 1
done
[ "$up" = yes ] || { echo "  ✗ **口 $PORT が 200 を返さない。** ここで止めます"; exit 2; }

fail=0
canary() {
  rm -f "$T/restarted"
  rm -rf "$T/canary-state"
  g switch --detach --quiet "$OLD"
  cp "$T/good/index.html" "$T/live/index.html"
  PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" MYQM_STATE_DIR="$T/canary-state" \
    MYQM_DIR="$T/repo" MYQM_LABEL=fake MYQM_PROMISES="$1" \
    MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
    bash "$T/skill/canary.sh" "${2:-$NEW}" > "$T/out" 2>&1
}

judge() {
  local gate_rc="$1" promises="$2" want_rc="$3" want_restart="$4" want_head="$5" why="$6"
  local rc restarted head_name
  printf '#!/bin/bash\nexit %s\n' "$gate_rc" > "$T/skill/gate.sh"
  chmod +x "$T/skill/gate.sh"
  canary "$promises"
  rc=$?
  restarted=no; [ -f "$T/restarted" ] && restarted=yes
  head_name=old; [ "$(g rev-parse HEAD)" = "$NEW" ] && head_name=new
  if [ "$rc" = "$want_rc" ] && [ "$restarted" = "$want_restart" ] && [ "$head_name" = "$want_head" ]; then
    printf '  ✓ 門=%-2s rc=%-2s 再起動=%-3s HEAD=%-3s  %s\n' \
      "$gate_rc" "$rc" "$restarted" "$head_name" "$why"
  else
    printf '  ✗ 門=%-2s rc=%s(期待 %s) 再起動=%s(期待 %s) HEAD=%s(期待 %s)  %s\n' \
      "$gate_rc" "$rc" "$want_rc" "$restarted" "$want_restart" "$head_name" "$want_head" "$why"
    sed 's/^/      /' "$T/out"
    fail=1
  fi
}

says() {
  local needle="$1" why="$2"
  if grep -qF -- "$needle" "$T/out"; then printf '  ✓ %s\n' "$why"
  else printf '  ✗ %s（「%s」が出ていない）\n' "$why" "$needle"; fail=1; fi
}

echo "canary.sh の振る舞いの対照"
echo
PROM="$PORT / html-script"

cp "$T/good/index.html" "$T/versions/$NEW/index.html"
judge 1 "$PROM" 1 no  old "**門が赤なら動いている木を 1 度も動かさない**"
judge 0 "$PROM" 0 yes new "門が緑で約束も満ちれば、入れ替えて再起動する"
judge 0 "$PORT / header-has server=SimpleHTTP" 0 yes new "見出しに約束の値があれば入れ替える"
judge 0 "$PORT / header-has x-qm-language=ja" 1 no old "**見出しに約束の値が無ければ入れ替えない**"
judge 0 "$PORT / header-has Server" 1 no old "**約束が「名前=値」でなければ入れ替えない**（見出しは在っても）"
judge 0 "$PORT /assets redirect-to /assets/" 0 yes new "送り先が約束の先頭で始まれば入れ替える"
judge 0 "$PORT /assets redirect-to https://oidc.example/" 1 no old "**別の所へ送っていれば入れ替えない**（サインインが IdP を通らない）"
judge 0 "$PORT / redirect-to /" 1 no old "**送らずに 200 で答えるなら入れ替えない**（入口が素通りになっている）"
mkdir -p "$T/repo/db/fork" && echo "SELECT 1;" > "$T/repo/db/fork/9998-stray.sql"
judge 0 "$PROM" 2 no old "**git が追っていない移行が木に在れば入れ替えない**（照合の門が見ない SQL を起動だけが当てる）"
says "db/fork/9998-stray.sql" "止めた理由に、追っていない移行の名を出す"
GIT_LITERAL_PATHSPECS=1 judge 0 "$PROM" 2 no old "**呼ぶ側の env が git の pathspec の読み方を変えても、追っていない移行を見逃さない**"
rm -f "$T/repo/db/fork/9998-stray.sql"
g update-index --skip-worktree db/fork/0001-Base.sql
echo "SELECT 2;" > "$T/repo/db/fork/0001-Base.sql"
judge 0 "$PROM" 2 no old "**skip-worktree で git から隠した移行の書き換えでも入れ替えない**（diff は黙る）"
g update-index --no-skip-worktree db/fork/0001-Base.sql
g update-index --assume-unchanged db/fork/0001-Base.sql
judge 0 "$PROM" 2 no old "**assume-unchanged で git から隠した移行の書き換えでも入れ替えない**"
g update-index --no-assume-unchanged db/fork/0001-Base.sql
g checkout -q -- db/fork/0001-Base.sql
mv "$T/repo/db/fork/0001-Base.sql" "$T/repo/db/fork/0001-x.sql" && mv "$T/repo/db/fork/0001-x.sql" "$T/repo/db/fork/0001-base.sql"
judge 0 "$PROM" 2 no old "**追っている移行を大文字小文字だけ変えた名でも入れ替えない**（起動は別の id として当てる）"
mv "$T/repo/db/fork/0001-base.sql" "$T/repo/db/fork/0001-x.sql" && mv "$T/repo/db/fork/0001-x.sql" "$T/repo/db/fork/0001-Base.sql"
late_stray() {
  local body="$1" needle="$2" why="$3" rc
  printf '#!/bin/bash\n%s\nexit 0\n' "$body" > "$T/skill/gate.sh"
  chmod +x "$T/skill/gate.sh"
  canary "$PROM"; rc=$?
  if [ "$rc" = 2 ] && ! [ -f "$T/restarted" ] && [ "$(g rev-parse HEAD)" = "$OLD" ] && grep -qF -- "$needle" "$T/out" &&
    grep -qF "動いている版は再起動していない" "$T/out" && grep -qF "木は $OLD に戻した" "$T/out" &&
    ! grep -qF "巻き戻した先も生きていない" "$T/out"; then
    echo "  ✓ $why"
  else
    printf '  ✗ %s (rc=%s 再起動=%s HEAD=%s)\n' "$why" "$rc" \
      "$([ -f "$T/restarted" ] && echo yes || echo no)" "$([ "$(g rev-parse HEAD)" = "$OLD" ] && echo old || echo new)"
    sed 's/^/      /' "$T/out"
    fail=1
  fi
}
late_stray "echo 'SELECT 1;' > '$T/repo/db/fork/9997-late.sql'" "9997-late.sql" \
  "**入れ替えの冒頭の検査の後、再起動の前に置かれた移行でも再起動しない**"
rm -f "$T/repo/db/fork/9997-late.sql"
late_stray "echo 'DROP TABLE users;' >> '$T/repo/db/fork/0001-Base.sql'" "db/fork/0001-Base.sql" \
  "**冒頭の検査の後に、追っている移行の中身を書き換えられても再起動しない**"
g checkout -q -- db/fork/0001-Base.sql
late_stray "mv '$T/repo/db/fork' '$T/fork-real' && ln -s '$T/fork-real' '$T/repo/db/fork'" "db/fork" \
  "**冒頭の検査の後に、移行の dir を symlink に替えられても再起動しない**"
rm -f "$T/repo/db/fork"; mv "$T/fork-real" "$T/repo/db/fork"
printf 'db/** filter=hide\n' > "$T/repo/.git/info/attributes"
g config filter.hide.clean "sed '/HIDDEN/d'"
echo "HIDDEN DROP TABLE users;" >> "$T/repo/db/fork/0001-Base.sql"
judge 0 "$PROM" 2 no old "**clean filter で git の差分から隠した移行の書き換えでも入れ替えない**"
says "db/fork/0001-Base.sql" "止めた理由に、filter で隠した移行の名を出す"
rm -f "$T/repo/.git/info/attributes"; g config --unset filter.hide.clean
g checkout -q -- db/fork/0001-Base.sql
printf 'db/** text eol=lf\n' > "$T/repo/.gitattributes"
printf 'SELECT 1;\r\n' > "$T/repo/db/fork/0001-Base.sql"
judge 0 "$PROM" 2 no old "**追っていない .gitattributes の改行の変換で隠した移行の書き換えでも入れ替えない**"
says "db/fork/0001-Base.sql" "止めた理由に、改行の変換で隠した移行の名を出す"
rm -f "$T/repo/.gitattributes"
g config core.autocrlf true
judge 0 "$PROM" 2 no old "**core.autocrlf で隠した移行の書き換えでも入れ替えない**"
g config --unset core.autocrlf
printf 'db/** text eol=lf\n' > "$T/repo/.git/info/attributes"
judge 0 "$PROM" 2 no old "**.git/info/attributes を置いた木は入れ替えない**（--attr-source でも消せない属性の置き場）"
says "info/attributes" "止めた理由に、属性の file の場所を出す"
rm -f "$T/repo/.git/info/attributes"
g checkout -q -- db/fork/0001-Base.sql
printf 'SELECT 1;\n' > "$T/repo/db/fork/9990-tab	x.sql"
judge 0 "$PROM" 2 no old "**名にタブを含む、追っていない移行でも入れ替えない**（起動は名を URL として読み、当てる）"
says "db/fork/9990-tab?x.sql" "止めた理由に、制御文字を ? に替えた名を出す"
rm -f "$T/repo/db/fork/9990-tab	x.sql"
printf 'SELECT 1;\n' > "$T/repo/db/fork/9991-nl
x.sql"
judge 0 "$PROM" 2 no old "**名に改行を含む、追っていない移行でも入れ替えない**"
rm -f "$T/repo/db/fork/9991-nl
x.sql"
SAVED_OLD="$OLD"; SAVED_NEW="$NEW"
g switch --detach --quiet "$NEW"
for name in "0002-日本" '0003-a"b' '0004-a\b'; do printf 'SELECT 1;\n' > "$T/repo/db/fork/$name.sql"; done
mkdir -p "$T/repo/src/persistence" && echo "export const DB = 1;" > "$T/repo/src/persistence/pg-pool.ts"
echo node_modules > "$T/repo/.gitignore"
mkdir -p "$T/repo/scripts" "$T/repo/plugins/chassis" && echo x > "$T/repo/scripts/db.ts" && echo x > "$T/repo/plugins/chassis/index.ts"
g add -A; g commit -qm three; OLD="$(g rev-parse HEAD)"
echo c > "$T/repo/c"; g add -A; g commit -qm four; NEW="$(g rev-parse HEAD)"
echo 'DROP TABLE users;' > "$T/repo/db/fork/0009-ungated.sql"; g add -A; g commit -qm five; UNGATED="$(g rev-parse HEAD)"
for v in "$OLD" "$NEW" "$UNGATED"; do mkdir -p "$T/versions/$v"; cp "$T/good/index.html" "$T/versions/$v/index.html"; done
judge 0 "$PROM" 0 yes new "名に日本語・\"・\\ を含む移行を commit した木は、中身が commit と同じなら止めない"
C_OLD="$OLD"; C_NEW="$NEW"
touch "$T/repo/src/.DS_Store"
judge 0 "$PROM" 0 yes new "src の下の .DS_Store だけなら止めない"
rm -f "$T/repo/src/.DS_Store"
g switch --detach --quiet "$OLD"; g update-index --skip-worktree a && echo changed > "$T/repo/a"
judge 0 "$PROM" 2 no old "**src と db の外の追っている file を skip-worktree で隠して書き換えても入れ替えない**（起動は plugins や package.json も読む）"
says "    a" "止めた理由に、隠して書き換えた src と db の外の file の名を出す"
g update-index --no-skip-worktree a; g checkout -q -- a
mkdir -p "$T/repo/src/persistence/node_modules/pg" && echo "module.exports = 1;" > "$T/repo/src/persistence/node_modules/pg/index.js"
judge 0 "$PROM" 2 no old "**src の下に追っていない node_modules を置いても入れ替えない**（import の解決が差し替わる）"
says "src/persistence/node_modules/pg/index.js" "止めた理由に、src の下の追っていない file の名を出す"
rm -rf "$T/repo/src/persistence/node_modules"
mkfifo "$T/repo/db/fork/9996-fifo.sql"
judge 0 "$PROM" 2 no old "**移行の dir に regular file でない .sql（FIFO）を置いても入れ替えない**（起動はその中身を移行として読む）"
says "db/fork/9996-fifo.sql" "止めた理由に、regular file でない移行の名を出す"
rm -f "$T/repo/db/fork/9996-fifo.sql"
chmod 111 "$T/repo/src"
judge 0 "$PROM" 2 no old "**src を読めなくして symlink の検査を黙らせても入れ替えない**"
says "Permission denied" "読めなかった理由を、git と find の誤りの文のまま出す"
chmod 755 "$T/repo/src"
mkdir -p "$T/repo/src/persistence/node_modules/pg" && echo "module.exports = 1;" > "$T/repo/src/persistence/node_modules/pg/index.js"
chmod 111 "$T/repo/src/persistence/node_modules"
judge 0 "$PROM" 2 no old "**src の下の node_modules を読めなくして中身を隠しても入れ替えない**（node は名指しで中を読める）"
chmod 755 "$T/repo/src/persistence/node_modules"; rm -rf "$T/repo/src/persistence/node_modules"
mkdir -p "$T/repo/src/persistence/node_modules/pg" && mkfifo "$T/repo/src/persistence/node_modules/pg/index.js"
judge 0 "$PROM" 2 no old "**src の下の node_modules に FIFO を置いても入れ替えない**（node は FIFO に書かれた中身を module として読む）"
says "src/persistence/node_modules/pg/index.js" "止めた理由に、src の下の FIFO の名を出す"
rm -rf "$T/repo/src/persistence/node_modules"
for planted in new-root/evil.ts skills-seed/evil/SKILL.md plugins/web-ui/skills/evil/SKILL.md deploy/layers/x/sandbox/tools/evil/tool.json \
  deploy/layers/x/sandbox/skills/evil/SKILL.md plugins/web-ui/public/evil.html fly/tools/evil scripts/node_modules/pg/index.js plugins/chassis/node_modules/pg/index.js; do
  mkdir -p "$T/repo/$(dirname "$planted")" && echo x > "$T/repo/$planted"
  judge 0 "$PROM" 2 no old "**.gitignore の外か起動が列挙する所か node_modules に追っていない file を置けば入れ替えない**: $planted"
  says "$planted" "止めた理由に、置いた file の名を出す: $planted"
  rm -rf "$T/repo/new-root" "$T/repo/skills-seed" "$T/repo/plugins/web-ui" "$T/repo/deploy" "$T/repo/fly" "$T/repo/scripts/node_modules" "$T/repo/plugins/chassis/node_modules"
done
for hide in gitignore upper-gitignore exclude indented-exclude excludesfile; do
  mkdir -p "$T/repo/new-root" "$T/repo/ #new-root" && echo x > "$T/repo/new-root/evil.ts" && echo x > "$T/repo/ #new-root/evil.ts"
  case "$hide" in
    gitignore) printf '*\n' > "$T/repo/new-root/.gitignore"; printf '*\n' > "$T/repo/ #new-root/.gitignore"; shown=new-root/.gitignore ;;
    upper-gitignore) printf '*\n' > "$T/repo/new-root/.GITIGNORE"; printf '*\n' > "$T/repo/ #new-root/.GITIGNORE"; shown=new-root/ ;;
    exclude) printf 'new-root/\n #new-root/\n' >> "$T/repo/.git/info/exclude"; shown=info/exclude ;;
    indented-exclude) printf ' #new-root/\n' >> "$T/repo/.git/info/exclude"; rm -rf "$T/repo/new-root"; shown=info/exclude ;;
    excludesfile) printf 'new-root/\n #new-root/\n' > "$T/ignore-all"; g config core.excludesFile "$T/ignore-all"; shown=new-root/evil.ts ;;
  esac
  judge 0 "$PROM" 2 no old "**追っていない file を作業木だけの除外（${hide}）で隠しても入れ替えない**"
  says "$shown" "止めた理由に、隠した file か除外の置き場の名を出す: ${hide}"
  rm -rf "$T/repo/new-root" "$T/repo/ #new-root" "$T/ignore-all"; g config --unset core.excludesFile
  sed -i.bak '/new-root\/$/d' "$T/repo/.git/info/exclude" && rm -f "$T/repo/.git/info/exclude.bak"
done
mkdir -p "$T/repo/new-root/.node_modules" && echo x > "$T/repo/new-root/node_modules.json" && echo x > "$T/repo/new-root/.node_modules/x.js"
judge 0 "$PROM" 2 no old "**node_modules に似た名の追っていない file を置いても入れ替えない**"
says "new-root/node_modules.json" "止めた理由に、node_modules に似た名の file を出す"
says "new-root/.node_modules/x.js" "止めた理由に、退避に似た名の dir の file を出す"
rm -rf "$T/repo/new-root"
for nested in skills-seed/x/.git/SKILL.md skills-seed/x/node_modules/.git/SKILL.md skills-seed/x/.node_modules.new/.git/SKILL.md \
  plugins/.git/skills/evil/SKILL.md plugins/.x/skills/evil/.git/SKILL.md; do
  mkdir -p "$T/repo/$(dirname "$nested")" && echo x > "$T/repo/$nested"
  judge 0 "$PROM" 2 no old "**git が読み飛ばす .git という名の dir に file を置いても入れ替えない**: $nested"
  says "${nested%%/.git/*}/.git" "止めた理由に、.git という名の dir を出す: $nested"
  rm -rf "$T/repo/skills-seed/x" "$T/repo/plugins/.git" "$T/repo/plugins/.x"
done
Y="$T/linked"
mkdir -p "$Y/docs/linked" "$Y/skills-seed" && echo x > "$Y/docs/linked/SKILL.md" && ln -s ../docs/linked "$Y/skills-seed/linked"
git -C "$Y" init -q && git -C "$Y" add -A && git -C "$Y" -c user.email=t@t -c user.name=t commit -qm linked
mkdir -p "$Y/docs/linked/.git" && echo x > "$Y/docs/linked/.git/run.sh"
linked="$(. "$T/skill/worktree.sh" && tree_strays "$Y")"
if grep -qxF "skills-seed/linked/.git" <<< "$linked"; then
  echo "  ✓ 起動が辿る追っている symlink の先の .git という名の dir を、止める理由に出す"
else
  printf '  ✗ **起動が辿る追っている symlink の先の .git を見逃す**\n%s\n' "$linked"; fail=1
fi
mkdir -p "$T/repo/deploy/layers/x/sandbox/tools/evil" && mkfifo "$T/repo/deploy/layers/x/sandbox/tools/evil/tool.json"
judge 0 "$PROM" 2 no old "**層の tools に FIFO を置いても入れ替えない**（git status は FIFO を数えない）"
says "deploy/layers/x/sandbox/tools/evil/tool.json" "止めた理由に、層の tools の FIFO の名を出す"
rm -rf "$T/repo/deploy"
L="$T/locked"
mkdir -p "$L/plugins/web-ui/skills/s" "$L/src"
echo '{}' > "$L/package-lock.json"; echo '{}' > "$L/plugins/web-ui/package-lock.json"; echo x > "$L/src/a.ts"
echo x > "$L/plugins/web-ui/skills/s/SKILL.md"; printf 'node_modules\n*.log\ndata/\n.generated/\n' > "$L/.gitignore"
git -C "$L" init -q && git -C "$L" add -A && git -C "$L" -c user.email=t@t -c user.name=t commit -qm locked
mkdir -p "$L/node_modules/pg" "$L/plugins/web-ui/node_modules/react" "$L/plugins/gone/node_modules/x" "$L/data" "$L/.generated"
echo x > "$L/node_modules/pg/index.js"; echo x > "$L/plugins/web-ui/node_modules/react/index.js"; echo x > "$L/plugins/gone/node_modules/x/i.js"
echo x > "$L/app.log"; echo x > "$L/data/blob"; echo x > "$L/.generated/slot"
mkdir -p "$L/.node_modules.new/pg" "$L/.node_modules.old.Ab12Cd/pg" && echo x > "$L/.node_modules.new/pg/i.js" && echo x > "$L/.node_modules.old.Ab12Cd/pg/i.js"
mkdir -p "$L/.husky/_" && printf '*\n' > "$L/.husky/_/.gitignore" && echo x > "$L/.husky/_/pre-commit"
mkdir -p "$L/data/ws/proj/.git" "$L/data/sealed" "$L/plugins/web-ui/node_modules/gitdep/.git" && echo x > "$L/data/ws/proj/.git/HEAD" && chmod 000 "$L/data/sealed"
legit="$(. "$T/skill/worktree.sh" && tree_strays "$L")"; rc=$?
chmod 755 "$L/data/sealed"
if [ "$rc" = 0 ] && [ -z "$legit" ]; then
  echo "  ✓ package-lock.json の在る dir の node_modules、追っている file の無い dir に残った node_modules、入れ替えの退避、npm ci で husky が作る .husky/_、起動が列挙しない根の log・data（読めない dir や入れ子の repo を含む）・.generated、lock の在る node_modules の中の .git では止めない"
else
  printf '  ✗ **npm の入れた node_modules か、起動が読まない根の file で止める**（rc=%s）\n%s\n' "$rc" "$legit"; fail=1
fi
printf 'x\n' > "$T/repo/\"q"
g add -A; g commit -qm quoted; OLD="$(g rev-parse HEAD)"
echo e > "$T/repo/e"; g add e; g commit -qm quoted2; NEW="$(g rev-parse HEAD)"
for v in "$OLD" "$NEW"; do mkdir -p "$T/versions/$v"; cp "$T/good/index.html" "$T/versions/$v/index.html"; done
judge 0 "$PROM" 0 yes new "名が \" で始まる file を commit した木は、中身が commit と同じなら止めない"
printf 'export const X = 1;\n' > "$T/repo/src/persistence/nl
x.ts"
g add -A; g commit -qm nl; OLD="$(g rev-parse HEAD)"
echo d > "$T/repo/d"; g add -A; g commit -qm nl2; NEW="$(g rev-parse HEAD)"
for v in "$OLD" "$NEW"; do mkdir -p "$T/versions/$v"; cp "$T/good/index.html" "$T/versions/$v/index.html"; done
judge 0 "$PROM" 2 no old "**名に制御文字を含む src の file を commit した木は、意図して止める**（db の移行と同じ扱い）"
says "src/persistence/nl?x.ts" "止めた理由に、commit した名の制御文字を ? に替えて出す"
OLD="$C_OLD"; NEW="$C_NEW"; g switch --detach --quiet "$OLD"
late_stray "git -C '$T/repo' update-index --skip-worktree src/persistence/pg-pool.ts && echo 'export const DB = 2;' > '$T/repo/src/persistence/pg-pool.ts'" \
  "src/persistence/pg-pool.ts" "**冒頭の検査の後に、skip-worktree で隠して src を書き換えられても再起動しない**（起動が読む db の場所は src が決める）"
g update-index --no-skip-worktree src/persistence/pg-pool.ts; g checkout -q -- src/persistence/pg-pool.ts
late_stray "mv '$T/repo/src/persistence' '$T/persistence-real' && ln -s '$T/persistence-real' '$T/repo/src/persistence'" \
  "src/persistence" "**冒頭の検査の後に、src の dir を symlink に替えられても再起動しない**"
rm -f "$T/repo/src/persistence"; mv "$T/persistence-real" "$T/repo/src/persistence"
g branch -f tgt "$NEW"
printf '#!/bin/bash\ngit -C %q branch -f tgt %s\nexit 0\n' "$T/repo" "$UNGATED" > "$T/skill/gate.sh"; chmod +x "$T/skill/gate.sh"
canary "$PROM" tgt
if [ "$(g rev-parse HEAD)" = "$NEW" ]; then echo "  ✓ 門を通している間に枝が動いても、入れ替えるのは門が見た commit"
else printf '  ✗ **門を通している間に動いた枝の先（門が見ていない commit）に入れ替えた**（HEAD=%s）\n' "$(g rev-parse --short HEAD)"; sed 's/^/      /' "$T/out"; fail=1; fi
OLD="$SAVED_OLD"; NEW="$SAVED_NEW"
rm -f "$T/restarted"; rm -rf "$T/canary-state"
g switch --detach --quiet "$NEW"
cp "$T/good/index.html" "$T/live/index.html"
printf '#!/bin/bash\nexit 0\n' > "$T/skill/gate.sh"; chmod +x "$T/skill/gate.sh"
PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" MYQM_STATE_DIR="$T/canary-state" \
  MYQM_DIR="$T/repo" MYQM_LABEL=fake MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  MYQM_PROMISES="$(printf '%s / html-script\n%s / header-has x-qm-language=ja' "$PORT" "$PORT")" \
  bash "$T/skill/canary.sh" --rollback-to "$OLD" > "$T/out" 2>&1
rc=$?
if [ "$rc" = 0 ] && [ "$(g rev-parse HEAD)" = "$OLD" ] && grep -q '巻き戻しでは header-has を見ない' "$T/out"; then
  printf '  ✓ 巻き戻しは、戻す先の版が出さない見出しの約束で止まらない（生きているかだけを見る）\n'
else
  printf '  ✗ **巻き戻しが、戻す先の版が出さない見出しの約束で止まった**（rc=%s）\n' "$rc"
  sed 's/^/      /' "$T/out"
  fail=1
fi

judge 2 "$PROM" 1 no  old "**門が rc=2（前提が揃っていない）でも動いている木を動かさない**"
if [ -e "$T/canary-state/failed/$NEW.count" ]; then
  printf '  ✗ **rc=2 を版の欠陥として記録した。人が MYQM_RETRY=1 を打つまで締め出される**\n'
  sed 's/^/      /' "$T/out"; fail=1
else
  printf '  ✓ **rc=2 は前提の事実なので、版の欠陥として記録しない**\n'
fi
judge 1 "$PROM" 1 no  old "門が rc=1 なら動いている木を動かさない"
if [ -e "$T/canary-state/failed/$NEW.count" ]; then
  printf '  ✓ **rc=1 は版の欠陥なので記録する**（上の式が rc=2 でだけ鳴らないこと）\n'
else
  printf '  ✗ **rc=1 を記録していない。上の rc=2 の対照は動かない値を見ている**\n'; fail=1
fi

cp "$T/bad/index.html" "$T/versions/$NEW/index.html"
judge 0 "$PROM" 1 yes old "**新しい版の口は 200 でも、配られた script が壊れていれば戻す**"
says "が通らない。画面の JS は 1 行も走らない" "壊れた面を名指しする"
[ -s "$T/canary-state/failures.log" ] && printf '  ✓ 失敗を記録する\n' || { printf '  ✗ 失敗を記録しない\n'; fail=1; }
cp "$T/good/index.html" "$T/versions/$NEW/index.html"

left="$(g worktree list | grep -c .)"
if [ "$left" = 1 ]; then printf '  ✓ 門の木を残していない\n'
else printf '  ✗ 門の木が残っている (%s 本)\n' "$left"; fail=1; fi

ext_html /assets/main.mjs > "$T/versions/$NEW/index.html"
judge 0 "$PROM" 0 yes new "**外部 module script しか無い面でも、取りに行って判定する**"

ext_html /assets/broken.mjs > "$T/versions/$NEW/index.html"
judge 0 "$PROM" 1 yes old "**外部 module script が壊れていれば戻す**"
says "/assets/broken.mjs が通らない" "壊れた外部 script を名指しする"

ext_html /assets/missing.mjs > "$T/versions/$NEW/index.html"
judge 0 "$PROM" 1 yes old "**外部 script が取れなければ戻す**"
says "/assets/missing.mjs が 404" "取れない外部 script を名指しする"

printf '<html><body><script type="module">\n  const A = 1;\n  A;\n</script></body></html>\n' > "$T/versions/$NEW/index.html"
judge 0 "$PROM" 0 yes new '**インラインの type="module" を JS として数える**'

printf '<html><body><script type="application/json">{ not js }</script><script type="module">\n  const A = 1;\n  A;\n</script></body></html>\n' > "$T/versions/$NEW/index.html"
judge 0 "$PROM" 0 yes new '**type="application/json" は JS として数えない**'

cp "$T/good/index.html" "$T/versions/$NEW/index.html"

judge 0 "$PORT / json-has" 1 no old "**json-has の 4 語目が無ければ、緑に倒れず赤にする**"
says "約束の 4 語目が無い" "何を含むべきか書かれていないと言う"

printf '#!/bin/bash\nexit 0\n' > "$T/skill/gate.sh"; chmod +x "$T/skill/gate.sh"
PATH="$T/bin:$PATH" MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake \
  MYQM_PROMISES="$PORT / status 200" bash "$T/skill/canary.sh" AAA BBB > "$T/out" 2>&1
says "入れ替え先を 2 つ渡している" "入れ替え先を 2 つ渡したら止まる"

env -u RATCHET_STATE_DIR PATH="$T/bin:$PATH" MYQM_STATE_DIR="$T/canary-state" \
  MYQM_DIR="$T/repo" MYQM_LABEL=fake MYQM_PROMISES="$PORT / html-script" \
  MYQM_DEADLINE=6 bash "$T/skill/canary.sh" "$NEW" > "$T/out" 2>&1
says "RATCHET_STATE_DIR が無い" "共有の置き場が無いときは門を走らせずに止まる"

echo
echo "外部 script が空のとき"

mkdir -p "$T/live/assets"
: > "$T/live/assets/empty.mjs"
ext_html /assets/empty.mjs > "$T/versions/$NEW/index.html"
judge 0 "$PROM" 1 yes old "**0 byte の外部 script を「通る」と読まない**"
says "が 0 byte" "空の script を名指しする"

printf '<html><body>script が 1 つも無い</body></html>\n' > "$T/versions/$NEW/index.html"
judge 0 "$PROM" 1 yes old "**script が 1 本も無い面を緑と読まない**"
says "走る script が 1 つも無い" "script が無いことを名指しする"

cp "$T/good/index.html" "$T/versions/$NEW/index.html"

echo
echo "--watch（番が実際に打つ唯一の道）"

g switch --detach --quiet "$NEW"
g checkout --quiet -B production
WATCH_REMOTE="$(mktemp -d)"
git -C "$WATCH_REMOTE" init -q --bare
g remote add origin "$WATCH_REMOTE" 2>/dev/null || g remote set-url origin "$WATCH_REMOTE"
g push -q origin production
WANT="$(g rev-parse HEAD)"
[ "$WANT" != "$OLD" ] || { echo "  ✗ **仕込みが崩れた**: 本線と戻り先が同じ commit"; exit 2; }
mkdir -p "$T/versions/$WANT"; cp "$T/good/index.html" "$T/versions/$WANT/index.html"

watch_run() {
  rm -f "$T/restarted"
  cp "$T/good/index.html" "$T/live/index.html"
  printf '#!/bin/bash\nexit 0\n' > "$T/skill/gate.sh"; chmod +x "$T/skill/gate.sh"
  PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" MYQM_STATE_DIR="$T/watch-state" \
    MYQM_DIR="$T/repo" MYQM_LABEL=fake MYQM_PROMISES="$PORT / html-script" \
    MYQM_DEADLINE=6 MYQM_GATE_TESTS=x MYQM_MAINLINE=production \
    bash "$T/skill/canary.sh" --watch > "$T/out" 2>&1
}

rm -rf "$T/watch-state"
g switch --detach --quiet "$WANT"
watch_run; rc=$?
if [ "$rc" = 0 ] && ! [ -f "$T/restarted" ]; then
  printf '  ✓ 本線と同じなら入れ替えない\n'
else
  printf '  ✗ 本線と同じなのに動いた (rc=%s 再起動=%s)\n' "$rc" "$([ -f "$T/restarted" ] && echo yes || echo no)"
  sed 's/^/      /' "$T/out"; fail=1
fi

g switch --detach --quiet "$OLD"
[ "$(g rev-parse HEAD)" = "$OLD" ] || { printf '  ✗ **仕込みが崩れた**: HEAD=%s 期待=%s\n' "$(g rev-parse --short HEAD)" "$(g rev-parse --short "$OLD")"; fail=1; }
watch_run; rc=$?
head_name=old; [ "$(g rev-parse HEAD)" = "$WANT" ] && head_name=new
if [ "$rc" = 0 ] && [ "$head_name" = new ] && [ -f "$T/restarted" ]; then
  printf '  ✓ 本線が進んでいれば入れ替える\n'
else
  printf '  ✗ 本線が進んだのに入れ替えない (rc=%s HEAD=%s 再起動=%s WANT=%s OLD=%s)\n' \
    "$rc" "$head_name" "$([ -f "$T/restarted" ] && echo yes || echo no)" \
    "$(g rev-parse --short "$WANT")" "$(g rev-parse --short "$OLD")"
  sed 's/^/      /' "$T/out"; fail=1
fi

mkdir -p "$T/watch-state/failed"
printf '1\n' > "$T/watch-state/failed/${WANT}.count"
g switch --detach --quiet "$OLD"
watch_run; rc=$?
head_name=old; [ "$(g rev-parse HEAD)" = "$WANT" ] && head_name=new
if [ "$rc" != 0 ] && [ "$head_name" = old ]; then
  printf '  ✓ 既に落ちた版は、黙って繰り返さない\n'
else
  printf '  ✗ 既に落ちた版をもう一度試した (rc=%s HEAD=%s)\n' "$rc" "$head_name"
  sed 's/^/      /' "$T/out"; fail=1
fi
says "同じ版を黙って繰り返しません" "繰り返さない理由を言う"

g switch --detach --quiet "$OLD"

echo
echo "門の木の依存（**動いている木からは借りない**）"

g checkout --quiet -B production
printf '{"n":1}\n' > "$T/repo/package-lock.json"
mkdir -p "$T/repo/plugins/auth"
printf '{"n":1}\n' > "$T/repo/plugins/auth/package-lock.json"
g add -A; g commit -qm locks
LOCKED="$(g rev-parse HEAD)"
printf '<html><body><script>\n  const B = 2;\n  B;\n</script></body></html>\n' > "$T/repo/index.html"
g add -A; g commit -qm locks-next
LOCKED2="$(g rev-parse HEAD)"
mkdir -p "$T/repo/node_modules" "$T/repo/plugins/auth/node_modules"
for v in "$LOCKED" "$LOCKED2"; do
  mkdir -p "$T/versions/$v"; cp "$T/good/index.html" "$T/versions/$v/index.html"
done

cat > "$T/skill/gate.sh" <<'GATE'
#!/bin/bash
{
  for d in node_modules plugins/auth/node_modules; do
    if [ -L "$d" ]; then printf '%s symlink\n' "$d"
    elif [ -d "$d" ]; then printf '%s real\n' "$d"
    else printf '%s missing\n' "$d"; fi
  done
} > "$TREE_LOG"
exit 0
GATE
chmod +x "$T/skill/gate.sh"

cat > "$T/bin/npm" <<'NPM'
#!/bin/bash
[ "${1:-}" = ci ] || exit 0
printf '%s\t%s\n' "$PWD" "CI=${CI:-unset}" >> "$NPM_LOG"
mkdir -p node_modules && printf 'filled\n' > node_modules/.filled
exit 0
NPM
chmod +x "$T/bin/npm"

rm -f "$T/restarted" "$T/npmlog"; rm -rf "$T/canary-state"
g switch --detach --quiet "$LOCKED"
cp "$T/good/index.html" "$T/live/index.html"
TREE_LOG="$T/treelog" NPM_LOG="$T/npmlog" PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "$LOCKED2" > "$T/out" 2>&1

if [ "$(grep -c ' real$' "$T/treelog" 2>/dev/null)" = 2 ]; then
  printf '  ✓ 門の木の node_modules は **実体**である（動いている木への symlink ではない）\n'
else
  printf '  ✗ **門の木が動いている木の node_modules を借りている。**その木で建てたものは読まれない\n'
  sed 's/^/      /' "$T/treelog" 2>/dev/null
  sed 's/^/      /' "$T/out"
  fail=1
fi

if grep -q "^$T/repo[[:space:]/]" "$T/npmlog" 2>/dev/null; then
  printf '  ✗ **動いている木で npm ci を打った**（npm ci は先に node_modules を消す）\n'
  sed 's/^/      /' "$T/npmlog" 2>/dev/null
  fail=1
else
  printf '  ✓ npm ci を **動いている木では 1 度も打たない**\n'
fi

if grep -q '/plugins/auth[[:space:]]' "$T/npmlog" 2>/dev/null && [ "$(grep -c . "$T/npmlog" 2>/dev/null)" = 2 ]; then
  printf '  ✓ package-lock.json を持つ root を **全数** 門の木で入れる\n'
else
  printf '  ✗ 入れ忘れた root が在る（打ったのは: %s）\n' "$(tr '\n' ' ' < "$T/npmlog" 2>/dev/null)"
  sed 's/^/      /' "$T/out"
  fail=1
fi
if [ "$(grep -c 'CI=true$' "$T/npmlog" 2>/dev/null)" = "$(grep -c . "$T/npmlog" 2>/dev/null)" ] &&
  [ -s "$T/npmlog" ]; then
  printf '  ✓ 門の木の npm ci は **CI として走る**（根の prepare が共有の .git/config に書かない）\n'
else
  printf '  ✗ **prepare が走る形で npm ci を打った。**husky が動いている木の .git/config に書く\n'
  sed 's/^/      /' "$T/npmlog" 2>/dev/null
  fail=1
fi
says "門の木で 2 本入れた" "入れた本数を数えて言う"
rm -f "$T/bin/npm"

echo "lock が変わった版に入れ替える（ここまで対照が 1 本も入っていなかった道）"

ODD="plugins/日本 語"
g checkout --quiet -B production "$LOCKED2"
printf '{"n":2}\n' > "$T/repo/package-lock.json"
mkdir -p "$T/repo/$ODD"
printf '{"n":2}\n' > "$T/repo/$ODD/package-lock.json"
printf '{"name":"odd"}\n' > "$T/repo/$ODD/package.json"
g add -A; g commit -qm lock-changed
LOCKED3="$(g rev-parse HEAD)"
mkdir -p "$T/versions/$LOCKED3"; cp "$T/good/index.html" "$T/versions/$LOCKED3/index.html"
[ "$(g rev-parse "$LOCKED2:package-lock.json")" != "$(g rev-parse "$LOCKED3:package-lock.json")" ] || {
  echo "  ✗ **仕込みが崩れた**: lock の中身が同じままでは、入れ替えの道に入らない"; exit 2; }

cat > "$T/skill/gate.sh" <<'GATE'
#!/bin/bash
exit 0
GATE
chmod +x "$T/skill/gate.sh"

cat > "$T/bin/npm" <<'NPM'
#!/bin/bash
[ "${1:-}" = ci ] || exit 0
printf '%s\n' "$PWD" >> "$NPM_WHERE"
[ "${NPM_CI_FAILS:-0}" = 1 ] && exit 1
[ "${NPM_SLOW:-0}" = 1 ] && sleep 20
mkdir -p node_modules
git rev-parse --short HEAD 2>/dev/null > node_modules/.mark || printf 'unknown\n' > node_modules/.mark
exit 0
NPM
chmod +x "$T/bin/npm"

run_swap() {
  rm -f "$T/restarted" "$T/npmwhere"; rm -rf "$T/canary-state"
  g switch --detach --quiet "$LOCKED2"
  mkdir -p "$T/repo/node_modules"; printf '%s\n' "$(g rev-parse --short "$LOCKED2")" > "$T/repo/node_modules/.mark"
  cp "$T/good/index.html" "$T/live/index.html"
  NPM_WHERE="$T/npmwhere" PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
    MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake \
    MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
    MYQM_GATE="${MYQM_GATE:-1}" MYQM_REGISTRY_PROBE="${MYQM_REGISTRY_PROBE:-0}" \
    bash "$T/skill/canary.sh" "$LOCKED3" > "$T/out" 2>&1
}

run_swap
if [ "$(cat "$T/repo/node_modules/.mark" 2>/dev/null)" = "$(g rev-parse --short "$LOCKED3")" ]; then
  printf '  ✓ lock が変わったら、**新しい版の依存が動いている木に入る**\n'
else
  printf '  ✗ **新しい版の依存が入っていない**（.mark=%s、期待 %s）\n' \
    "$(cat "$T/repo/node_modules/.mark" 2>/dev/null || echo 無し)" "$(g rev-parse --short "$LOCKED3")"
  sed 's/^/      /' "$T/out"; fail=1
fi
says "package-lock.json が変わった" "どの lock が変わったかを名指しする"

if [ "$(cat "$T/repo/$ODD/node_modules/.mark" 2>/dev/null)" = "$(g rev-parse --short "$LOCKED3")" ]; then
  printf '  ✓ **非 ASCII と空白を含む path の lock も取り落とさない**\n'
else
  printf '  ✗ **「%s」の依存が入っていない。**引用された path が走査から黙って消えている\n' "$ODD"
  sed 's/^/      /' "$T/out"; fail=1
fi

if [ ! -s "$T/npmwhere" ]; then
  printf '  ✗ **npm ci が 1 度も呼ばれていない。**この対照は何も見ていない\n'
  fail=1
elif grep -q "^$T/repo\(/\|\$\)" "$T/npmwhere"; then
  printf '  ✗ **動いている木で npm ci を打った**: %s\n' "$(grep -m1 "^$T/repo" "$T/npmwhere")"
  printf '      → これが致命 2。落ちた瞬間に本番機の依存が消える\n'
  fail=1
else
  printf '  ✓ 依存は別の木で建てる。**動いている木では npm ci を 1 度も打たない**\n'
fi

if [ -z "$(ls -d "$T/repo"/.node_modules.old.* "$T/repo"/.node_modules.new 2>/dev/null)" ]; then
  printf '  ✓ 入れ替えの途中の dir を残さない\n'
else
  printf '  ✗ **中途半端な dir が残った**: %s\n' "$(ls -d "$T/repo"/.node_modules.* 2>/dev/null | tr '\n' ' ')"
  fail=1
fi

NPM_CI_FAILS=1 run_swap
if [ "$(cat "$T/repo/node_modules/.mark" 2>/dev/null)" = "$(g rev-parse --short "$LOCKED2")" ]; then
  printf '  ✓ 依存が建たないとき、**動いている木の依存は消えない**\n'
else
  printf '  ✗ **動いている木の依存が壊れた**（.mark=%s）\n' \
    "$(cat "$T/repo/node_modules/.mark" 2>/dev/null || echo 無し)"
  sed 's/^/      /' "$T/out"; fail=1
fi
if [ ! -e "$T/canary-state/failed/$LOCKED3.count" ]; then
  printf '  ✓ **registry に届かない**とき、依存が建たない版は締め出さない\n'
else
  printf '  ✗ **締め出した。**網の一時不調でその版が永久に打てなくなる\n'
  sed 's/^/      /' "$T/out"; fail=1
fi
MYQM_REGISTRY_PROBE=1 NPM_CI_FAILS=1 run_swap
if [ -s "$T/canary-state/failed/$LOCKED3.count" ]; then
  printf '  ✓ **registry に届く**のに依存が建たないなら、この版の lock の欠陥として記録する\n'
else
  printf '  ✗ **記録しない。**壊れた lock の版を見張りの間隔ごとに永久に打ち続ける\n'
  sed 's/^/      /' "$T/out"; fail=1
fi

MYQM_GATE=0 NPM_CI_FAILS=1 run_swap
if [ "$(cat "$T/repo/node_modules/.mark" 2>/dev/null)" = "$(g rev-parse --short "$LOCKED2")" ]; then
  printf '  ✓ 門を飛ばして依存が建たないときも、**動いている木の依存は消えない**\n'
else
  printf '  ✗ **入れ替えの手順の中で、動いている木の依存が壊れた**（.mark=%s）\n' \
    "$(cat "$T/repo/node_modules/.mark" 2>/dev/null || echo 無し)"
  sed 's/^/      /' "$T/out"; fail=1
fi
if [ ! -e "$T/canary-state/failed/$LOCKED3.count" ]; then
  printf '  ✓ 門を飛ばして依存を建てられなかった版も、**締め出さない**\n'
else
  printf '  ✗ **環境の失敗で版を締め出した。**人が MYQM_RETRY=1 を打つまで止まる\n'
  sed 's/^/      /' "$T/out"; fail=1
fi
says "入れ替えの手順が落ちた" "入れ替えが落ちたことを名指しする"

g checkout --quiet -B production "$LOCKED2"
g rm -q --cached plugins/auth/package-lock.json; rm -f "$T/repo/plugins/auth/package-lock.json"
g commit -qm lock-removed
LOCKED4="$(g rev-parse HEAD)"
mkdir -p "$T/versions/$LOCKED4"; cp "$T/good/index.html" "$T/versions/$LOCKED4/index.html"
rm -f "$T/restarted"; rm -rf "$T/canary-state"
g switch --detach --quiet "$LOCKED2"
cp "$T/good/index.html" "$T/live/index.html"
PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "$LOCKED4" > "$T/out" 2>&1
if [ -f "$T/restarted" ] && [ "$(g rev-parse HEAD)" = "$LOCKED4" ]; then
  printf '  ✓ 相手の版が lock を **消した** だけなら、入れ替えは詰まらない（木がその版に移っている）\n'
else
  printf '  ✗ **lock が消えた版で入れ替えが詰まった**\n'
  sed 's/^/      /' "$T/out"; fail=1
fi

cat > "$T/skill/gate.sh" <<'GATE'
#!/bin/bash
echo "  ✗ 前提が揃っていない"
exit 3
GATE
chmod +x "$T/skill/gate.sh"
rm -f "$T/restarted"; rm -rf "$T/canary-state"
g switch --detach --quiet "$LOCKED2"
cp "$T/good/index.html" "$T/live/index.html"
PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "$LOCKED3" > "$T/out" 2>&1
if [ ! -e "$T/canary-state/failed/$LOCKED3.count" ]; then
  printf '  ✓ 門を走らせられなかった版は、**失敗として記録しない**\n'
else
  printf '  ✗ **走らせられなかっただけの版を締め出した。**同じ形が致命 3 だった\n'
  sed 's/^/      /' "$T/out"; fail=1
fi
says "門の判定が出ていない (rc=3)" "**判定が出ていないことと、その rc を名指しする**"

cat > "$T/skill/gate.sh" <<'GATE'
#!/bin/bash
exit 0
GATE
chmod +x "$T/skill/gate.sh"
rm -f "$T/restarted"; rm -rf "$T/canary-state"
g switch --detach --quiet "$LOCKED2"
cp "$T/good/index.html" "$T/live/index.html"
NPM_WHERE="$T/npmwhere" PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state/no-such-dir" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "$LOCKED3" > "$T/out" 2>&1
if [ ! -f "$T/restarted" ] && [ ! -e "$T/canary-state/failed/$LOCKED3.count" ]; then
  printf '  ✓ 共有の置き場が **立っていても指す先が無ければ** 門を走らせない（記録もしない）\n'
else
  printf '  ✗ **指す先が無い置き場で門を走らせた。**check-all.sh はこの状態でも rc=3 を返す\n'
  sed 's/^/      /' "$T/out"; fail=1
fi

echo
echo "lock が変わった版で、巻き戻しまで通す（4 巡目の致命が出た所）"

cp "$T/bad/index.html" "$T/versions/$LOCKED3/index.html"
wt_before="$(g worktree list | grep -c .)"
run_swap
wt_after="$(g worktree list | grep -c .)"
if [ "$wt_after" = "$wt_before" ]; then
  printf '  ✓ **門の木も、巻き戻しで建てた木も畳んでいる**（%s 本のまま）\n' "$wt_before"
else
  printf '  ✗ **木が漏れた**（%s → %s 本）。git worktree prune でしか消えない\n' "$wt_before" "$wt_after"
  sed 's/^/      /' "$T/out"; fail=1
fi
if [ "$(cat "$T/repo/node_modules/.mark" 2>/dev/null)" = "$(g rev-parse --short "$LOCKED2")" ]; then
  printf '  ✓ 新しい版の面が死んだら、**古い版の依存まで巻き戻す**\n'
else
  printf '  ✗ **巻き戻したのに依存が新しい版のまま**（.mark=%s、期待 %s）。門を 1 度も通っていない組み合わせが残る\n' \
    "$(cat "$T/repo/node_modules/.mark" 2>/dev/null || echo 無し)" "$(g rev-parse --short "$LOCKED2")"
  sed 's/^/      /' "$T/out"; fail=1
fi
if [ "$(g rev-parse HEAD)" = "$LOCKED2" ]; then
  printf '  ✓ 巻き戻し先の sha に戻っている\n'
else
  printf '  ✗ **巻き戻し先に戻っていない**\n'; fail=1
fi
says "巻き戻した" "巻き戻せたことを名指しする"
cp "$T/good/index.html" "$T/versions/$LOCKED3/index.html"

echo
echo "環境で落ちた版を、締め出さない"

NPM_CI_FAILS=1 run_swap
if [ ! -e "$T/canary-state/failed/$LOCKED3.count" ]; then
  printf '  ✓ 依存が建たなかっただけの版を **締め出さない**（網が落ちただけかもしれない）\n'
else
  printf '  ✗ **締め出した。**網の一時不調でその版が永久に打てなくなる\n'
  sed 's/^/      /' "$T/out"; fail=1
fi

cat > "$T/bin/launchctl" <<'LC'
#!/bin/bash
[ "${1:-}" = kickstart ] && exit 1
exit 0
LC
chmod +x "$T/bin/launchctl"
run_swap
if [ ! -e "$T/canary-state/failed/$LOCKED3.count" ]; then
  printf '  ✓ launchctl が動かないだけの版も **締め出さない**\n'
else
  printf '  ✗ **launchctl の一時失敗で版を締め出した**\n'
  sed 's/^/      /' "$T/out"; fail=1
fi
printf '#!/bin/bash\ntouch "%s"\nexit 0\n' "$T/restarted" > "$T/bin/launchctl"
chmod +x "$T/bin/launchctl"

echo
echo "新しい版が lock を消していると、往きは何も引き取らないが巻き戻しは引き取る"

cp "$T/bad/index.html" "$T/versions/$LOCKED4/index.html"
rm -f "$T/restarted"; rm -rf "$T/canary-state"
g switch --detach --quiet "$LOCKED2"
mkdir -p "$T/repo/plugins/auth/node_modules"; printf '%s\n' "$(g rev-parse --short "$LOCKED2")" > "$T/repo/plugins/auth/node_modules/.mark"
mkdir -p "$T/repo/node_modules"; printf '%s\n' "$(g rev-parse --short "$LOCKED2")" > "$T/repo/node_modules/.mark"
cp "$T/good/index.html" "$T/live/index.html"
NPM_WHERE="$T/npmwhere" PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake MYQM_REGISTRY_PROBE=0 \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "$LOCKED4" > "$T/out" 2>&1
if grep -q "巻き戻した先も生きていない" "$T/out"; then
  printf '  ✗ **巻き戻せなかった。**門の木（新しい版）には、消された root の依存が無い\n'
  sed 's/^/      /' "$T/out"; fail=1
elif [ "$(cat "$T/repo/plugins/auth/node_modules/.mark" 2>/dev/null)" = "$(g rev-parse --short "$LOCKED2")" ]; then
  printf '  ✓ 巻き戻しは、**門の木でなく戻り先の版から**依存を建てる\n'
else
  printf '  ✗ **戻り先の依存になっていない**（.mark=%s、期待 %s）\n' \
    "$(cat "$T/repo/plugins/auth/node_modules/.mark" 2>/dev/null || echo 無し)" "$(g rev-parse --short "$LOCKED2")"
  sed 's/^/      /' "$T/out"; fail=1
fi
cp "$T/good/index.html" "$T/versions/$LOCKED4/index.html"

echo
echo "半端な入れ替えからの回復"

printf '#!/bin/bash\nexit 1\n' > "$T/skill/gate.sh"; chmod +x "$T/skill/gate.sh"
rm -f "$T/restarted"; rm -rf "$T/canary-state" "$T/repo/.node_modules."*
g switch --detach --quiet "$LOCKED3"
rm -rf "$T/repo/node_modules"
mkdir -p "$T/repo/.node_modules.old.AbCdEf"; printf '%s\n' "$(g rev-parse --short "$LOCKED2")" > "$T/repo/.node_modules.old.AbCdEf/.mark"
cp "$T/bad/index.html" "$T/live/index.html"
NPM_WHERE="$T/npmwhere" PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake MYQM_REGISTRY_PROBE=0 \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "$LOCKED3" > "$T/out" 2>&1
if [ "$(cat "$T/repo/node_modules/.mark" 2>/dev/null)" = "$(g rev-parse --short "$LOCKED2")" ]; then
  printf '  ✓ 依存ゼロで残っていたら、**面を確かめる前に戻す**\n'
else
  printf '  ✗ **依存ゼロのまま残った**（.mark=%s）。回復が「いま生きているか」の後ろに在る\n' \
    "$(cat "$T/repo/node_modules/.mark" 2>/dev/null || echo 無し)"
  sed 's/^/      /' "$T/out"; fail=1
fi
says "前の走行が依存を入れ替える途中で死んでいた" "戻したことを名指しする"

rm -rf "$T/repo/.node_modules."* "$T/repo/node_modules"
mkdir -p "$T/repo/.node_modules.new"; printf '%s\n' "$(g rev-parse --short "$LOCKED3")" > "$T/repo/.node_modules.new/.mark"
mkdir -p "$T/repo/.node_modules.old.AbCdEf"; printf '%s\n' "$(g rev-parse --short "$LOCKED2")" > "$T/repo/.node_modules.old.AbCdEf/.mark"
rm -f "$T/restarted"; rm -rf "$T/canary-state"
g switch --detach --quiet "$LOCKED3"
cp "$T/good/index.html" "$T/live/index.html"
NPM_WHERE="$T/npmwhere" PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake MYQM_REGISTRY_PROBE=0 \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "$LOCKED3" > "$T/out" 2>&1
if [ "$(cat "$T/repo/node_modules/.mark" 2>/dev/null)" = "$(g rev-parse --short "$LOCKED3")" ]; then
  printf '  ✓ 建て終えた方（.node_modules.new）が在れば、**そちらを入れる**\n'
else
  printf '  ✗ **古い方を入れた。**HEAD は新しい版なのに依存が合わず、以後どの走行も直さない（.mark=%s、期待 %s）\n' \
    "$(cat "$T/repo/node_modules/.mark" 2>/dev/null || echo 無し)" "$(g rev-parse --short "$LOCKED3")"
  sed 's/^/      /' "$T/out"; fail=1
fi

rm -rf "$T/repo/.node_modules."*
rm -f "$T/restarted"; rm -rf "$T/canary-state"
g switch --detach --quiet "$LOCKED2"
mkdir -p "$T/repo/node_modules"; printf 'live\n' > "$T/repo/node_modules/.mark"
mkdir -p "$T/repo/.node_modules.old.ZzZzZz"; printf 'stale\n' > "$T/repo/.node_modules.old.ZzZzZz/.mark"
cp "$T/good/index.html" "$T/live/index.html"
NPM_WHERE="$T/npmwhere" PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake MYQM_REGISTRY_PROBE=0 \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "$LOCKED3" > "$T/out" 2>&1
if [ "$(cat "$T/repo/node_modules/.mark" 2>/dev/null)" = live ] &&
   [ -z "$(ls -d "$T/repo/node_modules"/.node_modules.old.* 2>/dev/null)" ] &&
   [ -d "$T/repo/.node_modules.old.ZzZzZz" ]; then
  printf '  ✓ 依存が **在る** root には、回復は一切触らない（入れ子にもしない）\n'
else
  printf '  ✗ **在る依存を動かした**（.mark=%s）\n' "$(cat "$T/repo/node_modules/.mark" 2>/dev/null || echo 無し)"
  sed 's/^/      /' "$T/out"; fail=1
fi
rm -rf "$T/repo/.node_modules."*
printf '#!/bin/bash\nexit 0\n' > "$T/skill/gate.sh"; chmod +x "$T/skill/gate.sh"

cat > "$T/skill/gate.sh" <<'GATE'
#!/bin/bash
env | grep -c '^MYQM_SELF' > "$SELF_LOG"
exit 0
GATE
chmod +x "$T/skill/gate.sh"
rm -f "$T/restarted"; rm -rf "$T/canary-state"
g switch --detach --quiet "$LOCKED2"
cp "$T/good/index.html" "$T/live/index.html"
SELF_LOG="$T/selfenv" PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "$LOCKED3" > "$T/out" 2>&1
if [ "$(cat "$T/selfenv" 2>/dev/null)" = 0 ]; then
  printf '  ✓ 門の子に **MYQM_SELF_* を 1 本も渡さない**（入れ子の canary が親の写しを消す道）\n'
else
  printf '  ✗ **MYQM_SELF_* が子に漏れている**（%s 本）。入れ子で走ると親の写しが消える\n' \
    "$(cat "$T/selfenv" 2>/dev/null || echo 読めない)"
  sed 's/^/      /' "$T/out"; fail=1
fi

echo
echo "依存を建てる木も、後始末の手が届く所に置く"

rm -f "$T/restarted"; rm -rf "$T/canary-state"
g switch --detach --quiet "$LOCKED2"
mkdir -p "$T/repo/node_modules"; printf '%s\n' "$(g rev-parse --short "$LOCKED2")" > "$T/repo/node_modules/.mark"
cp "$T/good/index.html" "$T/live/index.html"
before_wt="$(g worktree list | grep -c .)"
: > "$T/npmwhere"
NPM_SLOW=1 NPM_WHERE="$T/npmwhere" PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake MYQM_GATE=0 MYQM_REGISTRY_PROBE=0 \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "$LOCKED3" > "$T/out" 2>&1 &
canary_pid=$!
mid_wt="$before_wt"
for _ in $(seq 1 240); do
  sleep 0.5
  [ -s "$T/npmwhere" ] || continue
  mid_wt="$(g worktree list | grep -c .)"
  break
done
kill -TERM "$canary_pid" 2>/dev/null; wait "$canary_pid" 2>/dev/null
sleep 1
after_wt="$(g worktree list | grep -c .)"
if [ ! -s "$T/npmwhere" ]; then
  printf '  ✗ **この対照は npm が呼ばれる前に殺している**（120 秒待った）。何も見ていない\n'
  sed 's/^/      /' "$T/out"; fail=1
elif [ "$mid_wt" = "$before_wt" ]; then
  printf '  ✗ **npm は木の中で呼ばれたのに、登録が増えていない**（%s のまま）\n' "$before_wt"
  sed 's/^/      /' "$T/out"; fail=1
elif [ "$after_wt" = "$before_wt" ]; then
  printf '  ✓ 途中で殺されても、**依存を建てる木を登録に残さない**（殺した時点で %s 本在った）\n' "$mid_wt"
else
  printf '  ✗ **木が漏れた**（%s → %s）。git worktree prune でしか消えない\n' "$before_wt" "$after_wt"
  g worktree list | sed 's/^/      /'; fail=1
fi

echo
echo "解けない ref でも、失敗の記録が失われない"

rm -f "$T/restarted"; rm -rf "$T/canary-state"
g switch --detach --quiet "$LOCKED2"
cp "$T/good/index.html" "$T/live/index.html"
NPM_WHERE="$T/npmwhere" PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
  MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake MYQM_GATE=0 MYQM_REGISTRY_PROBE=0 \
  MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
  bash "$T/skill/canary.sh" "no/such/branch" > "$T/out" 2>&1
if grep -q "失敗を記録できない" "$T/out"; then
  printf '  ✗ **解けない ref の失敗を記録できない。**/ が入った key を作ろうとしている\n'
  sed 's/^/      /' "$T/out"; fail=1
else
  printf '  ✓ 解けない ref でも、**記録の口は開いている**\n'
fi

echo
echo "docs が名指しした仕掛けが、実装に在る"

DOCS="$SKILL/docs/01_why_each_script_is_shaped_this_way.md"
missing=""
for name in $(grep -oE '`[A-Za-z_][A-Za-z0-9_]*`' "$DOCS" | tr -d '`' | sort -u); do
  case "$name" in
    node_modules|package-lock|json|bash|npm|git|true|false|no|yes) continue ;;
  esac
  grep -rqs "$name" "$SKILL/scripts" "$SKILL/tests" "$SKILL/runtime.json" \
    "$SKILL/../../../start-all.sh" "$SKILL/../../../test" || missing="$missing $name"
done
if [ -n "$missing" ]; then
  printf '  ✗ **docs が実装に無いものを名指ししている**:%s\n' "$missing"
  printf '      → 直したつもりの説明が残っている印。読む人はそれを信じる\n'
  fail=1
elif ! grep -rqs GATE_TREE_REF "$SKILL/scripts"; then
  printf '  ✗ **この対照の走査が壊れている**（既知の識別子 GATE_TREE_REF を拾えない）\n'
  fail=1
else
  printf '  ✓ docs が `` で名指しした識別子は、**すべて実装のどこかに在る**（走査は既知の 1 つで裏を取った）\n'
fi

docs_n="$(grep -oE '[0-9]+ 本のうちどれか 1 本でも' "$DOCS" | grep -oE '^[0-9]+')"
gate_n="$(grep -oE '判定: [0-9]+ 本すべて期待どおり' "$SKILL/tests/test_gate.sh" | grep -oE '[0-9]+')"
if [ -z "$docs_n" ] || [ -z "$gate_n" ]; then
  printf '  ✗ **数を拾えていない**（docs=%s test_gate=%s）。この対照は何も見ていない\n' \
    "${docs_n:-無し}" "${gate_n:-無し}"
  fail=1
elif [ "$docs_n" = "$gate_n" ]; then
  printf '  ✓ docs が書いた対照の本数が、**test_gate.sh の判定行と一致する**（%s 本）\n' "$docs_n"
else
  printf '  ✗ **docs の本数が腐っている**（docs=%s、test_gate.sh=%s）。散文の数は門が無いと腐る\n' \
    "$docs_n" "$gate_n"
  fail=1
fi

echo "門の範囲: 既定は host で CI を名指しし、full にすると名指しを外す"
cat > "$T/skill/gate.sh" <<'GATE'
#!/bin/bash
printf 'scope=%s allow=%s\n' "${QM_CHECK_SCOPE:-}" "${MYQM_GATE_ALLOW:-}" >> "$SCOPE_LOG"
exit 0
GATE
chmod +x "$T/skill/gate.sh"
for want in host full; do
  rm -f "$T/scopelog"; rm -rf "$T/canary-state"
  g switch --detach --quiet "$LOCKED"
  cp "$T/good/index.html" "$T/live/index.html"
  if [ "$want" = host ]; then scope_env=(); else scope_env=(MYQM_GATE_SCOPE=full); fi
  env ${scope_env[@]+"${scope_env[@]}"} SCOPE_LOG="$T/scopelog" NPM_LOG="$T/npmlog" PATH="$T/bin:$PATH" \
    RATCHET_STATE_DIR="$T/state" MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake \
    MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x MYQM_GATE_ALLOW="kept" \
    bash "$T/skill/canary.sh" "$LOCKED2" > "$T/out" 2>&1
  got="$(cat "$T/scopelog" 2>/dev/null)"
  if [ "$want" = host ]; then
    expect="scope=host allow=covered by CI|kept"; wrong="**host の門に渡した範囲が違う**"
  else
    expect="scope= allow=kept"; wrong="**full の門に渡した範囲が違う**"
  fi
  if [ "$got" = "$expect" ]; then
    printf '  ✓ %s: 門に「%s」を渡す\n' "$want" "$expect"
  else
    printf '  ✗ %s: 期待「%s」、実際「%s」\n' "$wrong" "$expect" "$got"
    sed 's/^/      /' "$T/out"
    fail=1
  fi
done

echo
echo "Linux（VPS）では配備の枝の点検に任せ、依存だけを入れて systemctl で再起動する"
cat > "$T/bin/systemctl" <<SYSTEMCTL
#!/bin/bash
echo "\$*" >> "$T/systemctl.log"; touch "$T/restarted"
cp "$T/versions/\$(git -C "$T/repo" rev-parse HEAD)/index.html" "$T/live/index.html" 2>/dev/null; exit 0
SYSTEMCTL
chmod +x "$T/bin/systemctl"
g switch --detach --quiet "$LOCKED2"
mkdir -p "$T/repo/deploy/layers/amate"
printf '#!/bin/bash\n[ "$1" = restart ] && exec systemctl restart amate@a.service\nexit 2\n' > "$T/repo/deploy/layers/amate/start-all.sh"
g add -A; g commit -qm linux; LINUX_NEW="$(g rev-parse HEAD)"
mkdir -p "$T/versions/$LINUX_NEW"; cp "$T/good/index.html" "$T/versions/$LINUX_NEW/index.html"
linux_run() {
  rm -f "$T/restarted" "$T/scopelog" "$T/systemctl.log"; rm -rf "$T/canary-state"
  g switch --detach --quiet "$LOCKED2"; cp "$T/good/index.html" "$T/live/index.html"
  env -u RATCHET_STATE_DIR MYQM_GATE_SCOPE=branch SCOPE_LOG="$T/scopelog" PATH="$T/os/Linux:$T/bin:$PATH" \
    MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=amate@a.service \
    MYQM_PROMISES="$PORT / html-script" MYQM_DEADLINE=6 MYQM_GATE_TESTS=x \
    bash "$T/skill/canary.sh" "$LINUX_NEW" > "$T/out" 2>&1
}
g update-ref refs/remotes/origin/main "$LINUX_NEW"
linux_run; rc=$?
if [ "$rc" = 0 ] && grep -qF "門の木で 2 本入れた" "$T/out" && [ ! -e "$T/scopelog" ] && [ "$(g rev-parse HEAD)" = "$LINUX_NEW" ] &&
  [ "$(cat "$T/systemctl.log" 2>/dev/null)" = "restart amate@a.service" ]; then
  printf '  ✓ 門の範囲 branch では依存だけを入れ（gate.sh も RATCHET_STATE_DIR も使わない）、置き場の start-all.sh restart で入れ替える\n'
else
  printf '  ✗ **Linux の門か再起動が違う** (rc=%s systemctl=%s)\n' "$rc" "$(cat "$T/systemctl.log" 2>/dev/null)"; sed 's/^/      /' "$T/out"; fail=1
fi
g update-ref refs/remotes/origin/main "$LOCKED2"
linux_run; rc=$?
if [ "$rc" != 0 ] && [ ! -e "$T/restarted" ] && [ "$(g rev-parse HEAD)" = "$LOCKED2" ] && [ ! -e "$T/canary-state/failures.log" ]; then
  printf '  ✓ main の先頭になったことの無い版は、動いている木を動かさず、版の失敗とも記録しない\n'
else
  printf '  ✗ **main に無い版を入れ替えたか、失敗と記録した** (rc=%s)\n' "$rc"; sed 's/^/      /' "$T/out"; fail=1
fi
rm -f "$T/bin/systemctl"

echo
echo "約束を渡さないとき、サインインの送り先は置き場の設定から読む"
mkdir -p "$T/repo/plugins/portal/src" "$T/live/tenant/.well-known" "$T/signin"
cp "$SKILL/../../../../../../plugins/portal/src/oidc-discovery.ts" "$T/repo/plugins/portal/src/"
echo .env > "$T/repo/.gitignore"; g add -A; g commit -qm portal
IDP="http://127.0.0.1:$PORT/tenant"
printf '{"issuer":"%s","authorization_endpoint":"http://idp.example/authorize"}' "$IDP" > "$T/live/tenant/.well-known/openid-configuration"
cat > "$T/signin/curl" <<'CURL'
#!/bin/bash
code=401
while [ "$#" -gt 1 ]; do case "$1" in -D) h="$2" ;; -o) b="$2" ;; esac; shift; done
echo '{"ok":true}' > "$b"; echo 'x-qm-language: ja' > "$h"
case "$1" in */healthz) code=200 ;; */auth/login) code=302; echo 'location: http://idp.example/authorize?x=1' > "$h" ;; esac
printf '%s' "$code"
CURL
printf '#!/bin/bash\nexec "%s" "${@/#--env-file-if-exists=\/etc*/--env-file-if-exists=%s}"\n' "$(command -v node)" "$T/machine.env" > "$T/signin/node"
chmod +x "$T/signin/curl" "$T/signin/node"
signin() {
  echo "$1" > "$T/repo/.env"
  env -u MYQM_PROMISES -u OIDC_ISSUER -u OIDC_AUTH_ENDPOINT PATH="$T/signin:$T/bin:$PATH" RATCHET_STATE_DIR="$T/state" \
    MYQM_STATE_DIR="$T/canary-state" MYQM_DIR="$T/repo" MYQM_LABEL=fake bash "$T/skill/canary.sh" --dry-run HEAD > "$T/out" 2>&1
  echo "rc=$?" >> "$T/out"
}
signin "OIDC_ISSUER=$IDP"; says "rc=0" "発行元が別の住所を名乗っていても、名乗ったとおりに送っていれば進む"
signin OIDC_AUTH_ENDPOINT=http://other.example/; says "送り先が http://other.example/ で始まらない" "**設定と別の所へ送っていれば止まる**"
signin ""; says "約束の 4 語目が無い" "**設定が無ければ止まる**"
echo OIDC_AUTH_ENDPOINT=http://idp.example/ > "$T/machine.env"; signin OIDC_AUTH_ENDPOINT=http://other.example/; says "rc=0" "機械の設定が、木の設定に勝つ"

echo
if [ "$real_state_before" != "$(real_state_of)" ]; then
  printf '  ✗ **この走行が本物の状態置き場を書き換えた**: %s\n' "$REAL_STATE"
  fail=1
else
  printf '  ✓ この走行は本物の状態置き場を書き換えていない\n'
fi

echo
if [ "$fail" -eq 0 ]; then
  echo "  判定: 164 本すべて期待どおり"
  exit 0
fi
echo "  判定: **canary.sh が噛んでいない。** 上の ✗ を直すまで入れ替えに使わないこと"
exit 1
