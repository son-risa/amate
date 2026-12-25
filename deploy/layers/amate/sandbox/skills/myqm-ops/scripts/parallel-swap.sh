#!/usr/bin/env bash
launcher_of() { printf '%s/deploy/layers/amate/start-all.sh\n' "$1"; }
ask() {
  local tree="$1" err rc
  shift
  err="$(mktemp)"
  bash "$(launcher_of "$tree")" "$@" 2> "$err"
  rc=$?
  [ "$rc" = 0 ] || sed "s|^|    $tree: |" "$err" >&2
  rm -f "$err"
  return "$rc"
}
slot_map() {
  local tree="$1" front="${2:-}" pair port
  for pair in 8080:core 8082:public; do
    if [ -n "$front" ] && [ "${pair#*:}" = public ]; then
      port="$(ask "$front" front-port)"
    else
      port="$(ask "$tree" port "${pair#*:}")"
    fi
    printf '%s=%s ' "${pair%%:*}" "$port"
  done
}


resolve_slots() {
  local slot_one slot_two slot_extra tree front
  read -r slot_one slot_two slot_extra <<< "$SLOT_DIRS"
  if [ -z "${slot_two:-}" ] || [ -n "${slot_extra:-}" ]; then
    say "✗ MYQM_SLOT_DIRS に置き場の木を 2 つ渡していない: $SLOT_DIRS"
    return 2
  fi
  for tree in "$slot_one" "$slot_two"; do
    [ -n "$(ask "$tree" deployment)" ] || {
      say "✗ 置き場として install されていない木: $tree"
      say "    → MYQM_SLOT=a|b MYQM_DATA_DIR=<共有の data> start-all.sh install"
      return 2
    }
  done
  front="$(ask "$slot_one" front-target)"
  if [ -n "$front" ] && [ "$(ask "$slot_one" port public)" = "$front" ]; then
    DIR="$slot_one"; IDLE_DIR="$slot_two"
  elif [ -n "$front" ] && [ "$(ask "$slot_two" port public)" = "$front" ]; then
    DIR="$slot_two"; IDLE_DIR="$slot_one"
  else
    say "✗ 入口の向け先 (${front:-無い}) が、どちらの置き場の公開の口でもない"
    say "    → 入口を人が確かめるまで、どちらの木も触らない"
    return 2
  fi
  LABEL="$(ask "$DIR" label)"
  PORT_MAP="$(slot_map "$DIR")"
  say "置き場: いま入口が向くのは $(ask "$DIR" deployment) ($DIR)、空いているのは $(ask "$IDLE_DIR" deployment) ($IDLE_DIR)"
  DRAIN="$(ask "$DIR" budget drain)"
  case "$DRAIN" in
    '' | *[!0-9]*) say "✗ 置き場の木から待ちの秒を引けない（${DRAIN}）"; return 2 ;;
  esac
  if ask "$IDLE_DIR" running; then
    say "✗ **空いているはずの側（$(ask "$IDLE_DIR" deployment)）の job が動いている。人が要る**"
    say "    → 前の入れ替えが途中で止まった跡。どちらを残すかを人が決めるまで、どちらの木も触らない"
    return 1
  fi
}

relayed_to() {
  local out rc
  out="$(lsof -nP -iTCP -sTCP:ESTABLISHED)"
  rc=$?
  if [ "$rc" -gt 1 ]; then
    say "  ✗ 古い側へのつながりを数えられない（lsof rc=${rc}）" >&2
    return 1
  fi
  grep -c -- "->127.0.0.1:$1 " <<< "$out" || true
}

FRONT_BACK_FAILED=0

SWAP_STAGE=""
swap_signal() {
  trap '' TERM INT
  say "  ✗ **入れ替えの途中で信号を受けた（段: ${SWAP_STAGE}）**"
  case "$SWAP_STAGE" in
    pointed)
      ask "$DIR" front-point "$old_public" || {
        FRONT_BACK_FAILED=1
        say "  ✗ **入口を古い側（${old_public}）へ戻せていない。人が要る**（start-all.sh front-target で向け先を見る）"
      }
      retire_idle
      ;;
    started) retire_idle ;;
    retiring) say "  古い側を止める段に入っていたので、入口を戻さない" ;;
  esac
  exit 1
}

retire_idle() {
  say "  空いている側を止める: $IDLE_DIR"
  bash "$(launcher_of "$IDLE_DIR")" down 2>&1 | sed 's/^/    /'
}

