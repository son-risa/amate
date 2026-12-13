import { test } from "node:test";
import assert from "node:assert/strict";
import { createTurnSandboxes, type TurnSandboxContext } from "../src/core/orchestrator/sandboxes.ts";
import type { SkillResolution } from "../src/skills/skill-store.ts";
import type { Sandbox, SandboxHandle } from "../src/sandbox/sandbox.ts";
import { scopeId as makeScopeId } from "../src/types.ts";
import { SKILL_USAGE_READER } from "../src/skills/usage-log.ts";

const handle = { id: "box-1", rootDir: "/root" } as SandboxHandle;

function res(name: string, body: string, files: { path: string; content: string }[] = []): SkillResolution {
  return {
    skill: {
      id: `sk-${name}`,
      scopeId: makeScopeId("personal", "U1"),
      manifest: { name, description: `${name} does things`, requiredCapabilities: [], body, files },
    },
    shadowed: [],
  } as unknown as SkillResolution;
}

function fakeSandbox() {
  const files = new Map<string, string>();
  const calls: string[] = [];
  const sandbox = {
    provision: async () => {
      calls.push("provision");
      return handle;
    },
    teardown: async () => {
      calls.push("teardown");
    },
    writeFile: async (_h: SandboxHandle, path: string, data: string) => {
      calls.push(`write ${path}`);
      files.set(path, data);
    },
    extractFiles: async (_h: SandboxHandle, entries: { path: string; data: Buffer }[]) => {
      for (const e of entries) {
        calls.push(`write ${e.path}`);
        files.set(e.path, e.data.toString("utf8"));
      }
    },
    writeFileBytes: async (_h: SandboxHandle, path: string) => {
      calls.push(`write ${path}`);
    },
    readFile: async (_h: SandboxHandle, path: string) => files.get(path) ?? null,
    removeDir: async (_h: SandboxHandle, path: string) => {
      calls.push(`remove ${path}`);
      for (const k of files.keys()) if (k === path || k.startsWith(`${path}/`)) files.delete(k);
    },
    listDir: async () => [],
    run: async (_h: SandboxHandle, command: string) => {
      calls.push(`run ${command}`);
      return { stdout: "", stderr: "", exitCode: 0 };
    },
  } as unknown as Sandbox;
  return { sandbox, files, calls };
}

function ctxFor(sandbox: Sandbox, visibleSkills: SkillResolution[], forTurn: SkillResolution[]): TurnSandboxContext {
  const scope = makeScopeId("personal", "U1");
  return {
    deps: {
      sandbox,
      skills: { visibleFor: async () => forTurn, recordUse: async () => {} },
      auditLog: { record: () => {} },
      errors: { record: () => {} },
    },
    input: {},
    actor: { id: "U1" },
    session: { id: "s1" },
    resolution: { layers: [], egress: undefined },
    scopeId: scope,
    memoryScopeId: scope,
    transferId: "t1",
    turnSessionKey: "s",
    connectorEnv: {},
    egressTokenForTurn: undefined,
    isolateOwnerKeychain: false,
    ownerAuthAvailable: false,
    ownerAuthEnv: {},
    ownerEnvCredentialIds: [],
    brokerVended: new Map(),
    brokeredTools: [],
    quarantinedServices: [],
    brokerCutoverServices: [],
    credentialCutoverServices: [],
    cutoverModeOf: () => "off",
    visibleSkills,
    visibleSkillsForTurn: async () => forTurn,
    residentAuthConnectors: () => [],
    emitGapWork: () => {},
    perf: { credsMs: 0 },
  } as unknown as TurnSandboxContext;
}

test("using a skill leaves one audit row per (skill, path), and names the file it reached for", async () => {
  const { sandbox } = fakeSandbox();
  const alpha = res("alpha", "A", [{ path: "s.py", content: "v1" }]);
  const rows: { resource: string; detail?: string }[] = [];
  const ctx = ctxFor(sandbox, [alpha], [alpha]);
  ctx.deps.auditLog = {
    record: (_tenant: unknown, e: { action: string; resource: string; detail?: string }) => {
      if (e.action === "skills.use") rows.push({ resource: e.resource, detail: e.detail });
    },
  } as unknown as TurnSandboxContext["deps"]["auditLog"];

  const s = createTurnSandboxes(ctx);
  await s.useSkill("alpha", "SKILL.md");
  await s.useSkill("alpha", "SKILL.md");
  await s.useSkill("alpha", "s.py");

  assert.deepEqual(
    rows.map((r) => r.resource),
    ["alpha"],
    "a skill that ships files is laid once, so a repeat of the same path is not a second use",
  );
  assert.deepEqual(JSON.parse(rows[0]!.detail ?? "{}").via, "exec", "laying the tree is what makes the files runnable");
  assert.equal(JSON.parse(rows[0]!.detail ?? "{}").file, "SKILL.md", "the row says which file the turn reached for");
});

