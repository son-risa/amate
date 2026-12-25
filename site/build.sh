#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
node page-sources.ts

export SITE_URL="${SITE_URL:-https://docs.amate.ai/amate/}"
export SITE_URL_JA="${SITE_URL%/}/ja/"

rm -rf public .build
mkdir -p .build
cp -R en ja .build/
node requirements/build.ts docs .build/ja/amate

zensical build --strict -f mkdocs.en.yml
zensical build --strict -f mkdocs.ja.yml

node requirements/build.ts page public/requirements

python3 - <<'PY'
import hashlib, pathlib
pub = pathlib.Path("public")
v = hashlib.sha256((pub / "assets/site.css").read_bytes()).hexdigest()[:10]
n = 0
for page in pub.rglob("*.html"):
    text = page.read_text(encoding="utf-8")
    new = text.replace('assets/site.css"', f'assets/site.css?v={v}"')
    if new != text:
        page.write_text(new, encoding="utf-8")
        n += 1
if n == 0:
    raise SystemExit("no page links assets/site.css")
print(f"site.css?v={v} in {n} pages")
PY
rm -rf .build
