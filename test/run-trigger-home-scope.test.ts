import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { destinationVisible, runTrigger, type TriggerDeps } from "../src/triggers/run-trigger.ts";
import { createMemoryDeliveryStore } from "../src/delivery/delivery-store.ts";
import { createIdempotencyStore } from "../src/idempotency/idempotency-store.ts";
import { createIdentityService } from "../src/identity/identity-service.ts";
import { createCurrentScopeMembers } from "../src/resolution/scope-membership.ts";
import {
  scopeActor,
  scopeId,
  type Destination,
  type ScopeId,
  type TurnRequest,
  type TurnResult,
} from "../src/types.ts";
import { testMap } from "./support/test-database.ts";

const OWNER = "pat@example.com";
const CHAN = "C0PRIVATE";
const SCOPE = scopeId("channel", CHAN);

function unknownChannelDirectory() {
  return {
    channelMember: async (_c: string, _pid: string) => false,
    groupMember: async (_g: string, _pid: string) => false,
    channelMembership: async (): Promise<boolean | undefined> => undefined,
    groupMembership: async (): Promise<boolean | undefined> => undefined,
    listChannelsFor: async (): Promise<{ channelId: string; name: string }[]> => [],
    channelPrivacy: async (): Promise<boolean | undefined> => undefined,
    list: async () => [{ principalId: OWNER, displayName: "Pete" }],
    rosterPrincipalIds: async (): Promise<string[]> => [],
    get: async () => null,
  };
}

function deps(
  dir: ReturnType<typeof unknownChannelDirectory>,
  opts: { sessions?: TriggerDeps["sessions"]; onRun?: () => void } = {},
): TriggerDeps {
  const run = async (_r: TurnRequest): Promise<TurnResult> => {
    opts.onRun?.();
    return { status: "ok", reply: "posted" };
  };
  return {
    managesScope: async () => false,
    deliveries: createMemoryDeliveryStore(),
    idempotency: createIdempotencyStore(testMap()),
    identity: createIdentityService(testMap(), { externalMembers: testMap() }),
    run,
    directory: dir,
    currentScopeMembers: createCurrentScopeMembers({ directory: dir }),
    ...(opts.sessions ? { sessions: opts.sessions } : {}),
  };
}

function spec(key: string) {
  return {
    owner: OWNER,
    ownerScopeId: SCOPE,
    input: "check apps",
    fireKey: `cron:home:${key}`,
    surface: "cron",
    destination: { type: "slack" as const, target: CHAN, audienceScopeId: SCOPE },
  };
}

describe("runTrigger home-scope gate when the directory snapshot dropped the channel", () => {
  it("falls back to session participation and runs", async () => {
    let ranTurn = false;
    const sessions = {
      participantScopes: async (pid: string): Promise<readonly { scopeId: ScopeId }[]> =>
        pid === OWNER ? [{ scopeId: SCOPE }] : [],
    };
    const d = deps(unknownChannelDirectory(), { sessions, onRun: () => (ranTurn = true) });
    const out = await runTrigger(d, spec("participant"));
    assert.equal(ranTurn, true, "a session participant in the home scope keeps running through a roster sync gap");
    assert.equal(out.status, "ok");
    assert.equal(out.note, undefined);
  });

  it("skips with a note naming the snapshot gap, not lost membership, when there is no session either", async () => {
    let ranTurn = false;
    const sessions = { participantScopes: async (): Promise<readonly { scopeId: ScopeId }[]> => [] };
    const d = deps(unknownChannelDirectory(), { sessions, onRun: () => (ranTurn = true) });
    const out = await runTrigger(d, spec("stranger"));
    assert.equal(ranTurn, false);
    assert.equal(out.authzFailed, false, "skip-not-disable survives");
    assert.match(out.note ?? "", /missing from the directory snapshot/);
    assert.doesNotMatch(out.note ?? "", /no longer a member/);
  });

  it("skips the same way when no session store is wired", async () => {
    let ranTurn = false;
    const d = deps(unknownChannelDirectory(), { onRun: () => (ranTurn = true) });
    const out = await runTrigger(d, spec("no-sessions"));
    assert.equal(ranTurn, false);
    assert.match(out.note ?? "", /missing from the directory snapshot/);
  });

  it("a directory that affirmatively knows the private channel and excludes the actor still skips as lost membership", async () => {
    const dir = {
      ...unknownChannelDirectory(),
      listChannelsFor: async () => [{ channelId: CHAN, name: "private" }],
      channelPrivacy: async (): Promise<boolean | undefined> => true,
    };
    let ranTurn = false;
    const sessions = {
      participantScopes: async (): Promise<readonly { scopeId: ScopeId }[]> => [{ scopeId: SCOPE }],
    };
    const d = deps(dir, { sessions, onRun: () => (ranTurn = true) });
    const out = await runTrigger(d, spec("kicked"));
    assert.equal(ranTurn, false, "an affirmative roster still wins over session history");
    assert.match(out.note ?? "", /no longer a member/);
  });
});