test("an exec row names the image the skill ran in, and a box that never came up still leaves the row", async () => {
  const rows: Record<string, unknown>[] = [];
  const audit = {
    record: (_tenant: unknown, e: { action: string; detail?: string }) => {
      if (e.action === "skills.use") rows.push(JSON.parse(e.detail ?? "{}") as Record<string, unknown>);
    },
  } as unknown as TurnSandboxContext["deps"]["auditLog"];
  const alpha = res("alpha", "A", [{ path: "s.py", content: "v1" }]);

  const { sandbox } = fakeSandbox();
  const imaged = { ...handle, backend: "local", image: "qm-sandbox:latest", imageId: "sha256:abc" } as SandboxHandle;
  Object.assign(sandbox, { provision: async () => imaged });
  const ctx = ctxFor(sandbox, [alpha], [alpha]);
  ctx.deps.auditLog = audit;
  await createTurnSandboxes(ctx).useSkill("alpha", "SKILL.md");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.backend, "local");
  assert.equal(rows[0]!.image, "qm-sandbox:latest");
  assert.equal(rows[0]!.image_id, "sha256:abc", "the row joins which image ran which skill version");

  const broken = fakeSandbox().sandbox;
  Object.assign(broken, {
    provision: async () => {
      throw new Error("docker is down");
    },
  });
  const failing = ctxFor(broken, [alpha], [alpha]);
  failing.deps.auditLog = audit;
  await assert.rejects(createTurnSandboxes(failing).useSkill("alpha", "SKILL.md"), /docker is down/);
  assert.equal(rows.length, 2, "the turn reached for the skill, so the use is recorded even though the box failed");
  assert.equal(rows[1]!.via, "exec");
  assert.equal(rows[1]!.image, undefined);
});

test("a skill that ships no files is recorded as a read, not an exec", async () => {
  const { sandbox } = fakeSandbox();
  const bare = res("bare", "B");
  const rows: { detail?: string }[] = [];
  const ctx = ctxFor(sandbox, [bare], [bare]);
  ctx.deps.auditLog = {
    record: (_tenant: unknown, e: { action: string; detail?: string }) => {
      if (e.action === "skills.use") rows.push({ detail: e.detail });
    },
  } as unknown as TurnSandboxContext["deps"]["auditLog"];

  await createTurnSandboxes(ctx).useSkill("bare", "SKILL.md");

  assert.equal(rows.length, 1, "reading a skill's body is a use, even when nothing is laid in the box");
  assert.equal(JSON.parse(rows[0]!.detail ?? "{}").via, "read");
});

test("a skill the turn cannot see leaves no row at all", async () => {
  const { sandbox } = fakeSandbox();
  const alpha = res("alpha", "A");
  const rows: unknown[] = [];
  const ctx = ctxFor(sandbox, [alpha], [alpha]);
  ctx.deps.auditLog = {
    record: (_tenant: unknown, e: { action: string }) => {
      if (e.action === "skills.use") rows.push(e);
    },
  } as unknown as TurnSandboxContext["deps"]["auditLog"];

  await createTurnSandboxes(ctx).useSkill("not-supplied", "SKILL.md");

  assert.deepEqual(rows, [], "a name that resolves to nothing was not used, and must not look like it was");
});

test("supplying the reader writes a usage log whose sources are asked for by run", async () => {
  const { sandbox, files } = fakeSandbox();
  const reader = res(SKILL_USAGE_READER, "R");
  const asked: Record<string, unknown>[] = [];
  const supply = {
    at: 1000,
    principalId: "U1",
    action: "skills.materialize",
    resource: SKILL_USAGE_READER,
    scopeLabel: makeScopeId("personal", "U1"),
    detail: JSON.stringify({ runId: "run-1", sessionId: "s1" }),
  };
  const ctx = ctxFor(sandbox, [reader], [reader]);
  ctx.deps.auditLog = {
    record: () => {},
    tail: async (_tenant: unknown, q: Record<string, unknown>) => {
      asked.push(q);
      return q.action === "skills.materialize" ? [supply] : [];
    },
  } as unknown as TurnSandboxContext["deps"]["auditLog"];

  await createTurnSandboxes(ctx).provision();

  const uses = asked.find((q) => q.action === "skills.use");
  assert.deepEqual(uses?.runIds, ["run-1"], "asking for uses by time lets unrelated rows spend the limit");
  assert.equal(uses?.until, undefined);
  assert.ok(files.has(".agent-turn/s/skill-usage.jsonl"), "the log itself has to land in the box");
});
