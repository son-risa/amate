import { testTenant } from "./support/test-tenant.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createToolContext, type ToolContextDeps, CommandDenied, NeedsApproval } from "../src/tools/primitives.ts";
import { scopeId } from "../src/types.ts";
import type { CommandPolicy } from "../src/types.ts";
import type { SandboxHandle, Sandbox } from "../src/sandbox/sandbox.ts";
import type { BackgroundExecBroker, BackgroundPollResult } from "../src/connectors/background-exec-broker.ts";
import type { SandboxAccessPlan, SandboxResource, SandboxResources } from "../src/sandbox/sandbox-resources.ts";

const handle: SandboxHandle = { id: "h", rootDir: "/workspace" };

function recordingBroker(handleFor?: BackgroundExecBroker["handleFor"]) {
  const calls = { start: 0, poll: 0, write: 0, stop: 0, list: 0 };
  const seen: { handleId: string; arg: unknown }[] = [];
  let pollState: "running" | "exited" = "running";
  const broker: BackgroundExecBroker = {
    ...(handleFor ? { handleFor } : {}),
    async start(_h, _command) {
      calls.start += 1;
      return { processId: "p-1", output: "started", cursor: 6, status: { state: "running" }, reattached: false };
    },
    async poll(h, processId, opts) {
      calls.poll += 1;
      seen.push({ handleId: h.id, arg: opts?.waitMs });
      return {
        processId,
        chunks: pollState === "exited" ? "final" : "partial",
        cursor: 10,
        status: pollState === "exited" ? { state: "exited", code: 0 } : { state: "running" },
      } satisfies BackgroundPollResult;
    },
    async write(h, processId, data) {
      calls.write += 1;
      seen.push({ handleId: h.id, arg: data });
      return { processId, bytes: data.length, status: { state: "running" } };
    },
    async stop(h, processId, signal) {
      calls.stop += 1;
      seen.push({ handleId: h.id, arg: signal });
      return { processId, status: { state: "exited", code: 0 }, stopped: true };
    },
    async list() {
      calls.list += 1;
      return [];
    },
  };
  return { broker, calls, seen, setPollState: (s: "running" | "exited") => void (pollState = s) };
}

function ctxFor(extra: Partial<ToolContextDeps>) {
  const scope = scopeId("personal", "U1");
  const policy: CommandPolicy = extra.commandPolicy?.() ?? { mode: "denylist", rules: [] };
  return createToolContext({
    tenant: testTenant,
    sandbox: {} as unknown as Sandbox,
    provision: async () => handle,
    writableScopeId: scope,
    readOnlyScopeIds: [],
    commandPolicy: () => policy,
    authorizeCommand: () => false,
    grantedHandles: [],
    deploy: {} as never,
    acl: {} as never,
    createdBy: "U1",
    ...extra,
  });
}

test("backgroundStart routes a denied command to CommandDenied BEFORE the broker (no bypass of HiLO)", async () => {
  const { broker, calls } = recordingBroker();
  const ctx = ctxFor({
    backgroundBroker: broker,
    commandPolicy: () => ({
      mode: "denylist",
      rules: [{ pattern: "rm\\s+-rf", decision: "deny", reason: "destructive" }],
    }),
  });
  await assert.rejects(
    ctx.backgroundStart("rm -rf /", { purpose: "Run background tests" }),
    (e) => e instanceof CommandDenied,
  );
  assert.equal(calls.start, 0, "the broker must not be reached for a denied command");
});

test("backgroundStart routes a require_approval command to NeedsApproval BEFORE the broker", async () => {
  const { broker, calls } = recordingBroker();
  const ctx = ctxFor({
    backgroundBroker: broker,
    commandPolicy: () => ({
      mode: "denylist",
      rules: [{ pattern: "deploy prod", decision: "require_approval", reason: "prod" }],
    }),
  });
  await assert.rejects(
    ctx.backgroundStart("deploy prod", { purpose: "Run background tests" }),
    (e) => e instanceof NeedsApproval,
  );
  assert.equal(calls.start, 0);
});

test("an already-approved require_approval command DOES reach the broker", async () => {
  const { broker, calls } = recordingBroker();
  const ctx = ctxFor({
    backgroundBroker: broker,
    authorizeCommand: (c: string) => c === "deploy prod",
    commandPolicy: () => ({
      mode: "denylist",
      rules: [{ pattern: "deploy prod", decision: "require_approval", reason: "prod" }],
    }),
  });
  await ctx.backgroundStart("deploy prod", { purpose: "Run background tests" });
  assert.equal(calls.start, 1);
});

test("off-Fly degradation: with NO broker the four mutating methods throw the 'use execute' guidance (never fake a success the agent misreads as done); list is empty", async () => {
  const ctx = ctxFor({});
  const guidance = /isn't available.*execute/s;

  await assert.rejects(ctx.backgroundStart("npm test", { purpose: "Run background tests" }), guidance);
  await assert.rejects(ctx.backgroundPoll("p-1"), guidance);
  await assert.rejects(ctx.backgroundStop("p-1"), guidance);
  await assert.rejects(ctx.backgroundWrite("p-1", "ABCD-1234\n"), guidance);

  const list = await ctx.backgroundList();
  assert.deepEqual(list, []);
});

const jobBox: SandboxHandle = { id: "job-box", rootDir: "/workspace", resourceId: "r-job" };

function jobLookup(own: string) {
  return async (processId: string) => {
    if (processId !== own) throw new Error("no such background job");
    return jobBox;
  };
}

