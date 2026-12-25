#!/usr/bin/env bash
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd -P)"
cd "$ROOT" || exit 1
OS="$(uname -s)"
[ "$OS" = Linux ] && XDG_STATE_HOME="${XDG_STATE_HOME:-$(dirname "$ROOT")/state}"

SLUG="$(printf '%s' "$ROOT" | shasum | cut -c1-10)"
LABEL="co.amate.qm.${SLUG}"
DOMAIN="gui/$(id -u)"
JOB="${DOMAIN}/${LABEL}"
PLIST="${HOME}/Library/LaunchAgents/${LABEL}.plist"
CANARY_LABEL="co.amate.myqm-canary.${SLUG}"
CANARY_JOB="${DOMAIN}/${CANARY_LABEL}"
CANARY_PLIST="${HOME}/Library/LaunchAgents/${CANARY_LABEL}.plist"
CANARY_SH="${ROOT}/deploy/layers/amate/sandbox/skills/myqm-ops/scripts/canary.sh"
CANARY_INTERVAL="${MYQM_CANARY_INTERVAL:-120}"
RATCHET_STATE="${RATCHET_STATE_DIR:-${XDG_STATE_HOME:-${HOME}/.local/state}/ratchet}"
LOGDIR="${TMPDIR:-/tmp}/qm-logs-${SLUG}"
RUNDIR="${TMPDIR:-/tmp}/qm-run-${SLUG}"
NAMES="core"
PORTS="core public"
PG_READY_SECONDS=120
STOP_BUDGET_SECONDS=60
CORE_READY_SECONDS=120
BUILD_BUDGET_SECONDS=90
MIGRATE_BUDGET_SECONDS=30
SURFACE_READY_SECONDS=15
REAP_BUDGET_SECONDS=60
REAP_KILL_SECONDS=3
JOB_EXIT_SECONDS=$(( 5 + REAP_BUDGET_SECONDS + REAP_KILL_SECONDS + 5 ))
SWAP_DRAIN_SECONDS=300
PROBE_SECONDS=3
BOOT_BUDGET_SECONDS=$(( PG_READY_SECONDS + STOP_BUDGET_SECONDS + CORE_READY_SECONDS + BUILD_BUDGET_SECONDS + MIGRATE_BUDGET_SECONDS + SURFACE_READY_SECONDS * 2 ))
LAYER_SANDBOX="${ROOT}/deploy/layers/amate/sandbox"
PREBUILT=".generated/prebuilt"
APP_ROLE=qm_app
BRAND_SELF_LABEL="${MYQM_BRAND_SELF_LABEL:-${ORG_BRAND_SELF_LABEL:-AMATE}}"
BRAND_MARK="${MYQM_BRAND_MARK:-${ORG_BRAND_MARK:-A}}"
GBRAIN_ROOT="${GBRAIN_ROOT:-}"
GBRAIN_SOURCE_ID="${GBRAIN_SOURCE_ID:-default}"
SLOT_FILE="${ROOT}/.generated/slot"
SLOT="$(sed -n 1p "$SLOT_FILE" 2>/dev/null)"
DATA_DIR_OF_SLOT="$(sed -n 2p "$SLOT_FILE" 2>/dev/null)"
FRONT_LABEL="co.amate.qm-front"
GBRAIN_LABEL="co.amate.qm-gbrain"
FRONT_STATE="${XDG_STATE_HOME:-${HOME}/.local/state}/myqm-front"
FRONT_LOGDIR="${HOME}/Library/Logs/myqm-front"
CANARY_SLOT_PLIST=""
if [ "$OS" = Linux ]; then
  LABEL="amate@${SLOT}.service"
  UNIT_DIR="/etc/systemd/system"
  POLKIT_DIR="/etc/polkit-1/rules.d"
  PLIST="${UNIT_DIR}/amate@.service"
  DOWN_MARK="${XDG_STATE_HOME}/amate-down-${SLOT}"
fi
gbrain_present() { [ -f "${GBRAIN_ROOT}/src/cli.ts" ] && command -v bun > /dev/null 2>&1; }
gbrain_command() {
  printf 'cd "%s" && GBRAIN_SOURCE="%s" exec bun run src/cli.ts serve --http --port %s --surface starter --suppress-bootstrap-token' \
    "$GBRAIN_ROOT" "$GBRAIN_SOURCE_ID" "$(port_of gbrain)"
}
if [ -z "$SLOT" ] && gbrain_present; then
  NAMES="${NAMES} gbrain"
  PORTS="${PORTS} gbrain"
fi

mkdir -p "$LOGDIR" "$RUNDIR"

port_of() {
  case "$1" in
    core) base=8080 ;;
    public) base=8082 ;;
    gbrain) echo 3131; return 0 ;;
    *) echo "port_of が知らない面です: '${1:-}'" >&2; return 1 ;;
  esac
  [ -n "${SLOT:-}" ] && [ "$1" = public ] && base=8083
  [ "${SLOT:-}" = b ] && base=$(( base + 100 ))
  echo "$base"
}

