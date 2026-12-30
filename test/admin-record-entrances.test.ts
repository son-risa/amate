import "./support/auto-fake-sprites.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import type { App as BoltApp } from "@slack/bolt";
import { createPostgresAdminGrantStore } from "../src/admin/postgres-admin-grant-store.ts";
import { createServer } from "../src/api/server.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { createManagedSlack } from "../src/surfaces/slack-managed.ts";
import { bindBootTenant } from "../src/tenants/boot.ts";
import { inTenant } from "../src/tenants/claim.ts";
import { withoutTenant } from "../src/tenants/context.ts";
import { personalScope, type ScopeId } from "../src/types.ts";
import { testCore } from "./support/build-app.ts";
import { portalSigner } from "./support/browser-session.ts";
import { close, listen } from "./support/http-server.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";
import { ownerUrl, TEST_TENANT, testTenant } from "./support/test-tenant.ts";

const ADMIN = "admin-alice";
const PERSON = "nobody@default-org";
const ORG: ScopeId = "org:default-org";

const { config, built, signed, signingSecret, identitySecret } = signedServer("admin-record", {
  config: { adminGrants: `${ADMIN}:org_admin` },
  app: {
    modelCredentialFetch: (async (input: string | URL, init?: RequestInit) => {
      assert.equal(new URL(input).hostname, "127.0.0.1");
      return fetch(input, init);
    }) as typeof fetch,
  },
});

const admin = (method: string, path: string, body?: Json) => signed(ADMIN, method, `/v1/admin${path}`, body);
const stranger = (method: string, path: string, body?: Json) =>
  signed(PERSON, method, `/v1/admin${path}`, body, { "x-admin-actor": PERSON });

const credentials = `/scopes/${ORG}/service-credentials`;
const usage = `/scopes/${ORG}/credential-usage`;
const newCredential = (slug: string) => ({ slug, name: slug, secret: "plain plain plain", host: "api.example.com" });

async function listedCredential(slug: string) {
  const res = await admin("GET", `/scopes/${ORG}`);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return (res.json.serviceCredentials as Json[]).find((entry) => entry.slug === slug);
}

const used = (slug: string, status: "ok" | "denied", principalId: string) =>
  built.credentialUsage.record(testTenant, {
    slug,
    host: "api.example.com",
    status,
    scopeLabel: personalScope(principalId),
    principalId,
  });

const recorded = (slug: string, count: number) =>
  settle(async () => (await built.credentialUsage.list(testTenant, { slug, limit: count })).length === count);

async function usageOf(slug: string) {
  const res = await admin("GET", usage);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return { text: JSON.stringify(res.json), row: (res.json.summaries as Json[]).find((entry) => entry.slug === slug) };
}

test("PRM-1392: an admin's edit of a shared key needs the loaded version, naming two people replaces org-wide sharing, and deleting removes it", async () => {
  const slug = "k1392";
  const put = (body: Json) => admin("PUT", credentials, { slug, name: slug, host: "api.example.com", ...body });
  assert.equal((await put({ secret: "plain plain plain" })).status, 200);
  const loaded = (await listedCredential(slug))!;
  assert.deepEqual(loaded.grantees, [ORG]);

  const edited = await put({ name: "renamed", expectedUpdatedAt: loaded.updatedAt });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  const current = (await listedCredential(slug))!;
  const stale = await put({ name: "stale", expectedUpdatedAt: loaded.updatedAt });
  assert.equal(stale.status, 409, JSON.stringify(stale.json));
  assert.deepEqual(await listedCredential(slug), current);

  const two = [personalScope("alice"), personalScope("bob")];
  const shared = await put({ grantees: two, expectedUpdatedAt: current.updatedAt });
  assert.equal(shared.status, 200, JSON.stringify(shared.json));
  const narrowed = (await listedCredential(slug))!;
  assert.deepEqual([...narrowed.grantees].sort(), two);

  const oldDelete = await put({ delete: true, expectedUpdatedAt: loaded.updatedAt });
  assert.equal(oldDelete.status, 409, JSON.stringify(oldDelete.json));
  assert.deepEqual(await listedCredential(slug), narrowed);
  const removed = await put({ delete: true, expectedUpdatedAt: narrowed.updatedAt });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.equal(await listedCredential(slug), undefined);
  assert.deepEqual(await built.acl.grantsFor(testTenant, ORG, `service-cred:${slug}`), []);
});

