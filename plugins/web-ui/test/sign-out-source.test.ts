import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const shell = readFileSync(new URL("../src/shell.ts", import.meta.url), "utf8");

test("a sign-out response that is not JSON still counts as signed out", () => {
  assert.match(
    shell,
    /await r\.json\(\)\.catch\(\(\) => \(\{\}\)\)/,
    "an unparsable body must not turn a successful sign-out into a failure and skip the IdP redirect",
  );
});