core_env() {
  printf 'PORT=%s PUBLIC_PORT=%s PGOPTIONS=-crole=%s' "$(port_of core)" "$(port_of public)" "$APP_ROLE"
  [ -n "$SLOT" ] || return 0
  printf ' BACKGROUND_DEPLOYMENT_ID=%s:%s DATA_DIR=%s' "$(deployment_of)" "${1:-$(date +%s)}" "$DATA_DIR_OF_SLOT"
}

deployment_of() { [ -n "$SLOT" ] && printf 'core:slot-%s\n' "$SLOT"; return 0; }

slot_ready() {
  [ -n "$SLOT" ] || return 0
  case "$DATA_DIR_OF_SLOT" in
    *[[:space:]]*) ;;
    /*) [ -d "$DATA_DIR_OF_SLOT" ] && return 0 ;;
  esac
  echo "置き場 ${SLOT} の DATA_DIR が絶対の道の既存の dir でありません: '${DATA_DIR_OF_SLOT}'" >&2
  echo "2 つの置き場は同じ data を見ないと、作業場とアプリが片側にしか無くなります。install し直してください" >&2
  return 1
}

root_of() {
  case "$1" in
    gbrain) printf '%s' "$GBRAIN_ROOT" ;;
    *) printf '%s' "$ROOT" ;;
  esac
}

keychain() {
  if [ "$OS" = Linux ]; then
    cat "${CREDENTIALS_DIRECTORY:-/nonexistent}/amate_$1" 2>/dev/null
    return 0
  fi
  security find-generic-password -a "$USER" -s "$1" -w 2>/dev/null
}

apns_key() {
  [ -n "${APNS_KEY_ID:-}" ] || [ -n "${APNS_TEAM_ID:-}" ] || return 0
  key="$(keychain amateagent-apns-key)"
  if [ -n "${APNS_KEY_ID:-}" ] && [ -n "${APNS_TEAM_ID:-}" ] && [ -n "$key" ]; then
    printf '%s' "$key"
    return 0
  fi
  echo "APNS_KEY_ID・APNS_TEAM_ID・Keychain の amateagent-apns-key のどれかが欠けています。iPhone への通知なしで起動します" >&2
}

pass_openai_key() {
  key="$(keychain amateagent-openai)"
  if [ -n "$key" ]; then
    CORE_ENV+=(OPENAI_API_KEY="$key")
  else
    CORE_ENV+=(OPENAI_API_KEY=)
  fi
}

pass_apns_key() {
  key="$(apns_key)"
  if [ -n "$key" ]; then
    CORE_ENV+=(APNS_PRIVATE_KEY="$key")
  else
    CORE_ENV+=(APNS_KEY_ID= APNS_TEAM_ID= APNS_PRIVATE_KEY=)
  fi
}

code_of() { curl -s -o /dev/null -w '%{http_code}' --max-time "${3:-$PROBE_SECONDS}" "http://127.0.0.1:${1}${2:-/}"; }

awaited_for() {
  deadline=$(( $(date +%s) + $(( 10#${1:-0} )) ))
  shift
  while [ "$(date +%s)" -lt "$deadline" ]; do
    "$@" && return 0
    sleep 1
  done
  return 1
}

await_port() {
  port="${1:-}"
  case "$port" in '' | *[!0-9]*) echo "await_port に番号でないポートが渡されました: '${port}'" >&2; return 1 ;; esac
  case "${3:-}" in '' | *[!0-9]* | 0) echo "await_port に秒数でない上限が渡されました: '${3:-}'" >&2; return 1 ;; esac
  budget=$(( 10#$3 ))
  deadline=$(( $(date +%s) + budget ))
  while :; do
    left=$(( deadline - $(date +%s) ))
    [ "$left" -le 0 ] && return 1
    case "$(code_of "$port" "${2:-/}" "$left")" in [1-5][0-9][0-9]) return 0 ;; esac
    [ $(( deadline - $(date +%s) )) -le 1 ] && return 1
    sleep 1
  done
}

awaited() {
  local surface log
  for surface in "$@"; do
    log="$surface"
    [ "$surface" = public ] && log=core
    await_port "$(port_of "$surface")" / "$SURFACE_READY_SECONDS" ||
      echo "${surface} の待ちが満ちませんでした (上限 ${SURFACE_READY_SECONDS} 秒): ${LOGDIR}/${log}.log" >&2
  done
}

report() {
  for n in $PORTS; do
    p="$(port_of "$n")"
    printf '%-7s :%-5s %s\n' "$n" "$p" "$(code_of "$p")"
  done
}

alive() {
  pid="${1:-}"
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null
}

ours() {
  pid="${1:-}"
  home="$(root_of "${2:-}")"
  alive "$pid" || return 1
  cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | sed -n 1p)"
  [ -n "$cwd" ] || return 1
  case "$cwd" in
    "$home" | "$home"/*) return 0 ;;
    *) return 1 ;;
  esac
}

started_at() { ps -o lstart= -p "${1:-}" 2>/dev/null | tr -s ' '; }

record_pid() {
  printf '%s\n%s\n' "$2" "$(started_at "$2")" > "${RUNDIR}/$1.pid"
}

pid_of() {
  file="${RUNDIR}/$1.pid"
  [ -f "$file" ] || return 0
  pid="$(sed -n 1p "$file")"
  want="$(sed -n 2p "$file")"
  [ -n "$pid" ] || return 0
  [ "$(started_at "$pid")" = "$want" ] || { rm -f "$file"; return 0; }
  printf '%s' "$pid"
}

gone() { ! alive "${1:-}"; }

reap() {
  pid="${1:-}"
  awaited_for "$REAP_BUDGET_SECONDS" gone "$pid" && return 0
  kill -9 "$pid" 2>/dev/null
  awaited_for "$REAP_KILL_SECONDS" gone "$pid"
}

stop() {
  pending=""
  for n in $NAMES; do
    pid="$(pid_of "$n")"
    if ours "$pid" "$n"; then
      kill "$pid" 2>/dev/null
      pending="${pending} ${pid}"
    fi
    rm -f "${RUNDIR}/${n}.pid"
  done
  for n in $PORTS; do
    for pid in $(lsof -ti "tcp:$(port_of "$n")" -sTCP:LISTEN 2>/dev/null); do
      if ours "$pid" "$n"; then
        kill "$pid" 2>/dev/null
        pending="${pending} ${pid}"
      fi
    done
  done
  for pid in $pending; do
    reap "$pid" || echo "pid ${pid} が終了しません" >&2
  done
}

foreign_holder() {
  for n in $PORTS; do
    for pid in $(lsof -ti "tcp:$(port_of "$n")" -sTCP:LISTEN 2>/dev/null); do
      if ! ours "$pid" "$n"; then
        echo "${n} のポート $(port_of "$n") を他のプロセス (pid ${pid}) が使用中です" >&2
        return 0
      fi
    done
  done
  return 1
}

adopt_prebuilt() {
  [ -f "${PREBUILT}/built-from" ] || return 1
  if [ "$(cat "${PREBUILT}/built-from")" != "$(git -C "$ROOT" rev-parse HEAD 2>/dev/null)" ]; then
    echo "入れ替えの前に建てたものは別の版のものなので使いません" >&2
    rm -rf "$PREBUILT"
    return 1
  fi
  [ -d "${PREBUILT}/connector-sdk" ] && [ -d "${PREBUILT}/dist-web" ] || { rm -rf "$PREBUILT"; return 1; }
  rm -rf .generated/connector-sdk plugins/web-ui/dist-web
  mv "${PREBUILT}/connector-sdk" .generated/connector-sdk &&
    mv "${PREBUILT}/dist-web" plugins/web-ui/dist-web || { rm -rf "$PREBUILT"; return 1; }
  rm -rf "$PREBUILT"
  echo "入れ替えの前に建てた connector SDK と web-ui を使います（ビルドを省く）" >&2
  return 0
}

prepare_db() {
  if ! { env "${CORE_ENV[@]}" $(core_env) PGOPTIONS= node --env-file-if-exists=.env src/migrate-main.ts &&
    PGOPTIONS= node --env-file-if-exists=.env deploy/layers/amate/app-role.ts create "$APP_ROLE" &&
    PGOPTIONS= node --env-file-if-exists=.env scripts/db.ts grant "$APP_ROLE"; } > "${LOGDIR}/db.log" 2>&1; then
    echo "DB の移行か役割 ${APP_ROLE} の権限付けに失敗しました: ${LOGDIR}/db.log" >&2
    return 1
  fi
  if ! env "${CORE_ENV[@]}" $(core_env) node --env-file-if-exists=.env deploy/layers/amate/app-role.ts check "$APP_ROLE" >> "${LOGDIR}/db.log" 2>&1; then
    echo "core が役割 ${APP_ROLE} で DB に入れません（DATABASE_URL・DATABASE_POOL_URL の options が PGOPTIONS を上書きしていないか）: ${LOGDIR}/db.log" >&2
    return 78
  fi
}

start_all() {
  CLAUDE_TOKEN="$(keychain amateagent-oauth)"
  RESEND_KEY="$(keychain amateagent-resend)"
  QMRP_SECRET="$(keychain amateagent-qmrp)"
  SLACK_BOT="$(keychain amateagent-slack-bot)"
  SLACK_APP="$(keychain amateagent-slack-app)"
  IDP_INVITE_SECRET="$(keychain amateagent-idp-invite)"
  if [ -z "$IDP_INVITE_SECRET" ]; then
    echo "Keychain に amateagent-idp-invite がありません。招待のメールは rust-idp の登録リンクを載せずに送ります" >&2
  fi
  IDP_ASSERTION_KEY=""
  if [ -n "${IDP_CLIENT_ASSERTION_KID:-}" ]; then
    IDP_ASSERTION_KEY="$(keychain amateagent-idp-key)"
    if [ -z "$IDP_ASSERTION_KEY" ]; then
      echo "IDP_CLIENT_ASSERTION_KID があるのに Keychain に amateagent-idp-key がありません。rust-idp へは client_secret_basic で名乗ります" >&2
    fi
  fi
  if [ -z "$SLACK_BOT" ] || [ -z "$SLACK_APP" ]; then
    echo "Keychain に Slack トークンがありません。Slack なしで起動します" >&2
  fi
  SENTRY_DSN="${SENTRY_DSN:-$(keychain amateagent-sentry-dsn)}"
  if [ -n "$SENTRY_DSN" ]; then
    export SENTRY_DSN
    export SENTRY_ENVIRONMENT="${SENTRY_ENVIRONMENT:-production}"
    SENTRY_RELEASE="${SENTRY_RELEASE:-$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null)}"
    [ -n "$SENTRY_RELEASE" ] && export SENTRY_RELEASE
  else
    echo "Keychain に amateagent-sentry-dsn がありません。エラー報告なしで起動します" >&2
  fi
  for pair in "amateagent-oauth:$CLAUDE_TOKEN" "amateagent-resend:$RESEND_KEY" "amateagent-qmrp:$QMRP_SECRET"; do
    if [ -z "${pair#*:}" ]; then
      echo "Keychain に ${pair%%:*} がありません" >&2
      return 78
    fi
  done

  slot_ready || return 78
  CORE_ENV=(-u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL -u CLAUDE_CODE_OAUTH_TOKEN
    ANTHROPIC_API_KEY="$CLAUDE_TOKEN"
    RESEND_API_KEY="$RESEND_KEY"
    OIDC_CLIENT_SECRET="$QMRP_SECRET"
    IDP_INVITE_CLIENT_SECRET="$IDP_INVITE_SECRET"
    IDP_CLIENT_ASSERTION_KEY="$IDP_ASSERTION_KEY"
    SLACK_BOT_TOKEN="$SLACK_BOT"
    SLACK_APP_TOKEN="$SLACK_APP"
    DEPLOYMENT_LAYER="${LAYER_SANDBOX}"
    ORG_BRAND_SELF_LABEL="$BRAND_SELF_LABEL"
    ORG_BRAND_MARK="$BRAND_MARK")
  pass_apns_key
  pass_openai_key
  prepare_db || return $?
  stop
  core_start=(npm start)
  prebuilt=0
  if adopt_prebuilt; then
    core_start=(node --env-file-if-exists=.env src/index.ts)
    prebuilt=1
  fi
  if foreign_holder; then
    echo "起動を中止します。ポートを解放してから再実行してください" >&2
    return 78
  fi

  if [ "$prebuilt" = 0 ]; then
    echo "web-ui をビルド中…" >&2
    if ! (cd plugins/web-ui && npm run build > "${LOGDIR}/web-ui-build.log" 2>&1); then
      echo "web-ui のビルドに失敗しました: ${LOGDIR}/web-ui-build.log" >&2
      return 78
    fi
  fi

  env "${CORE_ENV[@]}" $(core_env) "${core_start[@]}" > "${LOGDIR}/core.log" 2>&1 < /dev/null &
  record_pid core $!
  if ! await_port "$(port_of core)" /healthz "$CORE_READY_SECONDS"; then
    echo "core が ${CORE_READY_SECONDS} 秒たっても /healthz に答えません: ${LOGDIR}/core.log" >&2
    stop
    return 78
  fi
  awaited public

  case " $NAMES " in
    *" gbrain "*)
      (exec bash -c "$(gbrain_command)" > "${LOGDIR}/gbrain.log" 2>&1 < /dev/null) &
      record_pid gbrain $!
      awaited gbrain
      ;;
  esac

  echo "ログ: ${LOGDIR}"
}

supervise() {
  trap 'stop; exit 143' TERM
  start_all
  rc=$?
  if [ "$rc" -eq 78 ]; then
    echo "設定の問題で起動できません。原因を直してから up してください" >&2
    return 0
  fi
  [ "$rc" -eq 0 ] || return "$rc"
  report
  echo "→ http://127.0.0.1:$(port_of public)/"
  while :; do
    for n in $NAMES; do
      pid="$(pid_of "$n")"
      if [ -z "$pid" ]; then
        echo "${n} の PID が記録されていません。ジョブを終了します" >&2
        return 1
      fi
      if ! alive "$pid"; then
        echo "${n} (pid ${pid}) が停止しました。ジョブを終了します" >&2
        return 1
      fi
    done
    sleep 5
  done
}

job_loaded() { launchctl print "$JOB" > /dev/null 2>&1; }
unloaded() { ! job_loaded; }
bootstrapped() { launchctl bootstrap "$DOMAIN" "$PLIST" 2> /dev/null; }

up() {
  if [ ! -f "$PLIST" ]; then
    echo "LaunchAgent ${LABEL} が未設置です。install で作成してください" >&2
    echo "監視なしで起動します（入れ替えの番も置きません）" >&2
    start_all || return $?
    report
    echo "→ http://127.0.0.1:$(port_of public)/"
    return 0
  fi
  launchctl enable "$JOB"
  if job_loaded; then
    launchctl kickstart -k "$JOB" || return 1
  else
    awaited_for "$REAP_BUDGET_SECONDS" bootstrapped
    job_loaded || { echo "launchd ジョブを登録できませんでした" >&2; return 1; }
  fi
  if [ -z "$SLOT" ] && [ -f "$CANARY_PLIST" ] && ! canary_loaded; then
    launchctl bootstrap "$DOMAIN" "$CANARY_PLIST" 2>&1 | sed 's/^/  /'
    canary_loaded || echo "入れ替えの番を起こせませんでした: ${CANARY_LABEL}" >&2
  fi
  if await_port "$(port_of public)" / "$BOOT_BUDGET_SECONDS"; then
    echo "launchd ジョブが稼働しています（監視あり）"
    report
    return 0
  fi
  echo "ジョブは登録されましたがサービスが応答しません: ${LOGDIR}" >&2
  return 1
}

xml_escape() { printf '%s' "${1-}" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'; }

plist_ok() {
  plutil -lint "$1" > /dev/null 2>&1 && return 0
  echo "✗ plist が壊れています。**登録しません**: $1" >&2
  plutil -lint "$1" >&2
  return 1
}

install_agent() {
  record_slot || return 1
  BRAND_PLIST="<key>ORG_BRAND_SELF_LABEL</key><string>$(xml_escape "${BRAND_SELF_LABEL}")</string><key>ORG_BRAND_MARK</key><string>$(xml_escape "${BRAND_MARK}")</string>"
  local gbrain_plist="<key>GBRAIN_ROOT</key><string>$(xml_escape "${GBRAIN_ROOT}")</string><key>GBRAIN_SOURCE_ID</key><string>$(xml_escape "${GBRAIN_SOURCE_ID}")</string>"
  local tmp="${PLIST}.new"
  cat > "$tmp" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$(xml_escape "${LABEL}")</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>-lc</string>
    <string>ready_deadline=\$(( \$(date +%s) + ${PG_READY_SECONDS} )); while [ "\$(date +%s)" -lt "\$ready_deadline" ]; do /opt/homebrew/opt/postgresql@17/bin/pg_isready -q &amp;&amp; /usr/bin/perl -e &apos;alarm shift; exec @ARGV&apos; ${PROBE_SECONDS} docker info &gt; /dev/null 2&gt;&amp;1 &amp;&amp; break; sleep 2; done; exec ./deploy/layers/amate/start-all.sh supervise</string>
  </array>
  <key>WorkingDirectory</key><string>$(xml_escape "${ROOT}")</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/opt/homebrew/bin:/opt/homebrew/sbin:/usr/bin:/bin:/usr/sbin:/sbin</string>${gbrain_plist}${BRAND_PLIST}</dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ExitTimeOut</key><integer>${JOB_EXIT_SECONDS}</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$(xml_escape "${LOGDIR}")/launchd.log</string>
  <key>StandardErrorPath</key><string>$(xml_escape "${LOGDIR}")/launchd.log</string>
</dict>
</plist>
PLIST
  plist_ok "$tmp" || { rm -f "$tmp"; return 1; }
  mv "$tmp" "$PLIST"
  echo "${PLIST} を作成しました（${ROOT} 専用）"
  if [ -n "$SLOT" ]; then
    launchctl bootout "$CANARY_JOB" 2> /dev/null
    rm -f "$CANARY_PLIST"
    echo "置き場 ${SLOT} の木には入れ替えの番を置きません。番は入口と一緒に install-front で置きます"
    return 0
  fi
  install_canary
}

record_slot() {
  if [ -z "$SLOT" ]; then
    rm -f "$SLOT_FILE"
    return 0
  fi
  slot_ready || return 1
  mkdir -p "$(dirname "$SLOT_FILE")" && printf '%s\n%s\n' "$SLOT" "$DATA_DIR_OF_SLOT" > "$SLOT_FILE"
}

canary_loaded() { launchctl print "$CANARY_JOB" > /dev/null 2>&1; }

interval_ok() {
  case "$CANARY_INTERVAL" in
    '' | *[!0-9]*)
      echo "間隔は秒の整数で渡してください: MYQM_CANARY_INTERVAL=${CANARY_INTERVAL}" >&2
      return 1
      ;;
  esac
  if [ "$((10#$CANARY_INTERVAL))" -lt 1 ]; then
    echo "間隔に 0 は置けません。launchd は「無効」ではなく「終わるたびに即もう一度」と読みます" >&2
    return 1
  fi
}

install_canary() {
  if [ ! -x "$CANARY_SH" ]; then
    echo "canary.sh が無いので入れ替えの番は作りません: ${CANARY_SH}" >&2
    return 0
  fi
  if [ ! -d "$RATCHET_STATE" ]; then
    echo "共有の状態置き場がありません: ${RATCHET_STATE}" >&2
    echo "門はこの置き場を見て、重なった変異走行を検出します。作ってから install してください" >&2
    return 1
  fi
  interval_ok || return 1
  local tmp="${CANARY_PLIST}.new"
  cat > "$tmp" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$(xml_escape "${CANARY_LABEL}")</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>-lc</string>
    <string>exec "$(xml_escape "${CANARY_SH}")" --watch</string>
  </array>
  <key>WorkingDirectory</key><string>$(xml_escape "${ROOT}")</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/opt/homebrew/bin:/opt/homebrew/sbin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>MYQM_DIR</key><string>$(xml_escape "${ROOT}")</string>
    <key>MYQM_LABEL</key><string>$(xml_escape "${LABEL}")</string>
    <key>MYQM_GATE_ALLOW</key><string>$(xml_escape "${MYQM_GATE_ALLOW:-there is no merge to judge}")</string>${CANARY_SLOT_PLIST:-}
    <key>RATCHET_STATE_DIR</key><string>$(xml_escape "${RATCHET_STATE}")</string>
  </dict>
  <key>StartInterval</key><integer>${CANARY_INTERVAL}</integer>
  <key>ExitTimeOut</key><integer>$(( JOB_EXIT_SECONDS * 2 ))</integer>
  <key>RunAtLoad</key><false/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$(xml_escape "${LOGDIR}")/canary.log</string>
  <key>StandardErrorPath</key><string>$(xml_escape "${LOGDIR}")/canary.log</string>
</dict>
</plist>
PLIST
  plist_ok "$tmp" || { rm -f "$tmp"; return 1; }
  mv "$tmp" "$CANARY_PLIST"
  launchctl bootout "$CANARY_JOB" 2> /dev/null
  launchctl bootstrap "$DOMAIN" "$CANARY_PLIST" 2>&1 | sed 's/^/  /'
  if ! canary_loaded; then
    echo "✗ **番を登録できませんでした**: ${CANARY_LABEL}" >&2
    echo "  launchctl bootstrap が通っていません。入れ替えの番は動きません" >&2
    return 1
  fi
  echo "${CANARY_PLIST} を作成しました（${CANARY_INTERVAL} 秒ごとに本線を見る）"
  echo "  入れ替えの記録: ${LOGDIR}/canary.log"
}

down() {
  [ -z "$SLOT" ] && launchctl bootout "$CANARY_JOB" 2> /dev/null
  launchctl bootout "$JOB" 2> /dev/null
  awaited_for "$JOB_EXIT_SECONDS" unloaded
  stop
  if [ -n "$SLOT" ]; then
    launchctl disable "$JOB"
    echo "置き場 ${SLOT} を止めました。次のログインでも起きません（up で戻ります）"
    return 0
  fi
  echo "停止しました。up で監視ごと再開します"
}

front_target() { sed -n 1p "${FRONT_STATE}/target" 2>/dev/null; }

front_point() {
  case "${1:-}" in
    '' | *[!0-9]* | 0*) echo "入口の向け先は口の番号で渡してください: '${1:-}'" >&2; return 1 ;;
  esac
  [ "${#1}" -le 5 ] && [ "$1" -le 65535 ] || { echo "入口の向け先は 1〜65535 の口です: '${1}'" >&2; return 1; }
  mkdir -p "$FRONT_STATE" || return 1
  printf '%s\n' "$1" > "${FRONT_STATE}/target.new" && mv "${FRONT_STATE}/target.new" "${FRONT_STATE}/target"
}

machine_job() {
  local label="$1" command="$2" log="$3" plist="${HOME}/Library/LaunchAgents/$1.plist" tmp
  mkdir -p "$FRONT_LOGDIR" || return 1
  tmp="${plist}.new"
  cat > "$tmp" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$(xml_escape "${label}")</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>-lc</string>
    <string>$(xml_escape "${command}")</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/opt/homebrew/bin:/opt/homebrew/sbin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$(xml_escape "${FRONT_LOGDIR}/${log}")</string>
  <key>StandardErrorPath</key><string>$(xml_escape "${FRONT_LOGDIR}/${log}")</string>
</dict>
</plist>
PLIST
  plist_ok "$tmp" || { rm -f "$tmp"; return 1; }
  mv "$tmp" "$plist"
  launchctl bootout "${DOMAIN}/${label}" 2> /dev/null
  launchctl bootstrap "$DOMAIN" "$plist" 2>&1 | sed 's/^/  /'
  launchctl print "${DOMAIN}/${label}" > /dev/null 2>&1 || { echo "✗ job を登録できませんでした: ${label}" >&2; return 1; }
  echo "${plist} を作成しました"
}

install_front() {
  local dirs="${MYQM_SLOT_DIRS:-}" dir count=0 port
  for dir in $dirs; do
    [ -f "${dir}/.generated/slot" ] || { echo "置き場として install されていない木です: ${dir}" >&2; return 1; }
    count=$(( count + 1 ))
  done
  [ "$count" = 2 ] || { echo "MYQM_SLOT_DIRS に置き場の木を 2 つ渡してください: '${dirs}'" >&2; return 1; }
  [ -n "$(front_target)" ] || { echo "入口の向け先がまだありません。front-point で先に向けてください" >&2; return 1; }
  port="$(SLOT=""; port_of public)"
  [ "$OS" = Linux ] && { install_front_unit "$dirs" "$port"; return $?; }
  machine_job "$FRONT_LABEL" "exec node \"${ROOT}/deploy/layers/amate/front.ts\" ${port} \"${FRONT_STATE}/target\" ${BOOT_BUDGET_SECONDS}" front.log || return 1
  if gbrain_present; then
    machine_job "$GBRAIN_LABEL" "$(gbrain_command)" gbrain.log || return 1
  fi
  CANARY_LABEL="co.amate.myqm-canary.front"
  CANARY_JOB="${DOMAIN}/${CANARY_LABEL}"
  CANARY_PLIST="${HOME}/Library/LaunchAgents/${CANARY_LABEL}.plist"
  CANARY_SLOT_PLIST="
    <key>MYQM_SLOT_DIRS</key><string>$(xml_escape "${dirs}")</string>"
  install_canary
}

as_root() {
  [ "$(id -u)" = 0 ] && return 0
  echo "systemd の unit は root が書きます。sudo で打ってください" >&2
  return 1
}

tree_owner() { ls -ld "$ROOT" | awk '{print $3}'; }

write_unit() {
  local path="${UNIT_DIR}/$1"
  mkdir -p "$UNIT_DIR" && cat > "${path}.new" && mv "${path}.new" "$path" ||
    { echo "✗ unit を書けませんでした: ${path}" >&2; rm -f "${path}.new"; return 1; }
  echo "${path} を作成しました"
}

install_unit() {
  local owner
  as_root || return 1
  [ -n "$SLOT" ] || { echo "Linux では置き場 (MYQM_SLOT=a|b) として install します" >&2; return 1; }
  [ "$(basename "$ROOT")" = "tree-${SLOT}" ] ||
    { echo "置き場 ${SLOT} の木は $(dirname "$ROOT")/tree-${SLOT} に置きます: ${ROOT}" >&2; return 1; }
  LABEL="amate@${SLOT}.service"
  DOWN_MARK="${XDG_STATE_HOME}/amate-down-${SLOT}"
  record_slot || return 1
  owner="$(tree_owner)"
  mkdir -p "$XDG_STATE_HOME" || return 1
  systemctl is-active --quiet "$LABEL" || touch "$DOWN_MARK"
  chown "${owner}:" "$XDG_STATE_HOME" "$(dirname "$SLOT_FILE")" "$SLOT_FILE" "$LOGDIR" "$RUNDIR" || return 1
  [ -f "$DOWN_MARK" ] && { chown "${owner}:" "$DOWN_MARK" || return 1; }
  write_unit amate@.service <<UNIT || return 1
[Unit]
Description=AMATE core (slot %i)
Wants=network-online.target
After=network-online.target postgresql.service docker.service
ConditionPathExists=!${XDG_STATE_HOME}/amate-down-%i

[Service]
User=${owner}
WorkingDirectory=$(dirname "$ROOT")/tree-%i
EnvironmentFile=-/etc/amate/env
Environment="ORG_BRAND_SELF_LABEL=${BRAND_SELF_LABEL}" "ORG_BRAND_MARK=${BRAND_MARK}" "XDG_STATE_HOME=${XDG_STATE_HOME}"
LoadCredential=amate:/etc/amate/secrets
TimeoutStartSec=$(( PG_READY_SECONDS + PROBE_SECONDS + 10 ))
ExecStartPre=-/usr/bin/timeout ${PG_READY_SECONDS} /bin/sh -c 'until pg_isready -q && timeout ${PROBE_SECONDS} docker info > /dev/null 2>&1; do sleep 2; done'
ExecStart=/bin/bash ./deploy/layers/amate/start-all.sh supervise
Restart=on-failure
KillMode=mixed
TimeoutStopSec=${JOB_EXIT_SECONDS}

[Install]
WantedBy=multi-user.target
UNIT
  mkdir -p "$POLKIT_DIR" && cat > "${POLKIT_DIR}/50-amate.rules" <<RULES || return 1
polkit.addRule(function (action, subject) {
  if (action.id === "org.freedesktop.systemd1.manage-units" && subject.user === "${owner}" &&
      ["amate@a.service", "amate@b.service"].indexOf(action.lookup("unit")) >= 0) {
    return polkit.Result.YES;
  }
});
RULES
  systemctl daemon-reload && systemctl enable "$LABEL" || { echo "✗ systemd に ${LABEL} を登録できませんでした" >&2; return 1; }
  echo "置き場 ${SLOT} を ${LABEL} として登録しました（${owner} が動かす）。up で起こします"
}

restart_unit() {
  [ ! -f "$DOWN_MARK" ] || { echo "置き場 ${SLOT} は down で止めてあります。戻すなら up を打ってください" >&2; return 1; }
  systemctl restart "$LABEL"
}

up_unit() {
  if [ ! -f "$PLIST" ] || [ -z "$SLOT" ]; then
    echo "systemd の unit amate@.service が未設置です。sudo で install してください" >&2
    echo "監視なしで起動します（入れ替えの番も置きません）" >&2
    start_all || return $?
    report
    echo "→ http://127.0.0.1:$(port_of public)/"
    return 0
  fi
  rm -f "$DOWN_MARK"
  restart_unit || return 1
  if await_port "$(port_of public)" / "$BOOT_BUDGET_SECONDS"; then
    echo "systemd の ${LABEL} が稼働しています（監視あり）"
    report
    return 0
  fi
  echo "unit は起きましたがサービスが応答しません: journalctl -u ${LABEL}" >&2
  return 1
}

down_unit() {
  if [ -n "$SLOT" ]; then
    touch "$DOWN_MARK"
    systemctl stop "$LABEL"
  fi
  stop
  echo "置き場 ${SLOT:-なし} を止めました。次の起動でも起きません（up で戻ります）"
}

install_front_unit() {
  local dirs="$1" port="$2" owner
  as_root || return 1
  interval_ok || return 1
  owner="$(tree_owner)"
  chown -R "${owner}:" "$XDG_STATE_HOME" || return 1
  write_unit amate-front.service <<UNIT || return 1
[Unit]
Description=AMATE front door
Wants=network-online.target
After=network-online.target

[Service]
User=${owner}
ExecStart=/usr/bin/env node ${ROOT}/deploy/layers/amate/front.ts ${port} ${FRONT_STATE}/target ${BOOT_BUDGET_SECONDS}
Restart=always

[Install]
WantedBy=multi-user.target
UNIT
  write_unit amate-canary.service <<UNIT || return 1
[Unit]
Description=AMATE canary

[Service]
Type=oneshot
User=${owner}
WorkingDirectory=${ROOT}
Environment="MYQM_DIR=${ROOT}" "MYQM_LABEL=${LABEL}" "MYQM_SLOT_DIRS=${dirs}" "MYQM_GATE_SCOPE=branch" "XDG_STATE_HOME=${XDG_STATE_HOME}" "MYQM_PSQL=/usr/bin/psql"
ExecStart=${CANARY_SH} --watch
TimeoutStartSec=infinity
TimeoutStopSec=$(( JOB_EXIT_SECONDS * 2 ))
UNIT
  write_unit amate-canary.timer <<UNIT || return 1
[Unit]
Description=AMATE canary every ${CANARY_INTERVAL} seconds

[Timer]
OnBootSec=${CANARY_INTERVAL}
OnUnitInactiveSec=${CANARY_INTERVAL}

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload &&
    systemctl enable amate-front.service amate-canary.timer &&
    systemctl restart amate-front.service amate-canary.timer ||
    { echo "✗ 入口と番を systemd に登録できませんでした" >&2; return 1; }
  echo "入口 amate-front.service（${port}）と番 amate-canary.timer（${CANARY_INTERVAL} 秒ごと）を登録しました"
}

front_hold() { mkdir -p "$FRONT_STATE" && : > "${FRONT_STATE}/hold"; }

case "${1:-up}" in
  up) if [ "$OS" = Linux ]; then up_unit; else up; fi ;;
  supervise) supervise ;;
  install)
    SLOT="${MYQM_SLOT:-$SLOT}"
    DATA_DIR_OF_SLOT="${MYQM_DATA_DIR:-$DATA_DIR_OF_SLOT}"
    case "$SLOT" in
      '' | a | b) ;;
      none) SLOT="" ;;
      *) echo "MYQM_SLOT は a か b（置き場をやめるときは none）です: '${SLOT}'" >&2; exit 2 ;;
    esac
    if [ "$OS" = Linux ]; then install_unit; else install_agent; fi ;;
  install-canary)
    [ "$OS" = Linux ] && { echo "Linux では番を install-front が置きます" >&2; exit 2; }
    install_canary ;;
  down) if [ "$OS" = Linux ]; then down_unit; else down; fi ;;
  status) report ;;
  port) port_of "${2:-}" ;;
  label) echo "$LABEL" ;;
  deployment) deployment_of ;;
  front-port) (SLOT=""; port_of public) ;;
  budget)
    case "${2:-}" in
      drain) echo "$SWAP_DRAIN_SECONDS" ;;
      *) echo "budget は drain です: '${2:-}'" >&2; exit 2 ;;
    esac ;;
  running) if [ "$OS" = Linux ]; then systemctl is-active --quiet "$LABEL"; else job_loaded; fi ;;
  front-target) front_target ;;
  front-point) front_point "${2:-}" ;;
  front-hold) front_hold ;;
  front-release) rm -f "${FRONT_STATE}/hold" ;;
  restart)
    [ "$OS" = Linux ] || { echo "restart は Linux の置き場だけで使います" >&2; exit 2; }
    restart_unit
    ;;
  install-front) install_front ;;
  *)
    echo "usage: $(basename "$0") [up|down|status|install|install-canary|install-front|supervise|port <面>|label|deployment|front-port|front-target|front-point <口>|front-hold|front-release|restart|budget drain|running]" >&2
    exit 2
    ;;
esac
