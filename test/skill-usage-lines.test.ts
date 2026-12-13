import { test } from "node:test";
import assert from "node:assert/strict";
import {
  skillUsageLines,
  sourcesAtLimit,
  probeSource,
  collectSkillUsage,
  SKILL_USAGE_LIMIT,
  SKILL_USAGE_META_VERSION,
  SKILL_USAGE_STAMPED_FIELDS,
  SKILL_USAGE_GENERATED_FIELDS,
  SKILL_USAGE_GENERATED_VALID_FROM,
  SKILL_USE_DETECTOR,
} from "../src/skills/usage-log.ts";
import { auditRunId, type AuditEvent } from "../src/audit/audit-log.ts";
import { scopeId as makeScopeId } from "../src/types.ts";

const SCOPE = makeScopeId("personal", "U1");

function supply(resource: string, detail: Record<string, unknown>): AuditEvent {
  return {
    at: 1000,
    principalId: "U1",
    action: "skills.materialize",
    resource,
    scopeLabel: SCOPE,
    detail: JSON.stringify(detail),
  };
}

function use(skill: string, detail: Record<string, unknown>): AuditEvent {
  return {
    at: 1001,
    principalId: "U1",
    action: "skills.use",
    resource: skill,
    scopeLabel: SCOPE,
    detail: JSON.stringify(detail),
  };
}

function meta(lines: string[]): Record<string, unknown> {
  return JSON.parse(lines[0]!) as Record<string, unknown>;
}

function rows(lines: string[]): Record<string, unknown>[] {
  return lines.slice(1).map((l) => JSON.parse(l) as Record<string, unknown>);
}

test("the meta line declares its version so a reader can tell the format changed", () => {
  const lines = skillUsageLines([supply("alpha", { runId: "r1" })], [], []);
  assert.deepEqual(meta(lines), {
    record_type: "meta",
    meta_version: SKILL_USAGE_META_VERSION,
    stamped: [...SKILL_USAGE_STAMPED_FIELDS],
    generated: [...SKILL_USAGE_GENERATED_FIELDS],
    generated_valid_from: SKILL_USAGE_GENERATED_VALID_FROM,
    truncated: 0,
  });
});

test("every field a row can carry is classified as stamped or generated", () => {
  const supplies = [supply("alpha", { runId: "r1", sessionId: "s1", detector: SKILL_USE_DETECTOR })];
  const uses = [use("alpha", { runId: "r1", via: "exec" })];
  const emitted = Object.keys(rows(skillUsageLines(supplies, uses, []))[0]!);
  assert.equal(rows(skillUsageLines(supplies, uses, []))[0]!.session, "s1");
  const classified = new Set<string>([...SKILL_USAGE_STAMPED_FIELDS, ...SKILL_USAGE_GENERATED_FIELDS]);
  const unclassified = emitted.filter((f) => !classified.has(f));
  assert.deepEqual(
    unclassified,
    [],
    "a reader cuts stamped fields by the row's own time and generated fields by meta_version; an unclassified field has no rule and will be cut by the wrong one",
  );
  const both = [...SKILL_USAGE_STAMPED_FIELDS].filter((f) =>
    (SKILL_USAGE_GENERATED_FIELDS as readonly string[]).includes(f),
  );
  assert.deepEqual(both, [], "a field governed by both rules is governed by neither");

  const declaredButNeverEmitted = [...classified].filter((f) => !emitted.includes(f));
  assert.deepEqual(
    declaredButNeverEmitted,
    [],
    "a reader takes the declaration as the row vocabulary, so a field this row builder can never emit is a field the reader waits for forever",
  );
});

test("used is generated, not stamped — it is recomputed on every write of the log", () => {
  assert.ok(
    (SKILL_USAGE_GENERATED_FIELDS as readonly string[]).includes("used"),
    "used comes from the uses rows present when the log is written, so the row's own ts says nothing about it",
  );
  assert.ok(
    (SKILL_USAGE_STAMPED_FIELDS as readonly string[]).includes("via") &&
      (SKILL_USAGE_STAMPED_FIELDS as readonly string[]).includes("detector"),
    "via and detector are frozen into the audit row at write time, so the row's ts does govern them",
  );
});

