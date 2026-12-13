#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

BASE_TAG="qm-sandbox-base:dev"
LOCAL_TAG="${LOCAL_SANDBOX_IMAGE:-qm-sandbox-local:latest}"
PLATFORM="${LOCAL_SANDBOX_PLATFORM:-linux/amd64}"
DOCKER="${LOCAL_SANDBOX_DOCKER_BIN:-docker}"
TARGETARCH="${PLATFORM##*/}"
BROWSER_ENGINE="${INSTALL_BROWSER_ENGINE:-0}"

if [[ "${PLATFORM}" != "linux/amd64" ]]; then
  echo "==> ${PLATFORM} image is for running sandboxes on this machine only" >&2
  echo "    Fly and AWS run amd64; do not push this image to a registry they pull from." >&2
fi

FINGERPRINT="$(node --input-type=module -e '
const { computeSandboxImageFingerprint } = await import("./src/sandbox/local-sandbox.ts");
const fp = await computeSandboxImageFingerprint(process.cwd());
if (!fp) { console.error("cannot compute sandbox image fingerprint (missing sources)"); process.exit(1); }
console.log(fp);
')"

if [[ -n "${FLY_SANDBOX_APP_NAME:-}" ]] && command -v flyctl >/dev/null 2>&1 &&
  [[ "${PLATFORM}" == "linux/amd64" ]]; then
  BASE_REF="registry.fly.io/${FLY_SANDBOX_APP_NAME}:dev"
  echo "==> building ${BASE_REF} from fly/Dockerfile on Fly's remote amd64 builder"
  flyctl deploy --build-only --push --remote-only --image-label dev \
    --build-arg "INSTALL_BROWSER_ENGINE=${BROWSER_ENGINE}" \
    --app "${FLY_SANDBOX_APP_NAME}" -c fly/fly.toml --dockerfile fly/Dockerfile . --yes
  flyctl auth docker
  "${DOCKER}" pull --platform "${PLATFORM}" "${BASE_REF}"
  "${DOCKER}" tag "${BASE_REF}" "${BASE_TAG}"
else
  if [[ -n "${FLY_SANDBOX_APP_NAME:-}" ]] && [[ "${PLATFORM}" != "linux/amd64" ]]; then
    echo "==> skipping Fly's remote builder: it produces amd64 only" >&2
  fi
  echo "==> building ${BASE_TAG} from fly/Dockerfile (${PLATFORM})"
  "${DOCKER}" build --platform "${PLATFORM}" --build-arg "TARGETARCH=${TARGETARCH}" \
    --build-arg "INSTALL_BROWSER_ENGINE=${BROWSER_ENGINE}" \
    -f fly/Dockerfile -t "${BASE_TAG}" .
fi

echo "==> building ${LOCAL_TAG} from local/Dockerfile (fingerprint ${FINGERPRINT})"
"${DOCKER}" build --platform "${PLATFORM}" -f local/Dockerfile --build-arg "BASE=${BASE_TAG}" \
  --label "qm.sandbox-fingerprint=${FINGERPRINT}" \
  -t "${LOCAL_TAG}" .

echo "==> done: ${LOCAL_TAG}"
