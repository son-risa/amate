import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inheritedEnv } from "./fixture.ts";

const SCRIPT = resolve(import.meta.dirname, "../../../../site/page-sources.ts");

test("a public page is named with the files that changed since it was read, until it is read again", () => {
  const root = mkdtempSync(join(tmpdir(), "page-sources-"));
  const put = (file: string, text: string) => writeFileSync(join(root, file), text);
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [join(root, "site/page-sources.ts"), ...args], {
      encoding: "utf8",
      env: inheritedEnv(),
    });
  try {
    mkdirSync(join(root, "site"));
    cpSync(SCRIPT, join(root, "site/page-sources.ts"));
    put("a.md", "based on `0123456789abcdef0123456789abcdef01234567`\n");
    put("b.md", "one\n");
    put("c.md", "one\n");
    put(
      "site/doc-sources.json",
      JSON.stringify({ pages: { first: { "a.md": "", "b.md": "" }, second: { "a.md": "", "c.md": "" } } }),
    );
    assert.equal(run("read", "first", "second").status, 0);
    put("a.md", "based on `89abcdef0123456789abcdef0123456789abcdef`\n");
    assert.equal(run().status, 0, "a new upstream commit is not a change");
    put("b.md", "two\n");
    const stale = run();
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /^first: .*: b\.md$/m);
    assert.doesNotMatch(stale.stderr, /^second:/m);
    put("c.md", "two\n");
    assert.equal(run("read", "first").status, 0);
    assert.match(run().stderr, /^second: .*: c\.md$/m);
    assert.equal(run("read", "second").status, 0);
    assert.equal(run().status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