test("PRM-1391: an admin's new shared key is listed as having a secret without showing it, and a non-admin's PUT is refused", async () => {
  const slug = "k1391";
  const body = newCredential(slug);
  const refused = await stranger("PUT", credentials, body);
  assert.equal(refused.status, 403, JSON.stringify(refused.json));
  assert.equal(await listedCredential(slug), undefined);

  const added = await admin("PUT", credentials, body);
  assert.equal(added.status, 200, JSON.stringify(added.json));
  const config = await admin("GET", `/scopes/${ORG}`);
  assert.equal(config.status, 200);
  assert.equal((await listedCredential(slug))?.hasSecret, true);
  assert.ok(!JSON.stringify(config.json).includes(body.secret));
});

test("PRM-1671: the admin lists of conversations and audit records take a fractional limit, and conversations a malformed cursor", async () => {
  for (const person of ["U1", "U2"]) {
    const turn = await built.app.turn({
      surface: "test",
      actor: { externalId: person },
      conversation: { kind: "dm", threadRef: `dm:${person}:p1671` },
      text: "hello",
    });
    assert.equal(turn.status, "ok");
  }
  const cut = await admin("GET", `/sessions?scope=${ORG}&limit=1.9`);
  assert.equal(cut.status, 200, JSON.stringify(cut.json));
  assert.deepEqual([cut.json.limit, cut.json.sessions.length], [1, 1]);
  const audit = await admin("GET", `/audit?scope=${ORG}&limit=2.5`);
  assert.equal(audit.status, 200, JSON.stringify(audit.json));
  const odd = await admin("GET", `/sessions?scope=${ORG}&cursor=not-a-cursor`);
  assert.equal(odd.status, 200, JSON.stringify(odd.json));
});

test("PRM-669: a non-admin cannot remove the installed Slack app, and it keeps its bot token", async () => {
  await built.slackInstallation.set({
    botToken: "xoxb-plain-plain",
    appToken: "xapp-plain-plain",
    updatedBy: ADMIN,
  });
  const token = async () => (await built.slackInstallation.get())?.botToken;

  const refused = await stranger("DELETE", "/slack-installation");
  assert.equal(refused.status, 403, JSON.stringify(refused.json));
  assert.equal(await token(), "xoxb-plain-plain");
  const removed = await admin("DELETE", "/slack-installation");
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.equal(await token(), undefined);
});

