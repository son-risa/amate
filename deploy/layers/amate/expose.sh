#!/usr/bin/env bash
set -uo pipefail

PORT="${PORT:-8082}"
CHECK_ONLY=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --check) CHECK_ONLY=1; shift ;;
    --port) PORT="${2:?--port needs a number}"; shift 2 ;;
    --help|-h)
      cat <<'USAGE'
expose.sh — put the tailnet in front of a local port, but only if that port asks for a sign-in.

  expose.sh                 probe port 8082, then `tailscale serve` it on 443
  expose.sh --port 9000     probe another port instead
  expose.sh --check         probe only; print the verdict and exit

A portal cannot tell that it is behind a proxy: every reverse proxy makes the
request arrive from loopback, which is the last condition its local-auth bypass
checks. So the refusal has to live on this side, in whatever puts the proxy
there. This script asks the target what it does with an unauthenticated request
and refuses to expose anything that answers with a session.
USAGE
      exit 0 ;;
    *) printf 'expose: unknown argument %s (try --help)\n' "$1" >&2; exit 2 ;;
  esac
done

HEADERS="$(mktemp "${TMPDIR:-/tmp}/expose-root.XXXXXX")"
LOGIN_HEADERS="$(mktemp "${TMPDIR:-/tmp}/expose-login.XXXXXX")"
cleanup() { rm -f "$HEADERS" "$LOGIN_HEADERS"; }
trap cleanup EXIT

probe() {
  curl -s -o /dev/null -D "$2" -w '%{http_code}' --max-time 5 \
    -H "Accept: $1" "http://127.0.0.1:${PORT}$3"
}

AS_BROWSER="$(probe 'text/html,application/xhtml+xml' "$HEADERS" /)"
AS_API="$(probe 'application/json' /dev/null /)"
probe 'text/html,application/xhtml+xml' "$LOGIN_HEADERS" /auth/login > /dev/null

handed_a_session() {
  grep -qiE '^set-cookie:[[:space:]]*portal_session=[^;[:space:]]' "$1"
}

HANDED_A_SESSION=no
handed_a_session "$HEADERS" && HANDED_A_SESSION=yes
SIGNS_IN_WITHOUT_ASKING=no
handed_a_session "$LOGIN_HEADERS" && SIGNS_IN_WITHOUT_ASKING=yes

refuse() {
  printf 'expose: refusing to put the tailnet in front of 127.0.0.1:%s.\n' "$PORT" >&2
  printf 'expose: it answered browser %s, API %s.\n' "$AS_BROWSER" "$AS_API" >&2
}

if [ "$AS_BROWSER" = "000" ] || [ "$AS_API" = "000" ]; then
  refuse
  printf 'expose: nothing answers there. A proxy outlives what it points at, so this\n' >&2
  printf '        would expose whatever takes the port next.\n' >&2
  exit 1
fi

browser_asks_for_signin() {
  [ "$AS_BROWSER" = "401" ] || [ "$AS_BROWSER" = "302" ] || [ "$AS_BROWSER" = "303" ] || [ "$AS_BROWSER" = "307" ]
}

if [ "$SIGNS_IN_WITHOUT_ASKING" = "yes" ]; then
  refuse
  printf 'expose: its /auth/login handed back a portal_session without asking anyone to sign\n' >&2
  printf '        in. That is PORTAL_LOCAL_AUTH_BYPASS, answered by the gate itself, so no\n' >&2
  printf '        surface behind it can disguise it.\n' >&2
  printf 'expose: set PUBLIC_WEB_URL in the root .env to the tailnet name and drop\n' >&2
  printf '        PORTAL_LOCAL_AUTH_BYPASS; start-all.sh passes neither, core reads both from .env.\n' >&2
  exit 1
fi

if [ "$HANDED_A_SESSION" = "yes" ]; then
  refuse
  printf 'expose: it set a portal_session cookie for a caller that never signed in. That is\n' >&2
  printf '        the danger itself, whatever status code came with it: PORTAL_PLAYGROUND mints\n' >&2
  printf '        a session for any browser, and the redirect that follows can look like a\n' >&2
  printf '        sign-in while the cookie is already issued.\n' >&2
  exit 1
fi

if ! browser_asks_for_signin || [ "$AS_API" != "401" ]; then
  refuse
  printf 'expose: safe means the browser probe redirects to a sign-in or refuses it (302/303/307/401)\n' >&2
  printf '        and the API probe refuses it (401). Anything else hands out a session, or\n' >&2
  printf '        would if it had one to give.\n' >&2
  printf 'expose: two causes answer this way. A core started with a localhost\n' >&2
  printf '        PUBLIC_WEB_URL — set it in the root .env to the tailnet name; start-all.sh\n' >&2
  printf '        does not pass it. Or PORTAL_PLAYGROUND, which mints a session for any\n' >&2
  printf '        browser: it answers 200 to the browser probe (429 when out of seats) while\n' >&2
  printf '        still answering 401 to the API one, so the API probe alone would miss it.\n' >&2
  printf 'expose: every reverse proxy makes the request arrive from loopback, which is the\n' >&2
  printf '        last condition the local-auth bypass checks, so a proxy in front of either\n' >&2
  printf '        signs in every visitor who can reach this machine.\n' >&2
  exit 1
fi

printf 'expose: 127.0.0.1:%s asks an unauthenticated caller to sign in (browser %s, API %s).\n' \
  "$PORT" "$AS_BROWSER" "$AS_API"
printf 'expose: safe to expose.\n'

[ "$CHECK_ONLY" = "1" ] && exit 0

command -v tailscale > /dev/null 2>&1 || { printf 'expose: tailscale is not on PATH\n' >&2; exit 1; }
cleanup
trap - EXIT
exec tailscale serve --bg --https=443 "http://127.0.0.1:${PORT}"