test("truncated is a flag and at_limit names which inputs were cut", () => {
  const lines = skillUsageLines([supply("alpha", { runId: "r1" })], [], ["supplies", "uses"]);
  assert.deepEqual(meta(lines).truncated, 1);
  assert.deepEqual(meta(lines).at_limit, ["supplies", "uses"]);
});

test("a use row makes the supply used, whatever its via says", () => {
  const supplies = [supply("alpha,beta", { runId: "r1" })];
  const uses = [use("alpha", { runId: "r1", via: "teleport" }), use("beta", { runId: "r1" })];
  const out = rows(skillUsageLines(supplies, uses, []));
  assert.deepEqual(
    out.map((r) => [r.skill, r.used, r.via]),
    [
      ["alpha", true, undefined],
      ["beta", true, undefined],
    ],
    "via records the path and must never decide whether the skill was reached for",
  );
});

test("a supply with no use row is not used", () => {
  const out = rows(skillUsageLines([supply("alpha", { runId: "r1" })], [], []));
  assert.deepEqual(
    out.map((r) => [r.skill, r.used]),
    [["alpha", false]],
  );
});

test("use rows are scoped to their own run", () => {
  const supplies = [supply("alpha", { runId: "r1" }), supply("alpha", { runId: "r2" })];
  const out = rows(skillUsageLines(supplies, [use("alpha", { runId: "r2", via: "exec" })], []));
  assert.deepEqual(
    out.map((r) => [r.skill, r.used]),
    [
      ["alpha", false],
      ["alpha", true],
    ],
  );
});

test("a supply without a run says nothing about use", () => {
  const out = rows(skillUsageLines([supply("alpha", {})], [use("alpha", { runId: "r1" })], []));
  assert.equal("used" in out[0]!, false, "with no run to join on, claiming either answer is a lie");
});

test("a supply naming several skills becomes one row each", () => {
  const out = rows(skillUsageLines([supply("alpha,beta,gamma", { runId: "r1" })], [], []));
  assert.deepEqual(
    out.map((r) => r.skill),
    ["alpha", "beta", "gamma"],
  );
});

test("no supplies means no file at all, not a lone meta line", () => {
  assert.deepEqual(skillUsageLines([], [use("alpha", { runId: "r1" })], ["uses"]), []);
});

test("unreadable detail does not take the row down with it", () => {
  const broken: AuditEvent = { ...supply("alpha", {}), detail: "{not json" };
  const out = rows(skillUsageLines([broken], [], []));
  assert.deepEqual(
    out.map((r) => r.skill),
    ["alpha"],
  );
});

test("probeSource asks for one row past the limit so the caller cannot forget to", async () => {
  const asked: number[] = [];
  const full = await probeSource(async (limit) => {
    asked.push(limit);
    return Array.from({ length: limit }, (_, i) => i);
  });
  assert.deepEqual(asked, [SKILL_USAGE_LIMIT + 1]);
  assert.equal(full.rows.length, SKILL_USAGE_LIMIT);
  assert.equal(full.atLimit, true, "a source that filled the probe has more rows than we are taking");

  const short = await probeSource(async () => [1, 2, 3]);
  assert.deepEqual(short, { rows: [1, 2, 3], atLimit: false });

  const exactly = await probeSource(async () => Array.from({ length: SKILL_USAGE_LIMIT }, (_, i) => i));
  assert.equal(
    exactly.atLimit,
    false,
    "a source holding exactly the limit was not cut, and calling it cut sends the reader hunting for rows that do not exist",
  );
  assert.equal(exactly.rows.length, SKILL_USAGE_LIMIT);

  const oneOver = await probeSource(async () => Array.from({ length: SKILL_USAGE_LIMIT + 1 }, (_, i) => i));
  assert.equal(oneOver.atLimit, true, "one row past the limit is the smallest input that proves the source was cut");
  assert.equal(oneOver.rows.length, SKILL_USAGE_LIMIT);
});

function fakeStore(supplies: readonly AuditEvent[], uses: readonly AuditEvent[]) {
  const asked: {
    supplies?: { limit: number; since?: number; until?: number };
    uses?: { limit: number; runIds: readonly string[]; since: number; until?: number };
  } = {};
  const window = (rows: readonly AuditEvent[], q: { since?: number; until?: number }): AuditEvent[] =>
    rows.filter((e) => (q.since === undefined || e.at >= q.since) && (q.until === undefined || e.at <= q.until));
  return {
    asked,
    fetch: {
      supplies: async (q: { limit: number; since?: number; until?: number }) => {
        asked.supplies = q;
        return window(supplies, q);
      },
      uses: async (q: { limit: number; runIds: readonly string[]; since: number }) => {
        asked.uses = q;
        const want = new Set(q.runIds);
        return window(uses, q).filter((e) => want.has(auditRunId(e) ?? ""));
      },
    },
  };
}

