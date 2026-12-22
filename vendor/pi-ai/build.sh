#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
curl -fsSL -o "$work/stock.tgz" https://registry.npmjs.org/@earendil-works/pi-ai/-/pi-ai-0.82.0.tgz
echo "761e2492dab7bf5601143d005b9f82ec9000338d02d06f737b6574e057fd61c3  $work/stock.tgz" | sha256sum -c -
tar xzf "$work/stock.tgz" -C "$work"
git -C "$work/package" apply -p1 "$here/provider-error.patch"
git -C "$work/package" apply -p1 "$here/served-tier.patch"
git -C "$work/package" apply -p1 "$here/fetch-option.patch"
git -C "$work/package" apply -p1 "$here/input-transformations.patch"
git -C "$work/package" apply -p1 "$here/openrouter-cost.patch"
git -C "$work/package" apply -p1 "$here/anthropic-cc2280.patch"
npm pack --silent "$work/package" --pack-destination "$work" >/dev/null
out="$here/../../deploy/layers/amate/vendor/earendil-works-pi-ai-0.82.0-qm.7-amate.1.tgz"
mv "$work/earendil-works-pi-ai-0.82.0.tgz" "$out"
sha256sum "$out"