parallel_swap() {
  local ref="$1" want idle_was root old_id new_id old_public new_public new_map front_map waited left was counted
  want="$(git -C "$DIR" rev-parse --verify --quiet "$ref^{commit}")"
  idle_was="$(git -C "$IDLE_DIR" rev-parse --verify --quiet HEAD)"
  SWAP_STAGE=placing
  trap swap_signal TERM INT
  step "空いている側に新しい版を置く: $IDLE_DIR"
  git -C "$IDLE_DIR" fetch --quiet origin 2>&1 | sed 's/^/    /'
  git -C "$IDLE_DIR" switch --detach --quiet "$want" 2>&1 | sed 's/^/    /'
  if [ -z "$want" ] || [ "$(git -C "$IDLE_DIR" rev-parse HEAD)" != "$want" ]; then
    say "  ✗ 空いている側を ${want:-$ref} に切り替えられない。動いている側には触っていない"
    return 3
  fi
  while IFS= read -r root; do
    [ -n "$root" ] || continue
    adopt_node_modules "$root" "$GATE_TREE" "$IDLE_DIR" || return 3
  done <<< "$(npm_roots "$IDLE_DIR" HEAD)"
  stage_prebuilt "$want" "$IDLE_DIR"
  if strays_block "$IDLE_DIR"; then
    git -C "$IDLE_DIR" switch --detach --quiet "$idle_was" 2>&1 | sed 's/^/    /'
    if [ "$(git -C "$IDLE_DIR" rev-parse HEAD)" = "$idle_was" ]; then
      say "  空いている側は元の ${idle_was:0:7} に戻した。動いている側には触っていない"
    else
      say "  ✗ 空いている側を元の ${idle_was:0:7} に戻せなかった。空いている側を起こす前に確かめること"
    fi
    return 3
  fi

  old_id="$(ask "$DIR" deployment)"
  new_id="$(ask "$IDLE_DIR" deployment)"
  old_public="$(ask "$DIR" port public)"
  new_public="$(ask "$IDLE_DIR" port public)"
  new_map="$(slot_map "$IDLE_DIR")"
  front_map="$(slot_map "$IDLE_DIR" "$DIR")"
  if [ -z "$old_id" ] || [ -z "$new_id" ] || [ "$old_id" = "$new_id" ] || [ "$old_public" = "$new_public" ]; then
    say "  ✗ 2 つの置き場の名前か口を引けない（${old_id}:${old_public} / ${new_id}:${new_public}）"
    return 3
  fi

  step "空いている側を起こす: ${new_id}（後に起きた側が裏の仕事を引き取り、古い側は deploy の drain で手放す）"
  SWAP_STAGE=started
  bash "$(launcher_of "$IDLE_DIR")" up 2>&1 | sed 's/^/    /'
  if ! verify_on "$new_map" "空いている側" "$DEADLINE"; then
    retire_idle
    return 1
  fi

  step "入口を向け替える: $old_public → $new_public"
  SWAP_STAGE=pointed
  if ! ask "$DIR" front-point "$new_public" || ! verify_on "$front_map" "入口の先" "$DEADLINE"; then
    say "  ✗ 入口の先が約束を満たさない。入口を古い側へ戻し、新しい側を止める（裏の仕事は古い側へ戻る）"
    ask "$DIR" front-point "$old_public" || FRONT_BACK_FAILED=1
    retire_idle
    return 1
  fi

  step "古い側が受け取った仕事を待つ（上限 $DRAIN 秒）"
  waited=$(date +%s)
  counted=yes
  while [ $(( $(date +%s) - waited )) -lt "$DRAIN" ]; do
    if ! left="$(relayed_to "$old_public")"; then
      counted=no
    elif [ "$left" -eq 0 ]; then
      break
    fi
    sleep 2
  done
  if [ "$counted" = no ]; then
    say "  古い側へのつながりを数えられなかったので、上限の ${DRAIN} 秒まで待った"
  else
    say "  入口から古い側へ残ったつながり: ${left:-0}（$(( $(date +%s) - waited )) 秒待った）"
  fi

  step "古い側を止める: $old_id"
  SWAP_STAGE=retiring
  bash "$(launcher_of "$DIR")" down 2>&1 | sed 's/^/    /'
  was="$DIR"
  DIR="$IDLE_DIR"
  IDLE_DIR="$was"
  return 0
}

