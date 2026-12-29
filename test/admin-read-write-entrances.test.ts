import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { testConfig } from "./support/test-config.ts";

type Json = Record<string, any>;

const SECRET = "admin-read-write-source".repeat(3);
const CAPABILITY_SECRET = "admin-read-write-agent".repeat(3);
const IDENTITY_SECRET = "admin-read-write-person".repeat(3);
const ADMIN = "admin-alice";
const ORG = "org:default-org";

const built = stopAtEnd(
  buildApp(
    testConfig({ signingSecret: SECRET, capabilitySecret: CAPABILITY_SECRET, adminGrants: `${ADMIN}:org_admin` }),
  ),
);
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await seedMembers(built.app, [testMember(ADMIN)]);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
});

async function send(method: string, path: string, body?: unknown) {
  const raw = body === undefined ? undefined : JSON.stringify(body);
  const target = withSourceAuthNonce(path, SECRET);
  const identity = mintPortalIdentity({ p: ADMIN, exp: Date.now() + 60_000 }, IDENTITY_SECRET);
  const headers = { ...signedHeaders(SECRET, method, target, raw), [PORTAL_IDENTITY_HEADER]: identity };
  return fetch(`${base}${target}`, { method, headers, ...(raw === undefined ? {} : { body: raw }) });
}

async function read(path: string): Promise<Json> {
  const res = await send("GET", path);
  assert.equal(res.status, 200, path);
  return (await res.json()) as Json;
}

async function put(scope: string, resource: string, body: unknown) {
  const res = await send("PUT", `/v1/admin/scopes/${scope}/${resource}`, body);
  return { status: res.status, json: (await res.json()) as Json };
}

const scopeView = (scope: string, query = "") => read(`/v1/admin/scopes/${scope}${query}`);

async function refused(scope: string, resource: string, body: unknown, status: number, message: RegExp) {
  const answer = await put(scope, resource, body);
  assert.equal(answer.status, status, JSON.stringify(body));
  assert.match(answer.json.message, message);
}

async function accepted(scope: string, resource: string, body: unknown) {
  const answer = await put(scope, resource, body);
  assert.equal(answer.status, 200, JSON.stringify([body, answer.json]));
}

async function saveDocument(id: string, mimetype: string, content: string) {
  await built.files.put({
    id,
    ownerScopeId: ORG,
    createdBy: ADMIN,
    name: id,
    path: `notes/${id}`,
    mimetype,
    data: Buffer.from(content),
    direction: "out",
  });
}

async function download(id: string) {
  const res = await send("GET", `/v1/admin/files/download?id=${id}`);
  return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()).toString("utf8") };
}

const audited = async (action: string, resource: string) =>
  (await read(`/v1/admin/audit?scope=${ORG}&action=${action}`)).events
    .filter((event: Json) => event.resource === resource)
    .map((event: Json) => [event.principalId, event.action]);

test("PRM-1168: GET /v1/admin/sessions/:id/items/:seq answers an org admin in full a tool output the transcript showed truncated", async () => {
  const session = await built.sessions.getOrCreateByThread("dm:U1:big", "dm", personalScope("U1"));
  const stdout = "x".repeat(1_000_000);
  await built.sessions.append({ sessionId: session.id }, { kind: "UserMessage", text: "list jobs" });
  await built.sessions.append(
    { sessionId: session.id },
    { kind: "ToolResult", tool: "execute", callId: "c1", body: { stdout } },
  );
  const path = `/v1/admin/sessions/${encodeURIComponent(session.id)}`;
  const shown = (await read(`${path}?scope=${ORG}`)).items.find((item: Json) => item.kind === "ToolResult");
  assert.equal(shown.truncated, true);
  assert.ok(JSON.stringify(shown).length < stdout.length / 10);
  const full = await read(`${path}/items/${shown.seq}?scope=${ORG}`);
  assert.equal(full.item.body.stdout, stdout);
});

test("PRM-1173: GET /v1/admin/files/download answers an org admin a saved document's bytes, inline or as an attachment by type", async () => {
  for (const [id, mimetype, type, disposition] of [
    ["served-txt", "text/plain", "text/plain; charset=utf-8", "inline"],
    ["served-png", "image/png", "image/png", "inline"],
    ["served-html", "text/html", "application/octet-stream", "attachment"],
    ["served-svg", "image/svg+xml", "application/octet-stream", "attachment"],
  ] as const) {
    await saveDocument(id, mimetype, `bytes of ${id}`);
    const got = await download(id);
    assert.deepEqual([got.status, got.bytes], [200, `bytes of ${id}`], id);
    assert.equal(got.headers.get("content-type"), type, id);
    assert.equal(got.headers.get("content-disposition")?.split(";")[0], disposition, id);
    if (id === "served-png") assert.equal(got.headers.get("content-security-policy"), "sandbox");
  }
  await saveDocument("served-csv", "text/csv", "bytes of served-csv");
  const csv = await download("served-csv");
  assert.deepEqual([csv.status, csv.bytes], [200, "bytes of served-csv"]);
});