test("the caller's until cuts supplies but never the uses that decide used", async () => {
  const s = supply("alpha", { runId: "r1" });
  const u = { ...use("alpha", { runId: "r1", via: "read" }), at: s.at + 500 };
  const store = fakeStore([s], [u]);
  const out = rows(await collectSkillUsage(store.fetch, { since: 0, until: s.at + 100 }));
  assert.equal(store.asked.supplies?.until, s.at + 100);
  assert.equal(store.asked.uses?.until, undefined, "a use recorded after the cut still proves the supply was used");
  assert.equal(store.asked.uses?.since, s.at, "the oldest supply bounds the scan; a use never precedes its supply");
  assert.deepEqual(
    out.map((r) => r.used),
    [true],
    "the use is 500ms past the cut; hand it the caller's until and this row reads as unused",
  );
});

test("uses are asked for by run, so rows outside the export cannot spend the budget", async () => {
  const older = { ...supply("alpha", { runId: "r1" }), at: 5_000 };
  const newer = { ...supply("beta", { runId: "r2" }), at: 9_000 };
  const mine = { ...use("alpha", { runId: "r1" }), at: 6_000 };
  const someoneElses = { ...use("gamma", { runId: "r9" }), at: 9_999_999 };
  const store = fakeStore([newer, older], [mine, someoneElses]);
  const out = rows(await collectSkillUsage(store.fetch, { since: 1_000 }));
  assert.equal(store.asked.supplies?.since, 1_000);
  assert.deepEqual([...(store.asked.uses?.runIds ?? [])].sort(), ["r1", "r2"]);
  assert.deepEqual(
    out.map((r) => [r.skill, r.used]),
    [
      ["beta", false],
      ["alpha", true],
    ],
    "asking by time lets newer unrelated uses fill the limit and turn every row unused",
  );
});

test("supplies that name no run ask for no uses", async () => {
  const store = fakeStore([supply("alpha", {})], [use("alpha", { runId: "r1" })]);
  const out = rows(await collectSkillUsage(store.fetch, { since: 0 }));
  assert.equal(store.asked.uses, undefined);
  assert.equal("used" in out[0]!, false, "with no run to join on, claiming either answer is a lie");
});

test("no window is invented for a caller that names none", async () => {
  const store = fakeStore([supply("alpha", {})], []);
  await collectSkillUsage(store.fetch);
  assert.equal(
    store.asked.supplies?.since,
    undefined,
    "a window here caps the reader's observation span, which is measured from the rows themselves",
  );
});

test("no supplies means the other sources are never asked", async () => {
  const store = fakeStore([], [use("alpha", { runId: "r1" })]);
  assert.deepEqual(await collectSkillUsage(store.fetch, { since: 0 }), []);
  assert.equal(store.asked.uses, undefined);
});

test("sourcesAtLimit names the cut inputs in a stable order", () => {
  assert.deepEqual(sourcesAtLimit({ supplies: { atLimit: true }, uses: { atLimit: true } }), ["supplies", "uses"]);
  assert.deepEqual(sourcesAtLimit({ supplies: { atLimit: false }, uses: { atLimit: false } }), []);
});

test("every generated field says which version of the log first got it right", () => {
  const missing = SKILL_USAGE_GENERATED_FIELDS.filter((f) => SKILL_USAGE_GENERATED_VALID_FROM[f] === undefined);
  assert.deepEqual(
    missing,
    [],
    "a generated field with no floor leaves the reader guessing which copies to trust, which is the guess that dropped correct rows once already",
  );
  for (const [field, from] of Object.entries(SKILL_USAGE_GENERATED_VALID_FROM)) {
    assert.ok(
      Number.isInteger(from) && from >= 1 && from <= SKILL_USAGE_META_VERSION,
      `${field}: a floor above the current version would reject every copy this build writes`,
    );
  }
});
