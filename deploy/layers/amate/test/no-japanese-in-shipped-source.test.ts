import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./route-tables.ts";
import { JAPANESE } from "./japanese.ts";

const SURFACES = ["src", "plugins/auth", "plugins/chassis", "plugins/portal", "plugins/web-ui"];
const CATALOGS = new Set(["plugins/web-ui/src/admin/i18n.ts"]);

function shippedOutsideCatalogs(path: string): boolean {
  return (
    /\.(ts|tsx|js|mjs|html|css)$/.test(path) &&
    !/(^|\/)test\//.test(path) &&
    !/i18n-ja\.ts$/.test(path) &&
    !CATALOGS.has(path)
  );
}

function japaneseLines(): string[] {
  const paths = execFileSync("git", ["ls-files", "-z", "--", ...SURFACES], {
    cwd: REPO,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\0")
    .filter((path) => /\.(ts|tsx|js|mjs|html|css)$/.test(path));
  return paths.flatMap((path) =>
    readFileSync(join(REPO, path), "utf8")
      .split("\n")
      .flatMap((line, i) => (JAPANESE.test(line) ? [`${path}:${i + 1}:${line}`] : [])),
  );
}

test("the filter keeps a source file and drops catalogs, tests and documents", () => {
  assert.deepEqual(
    [
      "plugins/portal/src/index.ts",
      "plugins/portal/src/i18n-ja.ts",
      "plugins/portal/test/page.test.ts",
      "plugins/web-ui/src/admin/i18n.ts",
      "plugins/web-ui/src/notes.md",
      "src/util/i18n-ja.ts",
      "plugins/web-ui/src/shell.ts",
    ].filter(shippedOutsideCatalogs),
    ["plugins/portal/src/index.ts", "plugins/web-ui/src/shell.ts"],
  );
});

test("shipped source writes English and leaves Japanese to the catalogs, so a reader whose language is not Japanese never meets a screen only in Japanese", () => {
  const lines = japaneseLines();
  const files = new Set(lines.map((line) => line.slice(0, line.indexOf(":"))));
  assert.ok(
    [...files].some((path) => /i18n-ja\.ts$/.test(path)),
    "the search found no Japanese even in the catalogs, so the search itself is broken",
  );
  assert.deepEqual(
    lines.filter((line) => shippedOutsideCatalogs(line.slice(0, line.indexOf(":")))),
    [],
  );
});