test("PRM-1065: each tenant's Slack bridge token installs, receives events and reads setup status for that tenant only", async (t) => {
  const bridge = ["bridge-token-company-a", "bridge-token-company-b"] as const;
  const teams = ["TAAA", "TBBB"] as const;
  const sign = portalSigner(signingSecret, identitySecret);
  const calls: (string | null)[] = [];
  const received: [string, string][] = [];
  const install = (i: number) => ({
    botToken: `xoxb-${i}`,
    appId: "A123",
    teamId: teams[i]!,
    installId: `install-${i}`,
    installedAt: 1000,
  });
  const event = (i: number) => ({
    type: "event_callback",
    api_app_id: "A123",
    team_id: teams[i]!,
    event_id: `Ev${i}`,
    event: { type: "message", channel: "C1", user: "U1", ts: "1.0", text: "hello" },
  });

  await withoutTenant(async () => {
    const owner = createPgPool(ownerUrl(config.databaseUrl!).toString());
    const tenants = [randomUUID(), randomUUID()] as const;
    for (const [i, tenant] of tenants.entries())
      await owner.q("INSERT INTO tenants(id, settings) VALUES ($1, $2)", [
        tenant,
        JSON.stringify({ slackBridgeToken: bridge[i] }),
      ]);
    await owner.close();
    const grants = createPostgresAdminGrantStore(config.databaseUrl!);
    for (const tenant of tenants)
      await inTenant(tenant, (bound) => grants.put(bound, { principalId: ADMIN, scopeId: ORG, role: "org_admin" }));
    const slack = createManagedSlack({
      serviceUrl: "https://bridge.example",
      appId: "A123",
      store: built.slackInstallation,
      fetchImpl: (async (_url: URL, init: RequestInit) => {
        calls.push(new Headers(init.headers).get("authorization"));
        return Response.json({ companyOwned: false, appReady: true, connected: true });
      }) as typeof fetch,
    });
    const server = createServer(built.app, {
      ...testCore(built),
      managedSlack: slack,
      signingSecret,
      portalIdentitySecret: identitySecret,
      capabilitySecret: "admin-record-bridge-agent".repeat(3),
      requireSignedPortalIdentity: true,
    });
    const base = await listen(server);
    await bindBootTenant(async () => undefined);
    try {
      const post = async (path: string, token: string, body: unknown) =>
        (
          await fetch(`${base}/v1/slack/managed/${path}`, {
            method: "POST",
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body: JSON.stringify(body),
          })
        ).status;
      const holders = () => Promise.all(teams.map(async (team) => built.app.tenantFor("slack_team", team)));

      assert.equal(await post("installation", "unknown-bridge-token", install(0)), 401);
      assert.deepEqual(await holders(), [undefined, undefined]);
      assert.equal(await post("installation", bridge[0], install(0)), 202);
      assert.equal(await post("installation", bridge[1], install(1)), 202);
      assert.deepEqual(await holders(), [...tenants]);
      const stolen = { ...install(0), installId: "steal", installedAt: 2000 };
      assert.equal(await post("installation", bridge[1], stolen), 409);
      assert.deepEqual(await holders(), [...tenants]);

      for (const [i, tenant] of tenants.entries())
        await inTenant(tenant, async () => {
          const receiver = slack.receiver(`install-${i}`);
          receiver.init?.({
            processEvent: async (incoming: { body: Json; ack: () => Promise<void> }) => {
              received.push([tenant, incoming.body.team_id]);
              await incoming.ack();
            },
          } as unknown as BoltApp);
          await receiver.start(0 as never);
        });
      const deliver = (token: string, i: number) =>
        post("events", token, { installId: `install-${i}`, body: event(i) });
      const delivered = tenants.map((tenant, i) => [tenant, teams[i]]);
      assert.equal(await deliver(bridge[0], 0), 200);
      assert.equal(await deliver(bridge[1], 1), 200);
      assert.deepEqual(received, delivered);

      const warn = t.mock.method(console, "warn", () => {});
      assert.equal(await deliver(bridge[1], 0), 409);
      assert.equal(await deliver(bridge[0], 1), 409);
      assert.equal(warn.mock.calls[0]?.arguments[0], "[slack-installation] installation_mismatch");
      assert.deepEqual(JSON.parse(String(warn.mock.calls[0]?.arguments[1])), {
        teamId: teams[0],
        tenant: tenants[1],
        resolvedTenant: tenants[0],
      });
      assert.equal(await deliver("unknown-bridge-token", 0), 401);
      assert.deepEqual(received, delivered);
      warn.mock.restore();

      for (const [i, tenant] of tenants.entries()) {
        const path = "/v1/admin/slack-installation";
        const { target, headers } = sign(ADMIN, "GET", path, undefined, { t: tenant });
        calls.length = 0;
        const res = await fetch(`${base}${target}`, { headers });
        assert.equal(res.status, 200, await res.text());
        assert.deepEqual(calls, [`Bearer ${bridge[i]}`]);
      }
    } finally {
      await close(server);
      await bindBootTenant(async () => TEST_TENANT);
    }
  });
});