function sandboxRecord(id: string, extra: Partial<SandboxResource> = {}): SandboxResource {
  return {
    id,
    backend: "local",
    ownerScopeId: scopeId("personal", "U1"),
    backingScopeId: id,
    name: id,
    createdBy: "U1",
    createdAt: "2026-11-08T00:00:00.000Z",
    legacy: false,
    state: "ready",
    ...extra,
  };
}

function recordingInventory(records: SandboxResource[]) {
  const calls = {
    list: [] as unknown[][],
    retire: [] as unknown[][],
    create: [] as unknown[][],
    provision: [] as unknown[],
  };
  const inventory = {
    async list(actorId: string, scope: string) {
      calls.list.push([actorId, scope]);
      return { sandboxes: records, defaultSandboxId: null, defaultMode: "none", providers: [] };
    },
    async get(id: string) {
      return records.find((r) => r.id === id) ?? null;
    },
    async retire(actorId: string, id: string) {
      calls.retire.push([actorId, id]);
    },
    async create(actorId: string, scope: string, backend: string, name?: string) {
      calls.create.push([actorId, scope, backend, name]);
      return sandboxRecord("r-new", { name: name ?? "r-new" });
    },
  } as unknown as SandboxResources;
  const access = async (id: string): Promise<SandboxAccessPlan> => {
    const resource = records.find((r) => r.id === id);
    if (!resource || id === "r-b") throw new Error(`not authorized for sandbox ${id}`);
    return { resource, crossScope: false, egress: {} as never, commandPolicy: null };
  };
  const usable = async (listed: readonly SandboxResource[]) => {
    const allowed = await Promise.all(
      listed.map((r) =>
        access(r.id).then(
          () => r,
          () => null,
        ),
      ),
    );
    return allowed.filter((r) => r !== null);
  };
  const provisionResource = async (input: string | SandboxAccessPlan) => {
    calls.provision.push(input);
    return handle;
  };
  return {
    calls,
    deps: {
      sandboxResources: inventory,
      accessSandboxResource: access,
      usableSandboxResources: usable,
      provisionResource,
    },
  };
}

test("backgroundPoll asks the broker which computer runs the job and never polls a job the broker refuses", async () => {
  const { broker, calls, seen } = recordingBroker(jobLookup("p-1"));
  const ctx = ctxFor({ backgroundBroker: broker });

  await assert.rejects(ctx.backgroundPoll("p-other"), /no such background job/);
  assert.equal(calls.poll, 0);

  await ctx.backgroundPoll("p-1", { waitSeconds: 2 });
  assert.deepEqual(seen, [{ handleId: "job-box", arg: 2000 }]);
});

test("backgroundStop asks the broker which computer runs the job and never stops a job the broker refuses", async () => {
  const { broker, calls, seen } = recordingBroker(jobLookup("p-1"));
  const ctx = ctxFor({ backgroundBroker: broker });

  await assert.rejects(ctx.backgroundStop("p-other"), /no such background job/);
  assert.equal(calls.stop, 0);

  await ctx.backgroundStop("p-1", "INT");
  assert.deepEqual(seen, [{ handleId: "job-box", arg: "INT" }]);
});

test("backgroundWrite refuses input to a job whose computer is a job-only sandbox", async () => {
  const jobOnly = recordingBroker(jobLookup("p-1"));
  const refused = ctxFor({
    backgroundBroker: jobOnly.broker,
    ...recordingInventory([sandboxRecord("r-job", { jobOnly: true })]).deps,
  });
  await assert.rejects(refused.backgroundWrite("p-1", "ABCD-1234\n"), /uses private .* does not accept input/);
  assert.equal(jobOnly.calls.write, 0);

  const open = recordingBroker(jobLookup("p-1"));
  const accepted = ctxFor({
    backgroundBroker: open.broker,
    ...recordingInventory([sandboxRecord("r-job", { jobOnly: false })]).deps,
  });
  await accepted.backgroundWrite("p-1", "ABCD-1234\n");
  assert.deepEqual(open.seen, [{ handleId: "job-box", arg: "ABCD-1234\n" }]);
});

test("the sandbox list answers only the sandboxes the asker may access", async () => {
  const { calls, deps } = recordingInventory([sandboxRecord("r-a"), sandboxRecord("r-b")]);
  const ctx = ctxFor(deps);

  const listed = (await ctx.sandboxResources!("list")) as { sandboxes: SandboxResource[] };
  assert.deepEqual(
    listed.sandboxes.map((s) => s.id),
    ["r-a"],
  );
  assert.deepEqual(calls.list, [["U1", scopeId("personal", "U1")]]);
});

test("the sandbox retire retires only a sandbox the asker may access", async () => {
  const { calls, deps } = recordingInventory([sandboxRecord("r-a"), sandboxRecord("r-b")]);
  const ctx = ctxFor(deps);

  await assert.rejects(ctx.sandboxResources!("retire", { sandboxId: "r-b" }), /not authorized for sandbox r-b/);
  assert.deepEqual(calls.retire, []);

  assert.deepEqual(await ctx.sandboxResources!("retire", { sandboxId: "r-a" }), { retired: "r-a" });
  assert.deepEqual(calls.retire, [["U1", "r-a"]]);
});

test("the sandbox create needs a backend, creates in the asker's own scope and provisions what it created", async () => {
  const { calls, deps } = recordingInventory([]);
  const ctx = ctxFor(deps);

  await assert.rejects(ctx.sandboxResources!("create", { name: "box" }), /create requires an available backend/);
  assert.deepEqual(calls.create, []);

  const created = (await ctx.sandboxResources!("create", { backend: "docker", name: "box" })) as SandboxResource;
  assert.deepEqual(calls.create, [["U1", scopeId("personal", "U1"), "docker", "box"]]);
  assert.deepEqual(calls.provision, ["r-new"]);
  assert.equal(created.id, "r-new");
});
