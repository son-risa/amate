import { testTenant } from "./support/test-tenant.ts";
import "./support/auto-fake-sprites.ts";
import { test, mock, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { createMockAgent } from "./support/mock-agent.ts";
import type { AgentTurnInput } from "../src/agent/agent.ts";
import { signedHeaders } from "../plugins/chassis/src/core-client.ts";
import { testConfig } from "./support/test-config.ts";

mock.module("./support/mock-agent.ts", {
  namedExports: {
    createMockAgent: () => {
      const h = createMockAgent();
      const run = h.runTurn;
      h.runTurn = async (turn: AgentTurnInput) => {
        const match = /!proof (\{[^\n]+\})/.exec(turn.input);
        if (!match) return run(turn);
        const command = JSON.parse(match[1]!) as {
          id?: string;
          ownerAuth?: boolean;
          command: string;
          credentials?: string[];
        };
        await turn.emit({ kind: "UserMessage", text: turn.input });
        let reply: string;
        try {
          const out = await turn.tools.execute(command.command, {
            ...(command.id ? { sandboxId: command.id } : {}),
            ...(command.ownerAuth ? { ownerAuth: true } : {}),
            ...(command.credentials ? { credentials: command.credentials } : {}),
          });
          reply = out.stdout.trim() || out.stderr.trim();
        } catch (e) {
          reply = `DENIED: ${String(e)}`;
        }
        await turn.emit({ kind: "AgentMessage", text: reply });
        return { reply };
      };
      return h;
    },
  },
});
const { buildApp, testCore } = await import("./support/build-app.ts");
const { createServer } = await import("../src/api/server.ts");
const { createPostgresReplayDedupe } = await import("../src/auth/replay-dedupe.ts");
const { testDatabaseUrl } = await import("./support/test-database.ts");
const SECRET = "synthetic-continuity-http-signing-key";
const members = ["alice", "bob"].map((id) => ({ id, type: "internal" as const }));

async function fixture(t: TestContext) {
  const b = buildApp(testConfig({ signingSecret: SECRET, memoryCapture: "off" }));
  await b.config.hydrate?.();
  await b.deploymentLayerReady();
  await b.app.upsertDirectory(
    testTenant,
    ["alice", "bob", "stranger"].map((principalId) => ({
      principalId,
      displayName: principalId,
      type: "internal" as const,
    })),
  );
  const roster = (ids: string[]) =>
    b.directory.replaceChannels(
      testTenant,
      [{ channelId: "public-room", name: "public-room", isPrivate: false }],
      ids.map((principalId) => ({ channelId: "public-room", principalId })),
    );
  await roster(["alice", "bob"]);
  await b.config.setSharingPosture("org:default-org", "open");
  const sharedSandbox = await b.sandboxResources.create("alice", "channel:public-room", "sprites", "shared-proof");
  await b.sandboxResources.setDefault("alice", "channel:public-room", sharedSandbox.id);
  const server = createServer(b.app, {
    ...testCore(),
    signingSecret: SECRET,
    replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
    scheduler: b.scheduler,
    config: b.config,
    admin: b.admin,
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    b.scheduler.stop();
    await b.runtime.stop();
  });
  const turn = async (
    text: string,
    actor = "alice",
    room = true,
    audience: { externalId: string; isExternalGuest?: boolean }[] = members.map((m) => ({ externalId: m.id })),
  ) => {
    const body = JSON.stringify({
      surface: "test",
      idempotencyKey: randomUUID(),
      actor: { externalId: actor },
      origin: { kind: "human" },
      conversation: room
        ? {
            kind: "channel",
            channelRef: "public-room",
            threadRef: `proof:${actor}`,
            audience,
            publishMembers: audience,
          }
        : { kind: "dm", threadRef: `proof-dm:${actor}` },
      text,
    });
    const response = await fetch(base + "/v1/turns", {
      method: "POST",
      headers: { ...signedHeaders(SECRET, "POST", "/v1/turns", body), "content-type": "application/json" },
      body,
    });
    const result = (await response.json()) as { status: string; reply?: string; reason?: string };
    return { ...result, http: response.status };
  };
  return { ...b, turn };
}

test("a channel member's turn reads the source another member left in the channel's computer, so sharing an app does not guard the source there", async (t) => {
  const b = await fixture(t);
  const room = await b.sandboxResources.create("alice", "channel:public-room", "sprites", "room-proof");
  const run = (cmd: string) => `!proof ${JSON.stringify({ id: room.id, command: cmd })}`;
  const wrote = await b.turn(run("mkdir -p share-test; printf app-source | tee share-test/server.js"));
  assert.equal(wrote.reply, "app-source", JSON.stringify(wrote));
  const read = await b.turn(run("cat share-test/server.js"), "bob");
  assert.equal(read.reply, "app-source", JSON.stringify(read));
  const outsider = await b.turn(run("cat share-test/server.js"), "stranger");
  assert.notEqual(outsider.reply, "app-source", "someone outside the channel does not read it");
});