test("PRM-1166: an org admin reads the use of the keys the scope holds and of no other name, and a non-admin is refused", async () => {
  const slug = "k1166";
  assert.equal((await admin("PUT", credentials, newCredential(slug))).status, 200);
  used(slug, "ok", "user1166");
  used("unheld1166", "ok", "outsider1166");
  await recorded(slug, 1);
  await recorded("unheld1166", 1);

  const refused = await stranger("GET", usage);
  assert.equal(refused.status, 403, JSON.stringify(refused.json));
  assert.ok(!JSON.stringify(refused.json).includes("user1166"));
  const { row, text } = await usageOf(slug);
  assert.deepEqual([row?.usageCount, row?.recentUsagePrincipals], [1, ["user1166"]]);
  assert.doesNotMatch(text, /unheld1166|outsider1166/);
});

test("PRM-1167: 5000 denied calls do not push the one allowed call out of the admin's usage view", async () => {
  const slug = "k1167";
  assert.equal((await admin("PUT", credentials, newCredential(slug))).status, 200);
  used(slug, "ok", "user1167");
  await recorded(slug, 1);
  for (let i = 0; i < 5000; i += 1) used(slug, "denied", "attacker1167");
  await recorded(slug, 5001);

  const { row } = await usageOf(slug);
  assert.deepEqual([row?.usageCount, row?.usageTruncated], [1, false]);
});

test("PRM-86: an audit record stays in the database and is read at once, narrowed by scope and time, newest first", async () => {
  const write = (resource: string, at: number, channel: string) =>
    built.auditLog.record(testTenant, {
      at,
      principalId: "writer86",
      action: "probe86",
      resource,
      scopeLabel: `channel:${channel}`,
    });
  const read = async (query = "") => {
    const res = await admin("GET", `/audit?scope=channel:C86${query}`);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return (res.json.events as Json[]).filter((e) => e.action === "probe86").map((e) => e.resource);
  };
  write("first", 1000, "C86");
  write("third", 3000, "C86");
  write("elsewhere", 2500, "C86other");
  write("second", 2000, "C86");

  assert.deepEqual(await read(), ["third", "second", "first"]);
  assert.deepEqual(await read("&since=1500&until=2800"), ["second"]);
  const db = createPgPool(config.databaseUrl!);
  try {
    const rows = await db.q("SELECT resource FROM audit_log WHERE action = 'probe86' ORDER BY at");
    assert.deepEqual(
      rows.map((row) => row.resource),
      ["first", "second", "elsewhere", "third"],
    );
  } finally {
    await db.close();
  }
});

interface Reply {
  status?: number;
  body?: string;
  location?: string;
}

async function localEndpoint(answer: (pageToken: string) => Reply) {
  const seen: { key: unknown; bearer: unknown; token: string }[] = [];
  const server = createHttpServer((req, res) => {
    const token = new URL(req.url ?? "", "http://endpoint").searchParams.get("pageToken") ?? "";
    seen.push({ key: req.headers["x-goog-api-key"], bearer: req.headers.authorization, token });
    const { status = 200, body = "{}", location } = answer(token);
    res.writeHead(status, { "content-type": "application/json", ...(location ? { location } : {}) });
    res.end(body);
  });
  return { seen, server, url: `${await listen(server)}/v1beta` };
}

const generative = (name: string, extra: Json = {}) => ({
  name,
  supportedGenerationMethods: ["generateContent"],
  ...extra,
});
const page = (models: unknown[], nextPageToken?: string): Reply => ({
  body: JSON.stringify({ models, nextPageToken }),
});