const GROUP = "G0MPIM";
const GSCOPE = scopeId("group", GROUP);

function groupSpec(key: string) {
  return {
    owner: OWNER,
    ownerScopeId: GSCOPE,
    input: "check apps",
    fireKey: `cron:ghome:${key}`,
    surface: "cron",
    destination: { type: "slack" as const, target: GROUP, audienceScopeId: GSCOPE },
  };
}

describe("runTrigger home-scope gate for group homes", () => {
  it("a group missing from the snapshot falls back to session participation and runs", async () => {
    let ranTurn = false;
    const dir = unknownChannelDirectory();
    const sessions = {
      participantScopes: async (pid: string): Promise<readonly { scopeId: ScopeId }[]> =>
        pid === OWNER ? [{ scopeId: GSCOPE }] : [],
    };
    const d = deps(dir, { sessions, onRun: () => (ranTurn = true) });
    const out = await runTrigger(d, groupSpec("gap"));
    assert.equal(ranTurn, true);
    assert.equal(out.note, undefined);
  });

  it("a group the snapshot affirmatively knows, excluding the actor, skips as lost membership despite session history", async () => {
    let ranTurn = false;
    const dir = {
      ...unknownChannelDirectory(),
      groupMember: async (_g: string, pid: string) => pid === "kim@example.com",
      rosterPrincipalIds: async () => ["kim@example.com"],
      list: async () => [
        { principalId: OWNER, displayName: "Pete" },
        { principalId: "kim@example.com", displayName: "Kim" },
      ],
    };
    const sessions = {
      participantScopes: async (): Promise<readonly { scopeId: ScopeId }[]> => [{ scopeId: GSCOPE }],
    };
    const d = deps(dir, { sessions, onRun: () => (ranTurn = true) });
    const out = await runTrigger(d, groupSpec("kicked"));
    assert.equal(ranTurn, false, "an affirmative group roster wins over session history");
    assert.match(out.note ?? "", /no longer a member/);
  });

  it("an invalidated group skips even when currentScopeMembers is wired and session history exists", async () => {
    let ranTurn = false;
    const dir = { ...unknownChannelDirectory(), groupMembership: async (): Promise<boolean | undefined> => false };
    const sessions = { participantScopes: async (): Promise<readonly { scopeId: ScopeId }[]> => [{ scopeId: GSCOPE }] };
    const out = await runTrigger(deps(dir, { sessions, onRun: () => (ranTurn = true) }), groupSpec("invalidated"));
    assert.equal(ranTurn, false);
    assert.match(out.note ?? "", /no longer a member/);
  });

  it("without currentScopeMembers wired, an affirmative tri-state non-membership wins over session history", async () => {
    let ranTurn = false;
    const dir = {
      ...unknownChannelDirectory(),
      groupMembership: async (): Promise<boolean | undefined> => false,
    };
    const sessions = {
      participantScopes: async (): Promise<readonly { scopeId: ScopeId }[]> => [{ scopeId: GSCOPE }],
    };
    const d: TriggerDeps = {
      managesScope: async () => false,
      deliveries: createMemoryDeliveryStore(),
      idempotency: createIdempotencyStore(testMap()),
      identity: createIdentityService(testMap(), { externalMembers: testMap() }),
      run: async () => {
        ranTurn = true;
        return { status: "ok", reply: "posted" };
      },
      directory: dir,
      sessions,
    };
    const out = await runTrigger(d, groupSpec("tri-state"));
    assert.equal(ranTurn, false);
    assert.match(out.note ?? "", /no longer a member/);
  });
});

const PSCOPE = scopeId("persona", "p-ada");

describe("runTrigger home-scope gate for persona homes", () => {
  const personaRun = async (owner: string, writers: readonly string[] | undefined) => {
    let ranTurn = false;
    const d: TriggerDeps = {
      ...deps(unknownChannelDirectory(), { onRun: () => (ranTurn = true) }),
      ...(writers
        ? { managesScope: async (pid: string, scope: ScopeId) => scope === PSCOPE && writers.includes(pid) }
        : {}),
    };
    const out = await runTrigger(d, {
      owner,
      ownerScopeId: PSCOPE,
      input: "check apps",
      fireKey: `cron:phome:${owner}:${writers?.join(",") ?? "unwired"}`,
      surface: "cron",
    });
    return { ranTurn, out };
  };

  it("a person's cron in a persona runs while they hold write on it", async () => {
    const { ranTurn, out } = await personaRun(OWNER, [OWNER]);
    assert.equal(ranTurn, true);
    assert.equal(out.note, undefined);
  });

  it("a person's cron in a persona skips as lost membership once their write is removed", async () => {
    const { ranTurn, out } = await personaRun(OWNER, []);
    assert.equal(ranTurn, false);
    assert.match(out.note ?? "", /no longer a member/);
  });

  it("a person's cron in a persona skips when nothing can say they still manage it", async () => {
    const { ranTurn, out } = await personaRun(OWNER, undefined);
    assert.equal(ranTurn, false);
    assert.match(out.note ?? "", /no longer a member/);
  });

  it("the persona's own cron keeps running", async () => {
    const { ranTurn, out } = await personaRun(scopeActor(PSCOPE), []);
    assert.equal(ranTurn, true);
    assert.equal(out.note, undefined);
  });
});