test("PRM-1174: an org admin's file read is audited as file.read, and downloads leave file.view and file.download", async () => {
  await saveDocument("audited-read", "text/plain", "buy milk");
  assert.equal((await read("/v1/admin/files/read?id=audited-read")).content, "buy milk");
  assert.deepEqual(await audited("file.read", "notes/audited-read"), [[ADMIN, "file.read"]]);
  for (const [id, mimetype, action] of [
    ["audited-txt", "text/plain", "file.view"],
    ["audited-png", "image/png", "file.view"],
    ["audited-html", "text/html", "file.download"],
    ["audited-svg", "image/svg+xml", "file.download"],
  ] as const) {
    await saveDocument(id, mimetype, "body");
    assert.equal((await download(id)).status, 200);
    assert.deepEqual(await audited(action, `notes/${id}`), [[ADMIN, action]]);
  }
});

test("PRM-1447: an admin's PUT of the organization's SOUL is read back with the next version and its history, and a PUT from an older version answers 409", async () => {
  const older = (await scopeView(ORG)).soulVersion;
  await accepted(ORG, "soul", { content: "be excellent", expectedVersion: older });
  const saved = await scopeView(ORG);
  assert.equal(saved.soul, "be excellent");
  assert.equal(saved.soulVersion, older + 1);
  assert.equal(saved.soulHistory[0].content, "be excellent");
  assert.equal(saved.soulHistory[0].updatedBy, ADMIN);

  await refused(ORG, "soul", { content: "overwrite", expectedVersion: older }, 409, /changed after this draft/);
  const kept = await scopeView(ORG);
  assert.deepEqual([kept.soul, kept.soulVersion], ["be excellent", older + 1]);
  await accepted(ORG, "soul", { content: "overwrite", expectedVersion: older + 1 });
  assert.equal((await scopeView(ORG)).soul, "overwrite");
});

test("PRM-1448: a channel has no base model until an admin sets one, an empty model clears it, and an unknown model answers 400", async () => {
  const channel = "channel:C-model";
  const own = async () => (await scopeView(channel)).baseModel;
  assert.equal(await own(), null);
  await refused(channel, "base-model", { modelId: "not-a-model" }, 400, /unknown model id/);
  assert.equal(await own(), null);
  await accepted(channel, "base-model", { modelId: "claude-opus-4-8" });
  assert.equal(await own(), "claude-opus-4-8");
  await accepted(channel, "base-model", { modelId: "" });
  assert.equal(await own(), null);
});

test("PRM-1449: a channel's ambient policy is empty until an admin PUTs one, and refused PUTs answer 400 or 409", async () => {
  const channel = "channel:C-ambient";
  const policy = async () => (await scopeView(channel)).ambientPolicy;
  const empty = await policy();
  assert.deepEqual([empty.orders, empty.bots, empty.ambientEnabled], ["", {}, null]);

  const orders = "flag anything about the Q3 launch";
  const bots = { B01GH: { name: "GitHub" }, U03BOT: {} };
  await refused(ORG, "ambient-policy", { orders, bots }, 400, /channel and group scopes only/);
  await refused(channel, "ambient-policy", { orders, bots: { "GitHub App": {} } }, 400, /bot IDs .*not names/);
  assert.deepEqual(await policy(), empty);
  await accepted(channel, "ambient-policy", { orders, bots });
  const saved = await policy();
  assert.deepEqual([saved.orders, saved.bots], [orders, bots]);

  const edit = { orders: "updated", bots: {} };
  await refused(channel, "ambient-policy", { ...edit, baseUpdatedAt: saved.updatedAt - 1 }, 409, /changed since/);
  assert.deepEqual(await policy(), saved);
  await accepted(channel, "ambient-policy", { ...edit, baseUpdatedAt: saved.updatedAt });
  const updated = await policy();
  assert.deepEqual([updated.orders, updated.bots], ["updated", {}]);
});

test("PRM-1451: the organization's cron, subagent and fallback runtimes are read back as PUT, cleared one at a time, and bad PUTs answer 400", async () => {
  const purposes = ["cron", "subagent", "fallback"] as const;
  const stored = async () => {
    const view = await scopeView(ORG, "?view=models");
    return purposes.map((purpose) => view[`${purpose}Runtime`]);
  };
  const choice = { modelId: "claude-opus-5", effortLevel: "low", fastMode: true };
  const slow = { modelId: "claude-fable-5", effortLevel: "low", fastMode: false };
  for (const [index, purpose] of purposes.entries()) {
    const resource = `${purpose}-runtime`;
    const others = purposes.map((other) => (other === purpose ? null : choice));
    for (const each of purposes) await accepted(ORG, `${each}-runtime`, choice);

    await refused(personalScope("alice"), resource, slow, 400, /org-wide/);
    await refused(ORG, resource, { ...slow, modelId: "invalid" }, 400, /model invalid is not supported/);
    await refused(ORG, resource, { ...slow, effortLevel: "invalid" }, 400, /requires effortLevel/);
    await refused(ORG, resource, { ...slow, fastMode: true }, 400, /fast mode is not supported/);
    assert.deepEqual(await stored(), [choice, choice, choice]);
    await accepted(ORG, resource, slow);
    assert.deepEqual((await stored())[index], slow);

    for (const clearing of [{ inherit: true }, null]) {
      await accepted(ORG, resource, choice);
      assert.deepEqual((await stored())[index], choice);
      await accepted(ORG, resource, clearing);
      assert.deepEqual(await stored(), others);
    }
  }
});
