import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unacceptedAdvisories } from "../scripts/audit-lockfiles.ts";

const zod = {
  name: "zod",
  severity: "high",
  range: "<4.6.6",
  url: "https://github.com/advisories/GHSA-mrhx-c7xc-m3w5",
};

const report = {
  vulnerabilities: {
    "@lmstudio/sdk": { via: ["zod"] },
    zod: { via: [zod], fixAvailable: false },
    tmp: {
      via: [{ name: "tmp", severity: "low", range: "<0.2.4", url: "https://github.com/advisories/GHSA-low" }],
    },
  },
};

test("moderate or worse advisories fail unless accepted for that lockfile", () => {
  assert.deepEqual(unacceptedAdvisories(report), [`zod <4.6.6 high ${zod.url}`]);
  assert.deepEqual(unacceptedAdvisories(report, ["GHSA-mrhx-c7xc-m3w5"]), []);
});

test("an accepted advisory fails once a fix is available", () => {
  const fixed = { vulnerabilities: { zod: { via: [zod], fixAvailable: { name: "zod", version: "4.6.7" } } } };
  assert.deepEqual(unacceptedAdvisories(fixed, ["GHSA-mrhx-c7xc-m3w5"]), [
    "GHSA-mrhx-c7xc-m3w5 is accepted but now has a fix; upgrade and drop it from ACCEPTED_ADVISORIES",
  ]);
});

test("an accepted advisory that drops below moderate still fails once a fix is available", () => {
  const low = { vulnerabilities: { zod: { via: [{ ...zod, severity: "low" }], fixAvailable: true } } };
  assert.deepEqual(unacceptedAdvisories(low, ["GHSA-mrhx-c7xc-m3w5"]), [
    "GHSA-mrhx-c7xc-m3w5 is accepted but now has a fix; upgrade and drop it from ACCEPTED_ADVISORIES",
  ]);
});

test("an audit that could not run fails with npm's own message instead of passing empty", () => {
  assert.throws(
    () =>
      unacceptedAdvisories({
        message: "request to registry failed, reason: ECONNREFUSED",
        error: { summary: "", detail: "" },
      }),
    /ECONNREFUSED/,
  );
});

test("a report without a vulnerabilities list fails instead of passing as clean", () => {
  for (const vulnerabilities of [undefined, null, 1, true, "x", []])
    assert.throws(
      () => unacceptedAdvisories({ vulnerabilities } as Parameters<typeof unacceptedAdvisories>[0]),
      /no vulnerabilities list/,
    );
  assert.deepEqual(unacceptedAdvisories({ vulnerabilities: {} }), []);
});

test("CI audits every lockfile besides the root one", () => {
  const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    scripts: Record<string, string>;
  };
  assert.equal(packageJson.scripts["audit:lockfiles"], "node scripts/audit-lockfiles.ts");
  const workflow = readFileSync(new URL("../.github/workflows/cicd.yml", import.meta.url), "utf8");
  assert.match(workflow, /run: npm run audit:lockfiles/);
});
