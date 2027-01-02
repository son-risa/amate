import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createPostgresUserStore } from "../src/identity/user-store.ts";
import { createPgPool, migrateDatabase } from "../src/persistence/pg-pool.ts";
import { personalScope } from "../src/types.ts";
import { storeMembers } from "./support/directory-fixtures.ts";
import { signedServer } from "./support/signed-server.ts";
import { testMigratedDatabaseUrl } from "./support/test-database.ts";
import { ownerUrl, TEST_TENANT } from "./support/test-tenant.ts";

const world = signedServer("old-rows");
const { config, built, signed } = world;

async function standingBefore(databaseUrl: string, migration: string) {
  const url = ownerUrl(databaseUrl).toString();
  const owner = createPgPool(url);
  const move = async () => {
    await owner.q("DELETE FROM qm_schema_migrations WHERE id = $1", [`migrations/${migration}`]);
    await migrateDatabase(url);
  };
  return { owner, move };
}

test("PRM-1366: migration 0064 folds every old SOUL revision into its row, newest first, once each, the row's copy winning, and a second run changes nothing", async () => {
  const { owner, move } = await standingBefore(config.databaseUrl!, "0064-fold-soul-history");
  const org = `org:${config.orgId}`;
  const channel = "channel:B";
  const rev = (scope: string, version: number, content: string) => ({
    scopeId: scope,
    content,
    version,
    updatedAt: version * 10,
    updatedBy: "admin-alice",
  });
  const put = (table: string, id: string, json: object) =>
    owner.q(`INSERT INTO ${table}(tenant_id, id, json) VALUES ($1, $2, $3)`, [TEST_TENANT, id, json]);
  const rows = async () => [
    await owner.q("SELECT id, json FROM soul_configs WHERE tenant_id = $1 ORDER BY id", [TEST_TENANT]),
    await owner.q("SELECT v FROM durable_map_versions WHERE tbl = 'soul_configs' AND tenant_id = $1", [TEST_TENANT]),
  ];
  try {
    await put("soul_configs", org, rev(org, 3, "row three"));
    await put("soul_history", `${org}:1`, rev(org, 1, "one"));
    await put("soul_history", `${org}:2`, rev(org, 2, "two"));
    await put("soul_history", `${org}:3`, rev(org, 3, "old table three"));
    await put("soul_history", "channel:C:1", rev("channel:C", 1, "one of a scope without a row"));
    await put("soul_configs", channel, {
      ...rev(channel, 5, "row five"),
      history: [rev(channel, 5, "row five"), rev(channel, 3, "row three of B")],
    });
    await put("soul_history", `${channel}:5`, rev(channel, 5, "stale five"));
    await put("soul_history", `${channel}:4`, rev(channel, 4, "four"));
    await put("soul_history", `${channel}:3`, rev(channel, 3, "stale three of B"));
    await put("soul_history", `${channel}:2`, rev(channel, 2, "two of B"));

    await move();

    const seen = async (scope: string) => {
      const res = await signed(
        "admin-alice",
        "GET",
        `/v1/admin/scopes/${encodeURIComponent(scope)}?view=customize&principalId=admin-alice`,
      );
      assert.equal(res.status, 200, JSON.stringify(res.json));
      return res.json.soulHistory;
    };
    assert.deepEqual(await seen(org), [rev(org, 3, "old table three"), rev(org, 2, "two"), rev(org, 1, "one")]);
    const stored = await owner.q("SELECT json->'history' AS h FROM soul_configs WHERE id = $1", [channel]);
    assert.deepEqual(stored[0]!.h, [
      rev(channel, 5, "row five"),
      rev(channel, 4, "four"),
      rev(channel, 3, "row three of B"),
      rev(channel, 2, "two of B"),
    ]);

    const once = await rows();
    assert.deepEqual(
      once[0]!.map((row) => row.id),
      [channel, org],
    );
    await move();
    assert.deepEqual(await rows(), once);
  } finally {
    await owner.close();
  }
});