test("PRM-408: a Google provider added with a key and no models gets the endpoint's usable models, and every failed listing or bad entry is refused for its own reason", async () => {
  const KEY = "plain gemini key";
  const listing = (token: string) =>
    token === ""
      ? page(
          [
            generative("models/gemini-full", {
              displayName: "Gemini Full",
              inputTokenLimit: 1048576,
              outputTokenLimit: 65536,
              thinking: true,
            }),
            { name: "models/embedding-only", supportedGenerationMethods: ["embedContent"] },
            generative("models/gpt-4o"),
            null,
            7,
          ],
          "two",
        )
      : page([
          generative("models/gemini-full"),
          generative("models/"),
          generative("models/ spaced"),
          generative("models/tail "),
          generative("models/a|b"),
          generative("models/a\nb"),
          generative("models/a\rb"),
          generative("models/pipe-name", { displayName: "A | B" }),
          generative("models/line-name", { displayName: "A\nB" }),
        ]);
  let answer: (token: string) => Reply = listing;
  const endpoint = await localEndpoint((token) => answer(token));
  const sink = await localEndpoint(() => page([generative("models/from-sink")]));
  const closed = await localEndpoint(() => ({}));
  await close(closed.server);

  const provider = (id: string) => `/custom-providers/${id}`;
  const save = (id: string, body: Json = {}) =>
    admin("PUT", provider(id), {
      name: id,
      protocol: "google",
      baseUrl: endpoint.url,
      models: [],
      apiKey: KEY,
      ...body,
    });
  const stored = async (id: string) => {
    const res = await admin("GET", "/custom-providers");
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return (res.json.providers as Json[]).find((entry) => entry.id === id)?.models;
  };
  const accepted = async (id: string, body: Json = {}) => {
    const res = await save(id, body);
    assert.equal(res.status, 200, JSON.stringify(res.json));
  };
  const refused = async (error: string, message: RegExp, id: string, body: Json = {}) => {
    const before = await stored(id);
    const res = await save(id, body);
    assert.deepEqual([res.status, res.json.error], [400, error], JSON.stringify(res.json));
    assert.match(res.json.message, message);
    assert.deepEqual(await stored(id), before);
  };
  const listed = [
    { id: "gemini-full", name: "Gemini Full", contextWindow: 1048576, maxTokens: 65536, reasoning: true },
    { id: "gpt-4o" },
    { id: "pipe-name" },
    { id: "line-name" },
  ];

  try {
    await accepted("gem408");
    assert.deepEqual(await stored("gem408"), listed);
    assert.deepEqual(
      endpoint.seen,
      ["", "two"].map((token) => ({ key: KEY, bearer: undefined, token })),
    );
    await accepted("gem408b");
    const choices = await signed(ADMIN, "GET", `/v1/runtime-config?principalId=${ADMIN}&scopeId=personal:${ADMIN}`);
    assert.equal(choices.status, 200, JSON.stringify(choices.json));
    for (const id of ["gem408", "gem408b"])
      for (const model of listed) assert.ok(choices.json.models.includes(`custom/${id}/${model.id}`), model.id);
    assert.equal(choices.json.modelCatalog["custom/gem408/gpt-4o"]?.provider, "gem408");

    endpoint.seen.length = 0;
    await accepted("gem408", { apiKey: undefined });
    assert.deepEqual(
      endpoint.seen.map((s) => s.key),
      [KEY, KEY],
    );
    assert.equal((await admin("DELETE", provider("gem408b"))).status, 200);
    endpoint.seen.length = 0;
    await refused("bad_request", /at least one model is required/, "gem408b", { apiKey: undefined });
    await refused("bad_request", /at least one model is required/, "gem408c", { validate: false });
    await accepted("gem408c", { validate: false, models: [{ id: "typed" }] });
    assert.equal(endpoint.seen.length, 0);

    const given = { models: [{ id: "typed" }] };
    const badKey = [
      { status: 401, body: "KEY_REFUSED_401" },
      { status: 403, body: "KEY_REFUSED_403" },
      { status: 400, body: `{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}` },
    ];
    for (const reply of badKey) {
      answer = () => reply;
      const named = new RegExp(`http ${reply.status} .*(KEY_REFUSED_${reply.status}|API_KEY_INVALID)`);
      await refused("invalid_api_key", named, "gem408");
      await refused("invalid_api_key", named, "gem408", given);
    }
    const otherErrors = [
      { status: 500, body: "boom-500" },
      { status: 404, body: "boom-404" },
      { status: 400, body: `{"error":{"message":"API_KEY_INVALID","details":[{"reason":"OTHER"}]}}` },
    ];
    for (const reply of otherErrors) {
      answer = () => reply;
      const named = new RegExp(`did not return its model list \\(http ${reply.status} `);
      await refused("bad_request", named, "gem408");
      await refused("bad_request", named, "gem408", given);
    }
    answer = () => ({ status: 302, location: `${sink.url}/models` });
    await refused("bad_request", /did not return its model list \(.*(fetch failed|redirect)/, "gem408");
    await refused("bad_request", /did not return its model list \(.*(fetch failed|redirect)/, "gem408", given);
    assert.deepEqual(sink.seen, []);
    await refused("bad_request", /did not return its model list \(.+\)/, "gem408", { baseUrl: closed.url });
    await refused("bad_request", /did not return its model list \(.+\)/, "gem408", { baseUrl: closed.url, ...given });
    for (const [body, cause] of [
      ["not json", /did not return its model list \(.*JSON/],
      ["null", /did not return its model list \(the response is not an object\)/],
    ] as const) {
      answer = () => ({ body });
      await refused("bad_request", cause, "gem408");
    }

    const embedding = { name: "models/embedding-only", supportedGenerationMethods: ["embedContent"] };
    let pages = 0;
    for (const endless of [() => page([generative("models/one")], "again"), () => page([], `empty-${++pages}`)]) {
      answer = endless;
      endpoint.seen.length = 0;
      await refused("bad_request", /kept paging its model list without an end/, "gem408");
      assert.equal(endpoint.seen.length, 20);
    }
    answer = (token) => page([generative(`models/m${token || 0}`)], Number(token) < 19 ? `${Number(token) + 1}` : "");
    await accepted("gem408d");
    assert.equal((await stored("gem408d"))!.length, 20);
    answer = () => page([embedding]);
    await refused("bad_request", /listed no models that support generateContent/, "gem408");
    answer = () => page([generative("models/a|b"), generative("models/ c")]);
    await refused("bad_request", /listed 2 models that support generateContent, but none of their ids/, "gem408");

    const protocols = ["openai", "openai-responses", "anthropic", "google", "ollama"];
    const resolveKey = built.customProviders!.resolveKey;
    let reads = 0;
    built.customProviders!.resolveKey = async (id) => {
      reads += 1;
      return resolveKey.call(built.customProviders, id);
    };
    endpoint.seen.length = 0;
    const badUrls = [
      "not a url",
      "ftp://127.0.0.1/v1",
      `${endpoint.url}?alt=json`,
      `${endpoint.url}?`,
      `${endpoint.url}#`,
    ];
    for (const baseUrl of badUrls)
      for (const protocol of protocols) {
        await refused("bad_request", /baseUrl/, "gem408", { protocol, baseUrl });
        await refused("bad_request", /baseUrl/, "gem408", { protocol, baseUrl, apiKey: undefined });
      }
    built.customProviders!.resolveKey = resolveKey;
    assert.deepEqual([reads, endpoint.seen.length], [0, 0]);

    const long = "x".repeat(1000);
    const many = Array.from({ length: 300 }, (_, i) => ({ id: `${long}${i}`, name: long }));
    for (const protocol of protocols) {
      const check = { protocol, validate: false };
      for (const id of ["a|b", "a\nb", "a\rb", " a", "a "])
        await refused("bad_request", /every model needs an id/, "gem408e", { ...check, models: [{ id }] });
      for (const name of ["a|b", "a\nb", "a\rb"])
        await refused("bad_request", /name must not contain/, "gem408e", { ...check, models: [{ id: "a", name }] });
      await accepted("gem408e", { ...check, models: many });
      assert.deepEqual(await stored("gem408e"), many);
    }
  } finally {
    await close(endpoint.server);
    await close(sink.server);
  }
});
