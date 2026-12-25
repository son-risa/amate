import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { canAdministerLoop } from "../../../../src/api/loop-administration.ts";
import { webhookRoutes } from "../../../../src/api/routes/webhooks.ts";
import type { ApiCtx } from "../../../../src/api/routes/route.ts";
import type { Webhook } from "../../../../src/triggers/types.ts";
import { scopeId } from "../../../../src/types.ts";

const project = scopeId("team", "p1");
const hooks = [
  { id: "w-own", owner: "bob@example.com", ownerScopeId: scopeId("personal", "bob@example.com") },
  { id: "w-proj", owner: "bob@example.com", ownerScopeId: project },
  { id: "w-proj-alt", owner: "bob.alt@example.com", ownerScopeId: project },
].map((w) => ({ ...w, action: "triage", verification: { scheme: "github" }, enabled: true, createdAt: 1 }) as Webhook);

const roster = new Map([
  ["bob@example.com", { principalId: "bob@example.com", slackId: "U1" }],
  ["bob.alt@example.com", { principalId: "bob.alt@example.com", slackId: "U1" }],
  ["carol@example.com", { principalId: "carol@example.com" }],
  ["admin-alice@example.com", { principalId: "admin-alice@example.com" }],
]);
const members = new Set(["bob@example.com", "carol@example.com", "admin-alice@example.com", "dave@example.com"]);
const app = {
  listWebhooks: async () => hooks,
  directoryMembersFor: async (): Promise<never> => {
    throw new Error("identity refresh failed");
  },
  directoryRowsFor: async (ids: readonly string[]) =>
    new Map(
      ids.flatMap((id) =>
        roster.has(id) ? [[id, { ...roster.get(id)!, displayName: id, type: "human" }] as const] : [],
      ),
    ),
  membershipControlsScope: async (scope: string) => scope === project,
  managesScope: async (actorId: string, scope: string) => scope === project && members.has(actorId),
  samePerson: async (a: string, b: string) => a === b,
  isOrgAdmin: async (id: string) => id === "admin-alice@example.com",
  loopAdministration: async (actor: { actorId: string }, loops: readonly Webhook[], scopeManagers = false) =>
    Promise.all(loops.map((loop) => canAdministerLoop(app, loop, actor, scopeManagers))),
};

const list = webhookRoutes.find((r) => "method" in r && r.method === "GET" && r.path === "/v1/webhooks")!;

async function canEditAs(viewer: string): Promise<Record<string, boolean>> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://core.test");
    void list.handle({
      req,
      res,
      url,
      app,
      deps: {
        publicUrl: "https://core.test",
        control: {
          listWebhooks: async (actor: { actorId: string }) => {
            const allowed = await app.loopAdministration(actor, hooks, true);
            return hooks.filter((_hook, index) => allowed[index]);
          },
        },
      },
      params: {},
      body: undefined,
      capability: null,
      actor: { p: viewer },
    } as unknown as ApiCtx);
  });
  server.listen(0);
  await once(server, "listening");
  try {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/webhooks`);
    const { webhooks } = (await r.json()) as { webhooks: { id: string; canEdit: boolean }[] };
    return Object.fromEntries(webhooks.map((w) => [w.id, w.canEdit]));
  } finally {
    server.close();
  }
}

test("the webhook list marks canEdit true for bob on his own webhooks, including one owned under a second address whose roster row carries his Slack ID, while the sign-in roster lookup is failing, and false on bob's project webhook for carol, a project member who does not own it", async () => {
  assert.deepEqual(await canEditAs("bob@example.com"), { "w-own": true, "w-proj": true, "w-proj-alt": true });
  assert.deepEqual(await canEditAs("carol@example.com"), { "w-proj": false, "w-proj-alt": false });
});

test("the webhook list marks canEdit false on bob's project webhook for admin-alice, a project member who is an org admin and does not own it", async () => {
  assert.deepEqual(await canEditAs("admin-alice@example.com"), { "w-proj": false, "w-proj-alt": false });
});

for (const [viewer, where] of [
  ["carol@example.com", "on the roster"],
  ["dave@example.com", "missing from the roster"],
] as const) {
  test(`the webhook list reads the roster once for ${viewer}, a project member ${where}, however many of bob's project webhooks it shows`, async () => {
    hooks.push(...Array.from({ length: 5 }, (_unused, index) => ({ ...hooks[1]!, id: `w-proj-${index}` })));
    const { isOrgAdmin, directoryRowsFor } = app;
    const asked = { admin: 0, directory: 0 };
    app.isOrgAdmin = async (id) => (asked.admin++, isOrgAdmin(id));
    app.directoryRowsFor = async (ids) => (asked.directory++, directoryRowsFor(ids));
    try {
      assert.equal(Object.values(await canEditAs(viewer)).filter((canEdit) => !canEdit).length, 7);
      assert.deepEqual(asked, { admin: 0, directory: 1 });
    } finally {
      hooks.splice(3);
      Object.assign(app, { isOrgAdmin, directoryRowsFor });
    }
  });
}