test("PRM-1552: the move marking earlier work of app sign-ins marks a loop made under a linked name as an app's, holds its shipping and revokes its grant as the system, and leaves an app loop of another name shipping", async () => {
  const databaseUrl = config.databaseUrl!;
  const users = createPostgresUserStore(databaseUrl);
  for (const id of ["U1", "U2", "U3", "solo"]) await users.record({ id, source: "turn", at: Date.now() });
  await storeMembers(built.directory, [{ principalId: "U2", displayName: "U2", type: "internal", isBot: false }]);
  for (const [principalId, canonicalId] of [
    ["kit", "U2"],
    ["robot", "U3"],
  ] as const)
    await users.link({ principalId, canonicalId, evidence: "qa", linkedBy: "", createdAt: 1 });
  await users.markApps(["U2", "U3", "solo"]);
  for (const person of ["U1", "U2", "kit", "U3", "solo"])
    await built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, "admin-alice");
  const shipActions = ["send_email", "post_slack"].map((action) => ({ action, gate: "auto" as const }));
  const make = async (createdBy: string, more: { botActor?: true } = {}, grantedBy = createdBy) => {
    const { loop } = await built.loops.store.create({
      name: `loop-${randomUUID()}`,
      owner: createdBy,
      createdBy,
      ownerScopeId: personalScope("U1"),
      playbook: "p",
      successCondition: "done",
      shipActions,
      ...more,
    });
    await built.loops.grants.put({
      id: `grant-${loop.id}`,
      loopId: loop.id,
      shipAction: "send_email",
      actorId: grantedBy,
      policyVersion: 1,
      createdAt: Date.now(),
    });
    return loop.id;
  };
  const linked = await make("kit");
  const markedBefore = await make("kit", { botActor: true });
  const listedPerson = await make("U2");
  const already = await make("U1", { botActor: true });
  const firstName = await make("U3");
  const singleName = await make("solo");
  const grantOfPerson = await make("kit", {}, "U1");
  const grantOfApp = await make("U1", {}, "kit");
  const read = async (person: string, id: string) => {
    const res = await signed(person, "GET", `/v1/loops/${id}?principalId=${person}`);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const [grant] = res.json.grants;
    return {
      botActor: res.json.loop.botActor,
      gates: res.json.loop.shipActions.map((p: { gate: string }) => p.gate),
      revoked: Boolean(grant.revokedAt),
      revokedBy: grant.revokedBy,
    };
  };
  const untouched = { gates: ["auto", "auto"], revoked: false, revokedBy: undefined };
  assert.deepEqual(await read("kit", linked), { botActor: undefined, ...untouched });

  const { owner, move } = await standingBefore(databaseUrl, "0001-mark-earlier-links");
  try {
    await move();
  } finally {
    await owner.close();
  }

  const held = { botActor: true, gates: ["hold", "hold"], revoked: true, revokedBy: "system:migration" };
  assert.deepEqual(await read("kit", linked), held);
  assert.deepEqual(await read("kit", markedBefore), held);
  assert.deepEqual(await read("U2", listedPerson), { botActor: undefined, ...untouched });
  assert.deepEqual(await read("U1", already), { botActor: true, ...untouched });
  assert.deepEqual(await read("U3", firstName), held);
  assert.deepEqual(await read("solo", singleName), { botActor: undefined, ...untouched });
  assert.deepEqual(await read("kit", grantOfPerson), { ...held, revoked: false, revokedBy: undefined });
  assert.deepEqual(await read("U1", grantOfApp), { ...held, botActor: undefined, gates: ["auto", "auto"] });
});

const BEFORE_HANDLES = `
DROP FUNCTION public.qm_claim_tenant_handle(uuid, text);
CREATE OR REPLACE FUNCTION public.qm_tenant_handle(settings jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    AS $_$
      SELECT CASE WHEN h ~ '^[a-z0-9][a-z0-9-]{0,59}[a-z0-9]$' AND h <> ALL (ARRAY['auth', 'slack', 'mt', 'www', 'api', 'docs', 'apps', 'admin']) THEN h END
        FROM (SELECT coalesce(settings->>'handle',
          regexp_replace(lower(coalesce(settings->>'orgSlug', '')), '[^a-z0-9-]', '', 'g')) AS h) picked
    $_$;
REINDEX INDEX public.tenants_app_handle;`;

test("PRM-1632: migration 0041 gives each of several organizations a handle from its slug, else its brand, else workspace, numbered or cut as needed, keeps a set one, and gives a lone brand-only one none", async () => {
  const handles = async (owner: ReturnType<typeof createPgPool>) =>
    Object.fromEntries(
      (await owner.q("SELECT id::text, settings->>'handle' AS handle FROM tenants")).map((r) => [r.id, r.handle]),
    );

  const alone = await standingBefore(testMigratedDatabaseUrl(), "0041-tenant-handle-only");
  try {
    await alone.owner.q(BEFORE_HANDLES);
    await alone.owner.q(`UPDATE tenants SET settings = '{"brandName":"Solo"}' WHERE id = $1`, [TEST_TENANT]);
    await alone.move();
    assert.deepEqual(await handles(alone.owner), { [TEST_TENANT]: null });
  } finally {
    await alone.owner.close();
  }

  const { owner, move } = await standingBefore(testMigratedDatabaseUrl(), "0041-tenant-handle-only");
  try {
    await owner.q(BEFORE_HANDLES);
    const cases = {
      slugged: [{ orgSlug: "nitro-duck", brandName: "Other" }, "nitro-duck"],
      branded: [{ brandName: "Maple Works" }, "maple-works"],
      unlettered: [{ brandName: "日本 ・ 商事" }, "workspace"],
      empty: [{}, "workspace-2"],
      reserved: [{ orgSlug: "admin" }, "admin-2"],
      set: [{ handle: "kept-co", orgSlug: "ignored" }, "kept-co"],
      takenBySet: [{ brandName: "Kept Co" }, "kept-co-2"],
      takenBySlug: [{ brandName: "Nitro Duck" }, "nitro-duck-2"],
      long: [{ brandName: "x".repeat(70) }, "x".repeat(61)],
    } as const;
    const expected: Record<string, string> = {};
    let age = Object.keys(cases).length;
    await owner.q("DELETE FROM tenants");
    for (const [settings, handle] of Object.values(cases)) {
      const id = randomUUID();
      expected[id] = handle;
      await owner.q(
        "INSERT INTO tenants(id, settings, created_at) VALUES ($1, $2, now() - make_interval(days => $3))",
        [id, settings, age--],
      );
    }
    await move();
    assert.deepEqual(await handles(owner), expected);
  } finally {
    await owner.close();
  }
});
