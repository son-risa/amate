import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const CHASSIS = "plugins/chassis/src/env.ts";

const GATES = ["plugins/portal/src/index.ts", "plugins/auth/src/index.ts"];

const CHASSIS_ANSWERS = [
  "CORE_API_URL",
  "CORE_ORG_ID",
  "CORE_SIGNING_SECRET",
  "PORTAL_IDENTITY_SECRET",
  "isMissingOrPlaceholder",
  "nodeEnvIsProduction",
];

const EXEMPT_EXACTLY = 366;

function withSigningSecret(): () => void {
  const saved = process.env.CORE_SIGNING_SECRET;
  if (!saved?.trim()) process.env.CORE_SIGNING_SECRET = "a".repeat(48);
  return () => {
    if (saved === undefined) delete process.env.CORE_SIGNING_SECRET;
    else process.env.CORE_SIGNING_SECRET = saved;
  };
}

function read(name: string): string {
  return readFileSync(resolve(ROOT, name), "utf8");
}

function pluginSources(): string[] {
  const listed = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "plugins"],
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  )
    .split("\0")
    .filter((name) => /^plugins\/.*\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(name) && existsSync(resolve(ROOT, name)));
  for (const required of [CHASSIS, ...GATES]) {
    assert.ok(listed.includes(required), `${required} fell out of the list this test walks`);
  }
  return listed;
}

test("NODE_ENV is spelled in one plugin file, so no gate can drift from the polarity it needs", () => {
  let exempted = 0;
  for (const name of pluginSources()) {
    if (name === CHASSIS || /^plugins\/[^/]+\/test\/.*\.test\.ts$/.test(name)) {
      exempted += 1;
      continue;
    }
    assert.doesNotMatch(read(name), /NODE_ENV/, `${name}: call nodeEnvIsProduction() instead of naming NODE_ENV`);
  }
  assert.equal(
    exempted,
    EXEMPT_EXACTLY,
    `${exempted} plugin files were exempted, not ${EXEMPT_EXACTLY}. Deleting or moving a source never moves this number. It moves for exactly two reasons: someone added or removed a plugin test file (bump it), or the exemption pattern itself widened (do not bump it)`,
  );
});

test("the chassis answers exactly these questions, so a third polarity cannot be exported in", async () => {
  const restoreSecret = withSigningSecret();
  try {
    const module = await import("../plugins/chassis/src/env.ts");
    assert.deepEqual(
      Object.keys(module).sort(),
      [...CHASSIS_ANSWERS].sort(),
      "a predicate built out of the two here keeps the NODE_ENV spelling count at two while answering with a third polarity",
    );
  } finally {
    restoreSecret();
  }
});

test("the chassis spells NODE_ENV exactly once, in its one predicate", () => {
  assert.equal(
    read(CHASSIS).match(/NODE_ENV/g)?.length,
    1,
    "a second reader here is a second polarity — put the whole gate here and add it to the list above",
  );
});

test("each gate reads NODE_ENV through nodeEnvIsProduction", () => {
  for (const name of GATES)
    assert.match(read(name), /\bnodeEnvIsProduction\(/, `${name} must read NODE_ENV through nodeEnvIsProduction()`);
});

test("nodeEnvIsProduction answers with the polarity its name promises", async () => {
  const restoreSecret = withSigningSecret();
  const { nodeEnvIsProduction } = await import("../plugins/chassis/src/env.ts");
  const saved = process.env.NODE_ENV;
  const cases: Array<[string, boolean]> = [
    ["production", true],
    ["production\n", true],
    [" production ", true],
    ["\tproduction\t", true],
    ["productionx", false],
    ["prod", false],
    ["Production", false],
    ["PRODUCTION", false],
    ["test", false],
    ["", false],
  ];
  try {
    for (const [spelling, production] of cases) {
      process.env.NODE_ENV = spelling;
      assert.equal(nodeEnvIsProduction(), production, `production for ${JSON.stringify(spelling)}`);
    }
    delete process.env.NODE_ENV;
    assert.equal(nodeEnvIsProduction(), false, "an unset NODE_ENV is not production");
  } finally {
    if (saved === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = saved;
    restoreSecret();
  }
});
