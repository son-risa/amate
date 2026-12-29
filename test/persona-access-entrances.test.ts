import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import type { PersonaResult } from "../src/personas/persona-service.ts";
import { scopeId } from "../src/types.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { liveRunStore } from "./support/live-run.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

const SECRET = "persona-access-entrance-source".repeat(2);
const CAPABILITY_SECRET = "persona-access-entrance-agent".repeat(2);
const IDENTITY_SECRET = "persona-access-entrance-person".repeat(2);
const ALICE = "U_ALICE";
const BOB = "U_BOB";
const CAROL = "U_CAROL";
const DAVE = "U_DAVE";
const FORBIDDEN = { error: "forbidden", message: "your role on this persona does not allow that" };

const built = buildApp(testConfig({ signingSecret: SECRET, capabilitySecret: CAPABILITY_SECRET }));
const personas = built.app.personas!;
const server = createServer(built.app, {
  ...testCore(built),
  runs: liveRunStore(built.runs),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
let base = "";
let previousAda: string | undefined;

before(async () => {
  await seedMembers(
    built.app,
    [ALICE, BOB, CAROL, DAVE].map((person) => testMember(person)),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
});

async function call(person: string, method: string, path: string, body?: Record<string, unknown>) {
  const query = body ? "" : `?principalId=${person}`;
  const raw = body ? JSON.stringify({ principalId: person, ...body }) : undefined;
  const target = withSourceAuthNonce(`${path}${query}`, SECRET);
  const res = await fetch(`${base}${target}`, {
    method,
    headers: {
      ...signedHeaders(SECRET, method, target, raw),
      [PORTAL_IDENTITY_HEADER]: mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET),
    },
    ...(raw ? { body: raw } : {}),
  });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

function ok<T>(result: PersonaResult<T>): T {
  assert.equal(result.status, "ok", JSON.stringify(result));
  return (result as { value: T }).value;
}

const holds = (person: string, role: "owner" | "write" | "read") => ({ scopeId: scopeId("personal", person), role });

async function newAda() {
  if (previousAda) await personas.remove(testTenant, ALICE, previousAda, () => {});
  const { id } = ok(await personas.create(ALICE, { name: "Ada", description: "kept", instructions: "one" }));
  previousAda = id;
  ok(await personas.setAccess(ALICE, id, [holds(ALICE, "owner"), holds(BOB, "write"), holds(CAROL, "read")]));
  return { id, path: `/v1/personas/${id}`, detail: () => personas.detail(ALICE, id) };
}

const rows = async (action: string, resource: string) =>
  (await built.auditLog.events(testTenant))
    .filter((e) => e.action === action && e.resource === resource)
    .map((e) => [e.principalId, e.resource]);

const assertNotFound = (answer: Awaited<ReturnType<typeof call>>) =>
  assert.deepEqual([answer.status, answer.json.error], [404, "not_found"]);

test("PRM-960: GET /v1/personas answers 200 with no personas to U_DAVE, who holds no role on U_ALICE's persona Ada, and 200 listing Ada with the role read to U_CAROL, who reads Ada", async () => {
  await newAda();
  assert.deepEqual(await call(DAVE, "GET", "/v1/personas"), { status: 200, json: { personas: [] } });
  const shown = await call(CAROL, "GET", "/v1/personas");
  assert.equal(shown.status, 200);
  assert.deepEqual(
    shown.json.personas.map((p: { name: string; role: string }) => [p.name, p.role]),
    [["Ada", "read"]],
  );
});

test("PRM-961: GET /v1/personas/:id of U_ALICE's persona Ada answers 404 not_found to U_DAVE, who holds no role on Ada, and 200 with Ada and the role read to U_CAROL, who reads Ada", async () => {
  const ada = await newAda();
  assertNotFound(await call(DAVE, "GET", ada.path));
  const shown = await call(CAROL, "GET", ada.path);
  assert.equal(shown.status, 200);
  assert.deepEqual([shown.json.persona.name, shown.json.persona.role], ["Ada", "read"]);
});

test("PRM-963: PATCH /v1/personas/:id of U_ALICE's persona Ada answers 403 forbidden to U_CAROL, who only reads Ada, leaves Ada's detail as it was and writes no persona.update audit row, while U_BOB, a writer, gets 200 with the new description and one persona.update row naming U_BOB and Ada", async () => {
  const ada = await newAda();
  const before = await ada.detail();
  const edit = (person: string) => call(person, "PATCH", ada.path, { description: "edited" });
  assert.deepEqual(await edit(CAROL), { status: 403, json: FORBIDDEN });
  assert.deepEqual(await ada.detail(), before);
  assert.deepEqual(await rows("persona.update", ada.id), []);
  const edited = await edit(BOB);
  assert.equal(edited.status, 200);
  assert.equal(edited.json.persona.description, "edited");
  assert.deepEqual(await rows("persona.update", ada.id), [[BOB, ada.id]]);
});

test("PRM-964: DELETE /v1/personas/:id of U_ALICE's persona Ada answers 403 forbidden to U_BOB, a writer, leaves Ada's detail as it was and writes no persona.delete audit row, while U_ALICE, the owner, gets 200 with deleted true, Ada is gone and one persona.delete row names U_ALICE and Ada", async () => {
  const ada = await newAda();
  const before = await ada.detail();
  const remove = (person: string) => call(person, "DELETE", ada.path, {});
  assert.deepEqual(await remove(BOB), { status: 403, json: FORBIDDEN });
  assert.deepEqual(await ada.detail(), before);
  assert.deepEqual(await rows("persona.delete", ada.id), []);
  assert.deepEqual(await remove(ALICE), { status: 200, json: { deleted: true } });
  assert.equal((await ada.detail()).status, "not_found");
  assert.deepEqual(await rows("persona.delete", ada.id), [[ALICE, ada.id]]);
});

test("PRM-965: POST /v1/personas/:id/versions/:version/restore of U_ALICE's persona Ada answers 403 forbidden to U_CAROL, who only reads Ada, restoring version 1, and 404 not_found to U_BOB, a writer, restoring version 9, which Ada never had, and Ada's detail stays as it was; U_BOB's restore of version 1 then answers 200 with version 3 and the instructions of version 1", async () => {
  const ada = await newAda();
  ok(await personas.update(BOB, ada.id, { instructions: "two" }));
  const before = await ada.detail();
  const restore = (person: string, version: number) =>
    call(person, "POST", `${ada.path}/versions/${version}/restore`, {});
  assert.deepEqual(await restore(CAROL, 1), { status: 403, json: FORBIDDEN });
  assertNotFound(await restore(BOB, 9));
  assert.deepEqual(await ada.detail(), before);
  const restored = await restore(BOB, 1);
  assert.equal(restored.status, 200);
  assert.deepEqual([restored.json.persona.version, restored.json.persona.instructions], [3, "one"]);
});

test("PRM-966: PUT /v1/personas/:id/access on U_ALICE's persona Ada that gives U_CAROL write answers 403 forbidden to U_BOB, a writer, leaves Ada's detail as it was and writes no persona.access.set audit row, while the same change from U_ALICE, the owner, answers 200, gives U_CAROL write and writes one row naming U_ALICE and Ada", async () => {
  const ada = await newAda();
  const before = await ada.detail();
  const access = [holds(ALICE, "owner"), holds(BOB, "write"), holds(CAROL, "write")];
  const share = (person: string) => call(person, "PUT", `${ada.path}/access`, { access });
  assert.deepEqual(await share(BOB), { status: 403, json: FORBIDDEN });
  assert.deepEqual(await ada.detail(), before);
  assert.deepEqual(await rows("persona.access.set", ada.id), []);
  assert.equal((await share(ALICE)).status, 200);
  assert.equal(ok(await personas.detail(CAROL, ada.id)).role, "write");
  assert.deepEqual(await rows("persona.access.set", ada.id), [[ALICE, ada.id]]);
});

test("PRM-969: PUT /v1/sessions/:id/persona with U_ALICE's persona Ada answers 404 not_found to U_CAROL, who reads Ada, for U_ALICE's DM, which U_CAROL cannot see, and to U_DAVE, who holds no role on Ada, for U_DAVE's own DM; both DMs keep no persona and no session.persona.set audit row is written, while U_ALICE's PUT on U_ALICE's DM answers 200, the DM wears Ada and one row names U_ALICE and that DM", async () => {
  const ada = await newAda();
  const dm = async (person: string) => {
    const turn = await built.app.turn({
      surface: "test",
      actor: { externalId: person },
      conversation: { kind: "dm", threadRef: `dm:${person}:entrance` },
      text: "hello",
    });
    assert.equal(turn.status, "ok");
    return turn.sessionId!;
  };
  const aliceDm = await dm(ALICE);
  const daveDm = await dm(DAVE);
  const wear = (person: string, sessionId: string) =>
    call(person, "PUT", `/v1/sessions/${sessionId}/persona`, { personaId: ada.id });
  const worn = async (sessionId: string) => (await built.sessions.get(sessionId))?.personaId;
  const allRows = async () =>
    (await built.auditLog.events(testTenant)).filter((e) => e.action === "session.persona.set");

  assertNotFound(await wear(CAROL, aliceDm));
  assertNotFound(await wear(DAVE, daveDm));
  assert.equal(await worn(aliceDm), undefined);
  assert.equal(await worn(daveDm), undefined);
  assert.deepEqual(await allRows(), []);

  assert.equal((await wear(ALICE, aliceDm)).status, 200);
  assert.equal(await worn(aliceDm), ada.id);
  assert.deepEqual(await rows("session.persona.set", aliceDm), [[ALICE, aliceDm]]);
  assert.equal((await allRows()).length, 1);

  ok(await personas.setAccess(ALICE, ada.id, [holds(ALICE, "owner"), holds(DAVE, "read")]));
  assert.equal((await wear(DAVE, daveDm)).status, 200);
});