describe("runTrigger and destinationVisible gate room-owned triggers on live rosters", () => {
  it("refuses invalidated, missing, external, mixed, and empty rooms while allowing valid internal rooms", async () => {
    const identity = createIdentityService(testMap(), { externalMembers: testMap() });
    await identity.deactivate("ext@partner.com");
    const mem = (principalId: string, type: "internal" | "guest" = "internal") => ({
      principalId,
      displayName: principalId,
      type,
    });
    const priv: Record<string, boolean> = { pub: false, priv: true, deact: true, mixed: true };
    const rosters: Record<string, ReturnType<typeof mem>[]> = {
      "channel:pub": [mem(OWNER)],
      "channel:priv": [mem(OWNER)],
      "channel:deact": [mem("ext@partner.com")],
      "channel:mixed": [mem(OWNER), mem("ext@partner.com")],
      "channel:empty": [],
      "group:gok": [mem(OWNER)],
      "group:gdeact": [mem("ext@partner.com")],
    };
    const chats: Record<string, string[]> = { "web:ok": [OWNER], "web:ext": [OWNER, "ext@partner.com"] };
    let queries = 0;
    const dir = {
      ...unknownChannelDirectory(),
      channelPrivacy: async (id = "") => priv[id],
      conversationMembers: async (k: "channel" | "group", id: string) => (queries++, rosters[`${k}:${id}`]),
    };
    const managedGroups = {
      recognizes: (ref: string) => ref.startsWith("web:"),
      membership: async (ref: string, id: string) => chats[ref]?.includes(id) ?? false,
      members: async (ref: string) => (queries++, chats[ref] ?? []),
    };
    const currentScopeMembers = createCurrentScopeMembers({ directory: dir, managedGroups, identity });
    const dm: Destination = { type: "principal", target: OWNER };
    const cases: Array<["channel" | "group", string, Destination["type"], boolean]> = [
      ["channel", "inv", "slack", false],
      ["channel", "empty", "slack", false],
      ["channel", "deact", "slack", false],
      ["channel", "mixed", "slack", false],
      ["group", "ginv", "group", false],
      ["group", "gdeact", "group", false],
      ["group", "web:empty", "web", false],
      ["group", "web:ext", "web", false],
      ["channel", "pub", "slack", true],
      ["channel", "priv", "slack", true],
      ["group", "gok", "group", true],
      ["group", "web:ok", "web", true],
    ];
    for (const [kind, ref, type, allow] of cases) {
      let ran = 0;
      const scope = scopeId(kind, ref);
      const actor = scopeActor(scope);
      const dest: Destination = { type, target: ref };
      const d: TriggerDeps = { ...deps(dir, { onRun: () => ran++ }), identity, managedGroups, currentScopeMembers };
      const base = { owner: actor, ownerScopeId: scope, surface: "cron", destination: dest };
      queries = 0;
      const out = await runTrigger(d, { ...base, input: "digest", fireKey: `${ref}:t`, errorNotice: (r) => r });
      assert.equal(queries, 1, `single lookup for ${ref}`);
      const msg = await runTrigger(d, { ...base, input: "", message: "ping", fireKey: `${ref}:m` });
      const want = allow ? "ok" : "refused";
      const sent = (await d.deliveries.pending(type)).length;
      assert.deepEqual(
        [ran, out.authzFailed, out.status, msg.status, sent],
        [allow ? 1 : 0, false, want, want, allow ? 2 : 0],
        ref,
      );
      assert.deepEqual(
        [await destinationVisible(d, actor, dest), await destinationVisible(d, actor, dm)],
        [allow, allow],
        ref,
      );
      queries = 0;
      assert.equal(await destinationVisible(d, actor, { type: "slack", target: "C-other" }), false, ref);
      assert.equal(queries, 0, `sync reject non-home for ${ref}`);
    }
    const dPub: TriggerDeps = { ...deps(dir), identity, managedGroups, currentScopeMembers };
    for (const bad of [scopeId("channel", "other"), scopeId("personal", scopeActor(scopeId("channel", "pub")))]) {
      const r = await runTrigger(dPub, {
        owner: scopeActor(scopeId("channel", "pub")),
        ownerScopeId: bad,
        input: "x",
        fireKey: `mis:${bad}`,
        surface: "cron",
      });
      assert.deepEqual([r.authzFailed, r.ownerLeft, r.ran], [true, true, false], bad);
    }
  });
});
