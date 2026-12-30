import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "../src/api/server.ts";
import { webMeConfig } from "../src/api/routes/web-me.ts";
import { sharedChatScope } from "../src/sessions/shared-chat.ts";
import { personalScope } from "../src/types.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { close, listen } from "./support/http-server.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";

const ADMIN = "admin-alice";
const { built, signingSecret, signed, agentTurn, send } = signedServer("seeds-and-shared-chat", {
  config: { adminGrants: `${ADMIN}:org_admin` },
});

const web = createServer(built.app, {
  ...testCore(built),
  ...browserSessionDeps,
  signingSecret,
  web: { events: {} as never, me: webMeConfig({}), shell: { release: async () => undefined } as never },
});
let webBase = "";
before(async () => {
  webBase = await listen(web);
});
after(() => close(web));

test("PRM-1455: an admin's activity seeds are the organization's welcome until cleared, and a refused write names what is wrong and changes nothing", async () => {
  const welcome = async () => {
    const res = await fetch(`${webBase}/me`, { headers: { cookie: browserSessionCookie("bob@example.com") } });
    const body = (await res.json()) as Json;
    assert.equal(res.status, 200, JSON.stringify(body));
    return "welcome" in body ? body.welcome : "none";
  };
  const write = (seeds: Json | null, scope = "org:default-org", person = ADMIN) =>
    signed(person, "PUT", `/v1/admin/scopes/${encodeURIComponent(scope)}/activity-seeds`, {
      principalId: person,
      seeds,
    });
  const idea = { id: "crm", icon: "📇", title: "Track the pilots", prompt: "Track the pilots" };
  const seeds = { apps: {}, activities: [idea] };

  assert.equal(await welcome(), "none");
  assert.equal((await write(seeds, undefined, "bob@example.com")).status, 403);
  assert.equal(await welcome(), "none");
  const saved = await write(seeds);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(await welcome(), seeds);

  const bare = await write({ activities: [idea, { id: "bare", title: "No icon", prompt: "No icon" }] });
  assert.equal(bare.status, 400, JSON.stringify(bare.json));
  assert.match(JSON.stringify(bare.json), /seeds\.activities\.1\.icon: /);
  const personal = await write({ activities: [{ ...idea, id: "own" }] }, "personal:bob@example.com");
  assert.equal(personal.status, 400, JSON.stringify(personal.json));
  assert.match(JSON.stringify(personal.json), /org-wide/);
  assert.deepEqual(await welcome(), seeds);

  assert.equal((await write(null)).status, 200);
  assert.equal(await welcome(), "none");
});

test("PRM-1751: when a person is taken out of a shared chat, their scheduled run there is gone at its next time and the others' runs stay", async (t) => {
  await seedMembers(built.app, [testMember("owner"), testMember("member"), testMember("teammate")]);
  const threadRef = `web:owner:${randomUUID()}`;
  const chat = await built.sessions.getOrCreateByThread(threadRef, "dm", personalScope("owner"), undefined, "web");
  await built.sessions.addParticipant(chat.id, "owner");
  const added = await signed("owner", "POST", `/v1/sessions/${chat.id}/participants`, {
    principalId: "owner",
    memberIds: ["member", "teammate"],
    audience: ["member", "teammate"],
  });
  assert.equal(added.status, 200, JSON.stringify(added.json));

  const scope = sharedChatScope(threadRef);
  const scopeVersion = (await built.sharedChats.directory.version(threadRef))!;
  const schedule = async (person: string) => {
    const { token } = await agentTurn(person, scope, { scopeVersion });
    const body = { schedule: { everyMs: 3_600_000, firstFireAt: Date.now() + 500 }, action: `digest of ${person}` };
    const headers = { "x-agent-capability": token, "content-type": "application/json" };
    const made = await send("POST", "/v1/crons", headers, JSON.stringify(body));
    assert.equal(made.status, 200, JSON.stringify(made.json));
    return made.json.cron.id as string;
  };
  const leaving = await schedule("member");
  const staying = await schedule("teammate");
  const listed = async () => {
    const { json } = await signed("owner", "GET", "/v1/crons?viewer=owner");
    const crons = [...json.crons, ...json.visible] as Json[];
    return [leaving, staying].map((id) => crons.find((cron) => cron.id === id));
  };
  assert.deepEqual(
    (await listed()).map((cron) => cron?.owner),
    ["member", "teammate"],
  );

  const removed = await signed("owner", "DELETE", `/v1/sessions/${chat.id}/participants/member`, {
    principalId: "owner",
  });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.ok((await listed()).every(Boolean));
  built.runtime.start();
  built.scheduler.start(250);
  t.after(() => built.scheduler.stop());
  await settle(async () => (await listed())[1]?.lastFiredAt);
  await settle(async () => !(await listed())[0]);
  assert.equal((await listed())[1]?.owner, "teammate");
});
