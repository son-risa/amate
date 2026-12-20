#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
origin="$(git remote get-url origin)"
owner="$(basename "$(dirname "${origin/://}")")"
rm -rf .generated/req-tools
git clone -q --depth 1 "https://github.com/$owner/req-tools" .generated/req-tools
printf 'req-tools %s\n' "$(git -C .generated/req-tools rev-parse --short HEAD)"
