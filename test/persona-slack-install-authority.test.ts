import "./support/auto-fake-sprites.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { buildApp, testCore } from "./support/build-app.ts";
import { testConfig, TEST_CAPABILITY_SECRET } from "./support/test-config.ts";
import { scopeId } from "../src/types.ts";
import type { PersonaResult } from "../src/personas/persona-service.ts";
import { createInsecureTestServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { liveRunClaims, liveRunStore } from "./support/live-run.ts";

const OWNER = "U_OWNER";
const ADMIN = "U_ADMIN";

function ok<T>(result: PersonaResult<T>): T {
  assert.equal(result.status, "ok", JSON.stringify(result));
  return (result as { value: T }).value;
}

type Caller = { actor: string; personAuthority: boolean } | { browser: string };

async function start() {
  const built = buildApp(
    testConfig({
      dataDir: mkdtempSync(join(tmpdir(), "persona-slack-authority-")),
      signingSecret: "test-secret",
      apiBaseUrl: "https://core.example.com",
      adminGrants: `${ADMIN}:org_admin`,
    }),
  );
  const persona = ok(await built.app.personas!.create(OWNER, { name: "Ada", instructions: "the owner's persona" }));
  ok(
    await built.app.personas!.setAccess(OWNER, persona.id, [
      { scopeId: scopeId("personal", OWNER), role: "owner" },
      { scopeId: scopeId("personal", ADMIN), role: "read" },
    ]),
  );
  const reached: string[] = [];
  const core = testCore(built);
  const server = createInsecureTestServer(built.app, {
    ...core,
    capabilitySecret: TEST_CAPABILITY_SECRET,
    runs: liveRunStore(),
    slackInstallation: {
      ...core.slackInstallation,
      appStatus: async () => {
        reached.push("appStatus");
        return { configured: true };
      },
      attachHttpApp: async (input: { botToken: string; signingSecret: string }) => {
        reached.push(`attachHttpApp ${input.botToken} ${input.signingSecret}`);
        return { configured: true };
      },
      deleteApp: async (input: { deleteRemote?: boolean }) => {
        reached.push(`deleteApp deleteRemote=${input.deleteRemote}`);
      },
      createApp: async () => {
        reached.push("createApp");
        return { status: { configured: true } };
      },
    } as never,
  });
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const headersFor = async (caller: Caller): Promise<Record<string, string>> => {
    if ("browser" in caller) return {};
    const token = await mintCapabilityToken(
      {
        ...liveRunClaims(caller.actor),
        actorId: caller.actor,
        scopeId: scopeId("personal", caller.actor),
        audienceScopeId: scopeId("personal", caller.actor),
        personAuthority: caller.personAuthority,
        exp: Date.now() + CAPABILITY_TTL_MS,
      },
      TEST_CAPABILITY_SECRET,
    );
    return { "x-agent-capability": token };
  };
  const call = async (caller: Caller, method: string, path: string, body: Record<string, unknown> = {}) => {
    const principalId = "browser" in caller ? caller.browser : caller.actor;
    const url = method === "GET" ? `${base}${path}?principalId=${principalId}` : `${base}${path}`;
    const r = await fetch(url, {
      method,
      headers: { "content-type": "application/json", ...(await headersFor(caller)) },
      ...(method === "GET" ? {} : { body: JSON.stringify({ principalId, ...body }) }),
    });
    return { status: r.status, body: (await r.json()) as { error?: string } };
  };
  const paths = {
    status: ["GET", `/v1/personas/${persona.id}/slack`, {}],
    attach: ["PUT", `/v1/personas/${persona.id}/slack`, { botToken: "xoxb-new", signingSecret: "new-signing-secret" }],
    remove: ["DELETE", `/v1/personas/${persona.id}/slack?deleteRemote=true`, {}],
    create: ["POST", `/v1/personas/${persona.id}/slack/create`, {}],
  } as const;
  return {
    reached,
    hit: (caller: Caller, route: keyof typeof paths) => {
      const [method, path, body] = paths[route];
      return call(caller, method, path, body);
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

const installRoutes = ["attach", "remove", "create"] as const;

test("a turn without the person's authority reaches none of the persona's Slack app routes, status included", async () => {
  const s = await start();
  try {
    for (const route of ["status", ...installRoutes] as const) {
      const r = await s.hit({ actor: OWNER, personAuthority: false }, route);
      assert.deepEqual(
        { route, status: r.status, error: r.body.error },
        { route, status: 403, error: "authority_required" },
      );
    }
    assert.deepEqual(s.reached, []);
  } finally {
    await s.close();
  }
});

test("a persona owner who is not an org admin cannot install, replace, or remove its Slack app, even with person authority", async () => {
  const s = await start();
  try {
    for (const route of installRoutes) {
      const r = await s.hit({ actor: OWNER, personAuthority: true }, route);
      assert.deepEqual({ route, status: r.status }, { route, status: 403 });
    }
    assert.deepEqual(s.reached, []);
  } finally {
    await s.close();
  }
});

test("a persona owner who is not an org admin is refused on the browser path too", async () => {
  const s = await start();
  try {
    for (const route of installRoutes) {
      const r = await s.hit({ browser: OWNER }, route);
      assert.deepEqual({ route, status: r.status }, { route, status: 403 });
    }
    assert.deepEqual(s.reached, []);
  } finally {
    await s.close();
  }
});

test("the persona owner still reads its Slack app status", async () => {
  const s = await start();
  try {
    const viaTurn = await s.hit({ actor: OWNER, personAuthority: true }, "status");
    const viaBrowser = await s.hit({ browser: OWNER }, "status");
    assert.deepEqual([viaTurn.status, viaBrowser.status], [200, 200]);
    assert.deepEqual(s.reached, ["appStatus", "appStatus"]);
  } finally {
    await s.close();
  }
});

test("an org admin with person authority installs, replaces, and removes the persona's Slack app", async () => {
  const s = await start();
  try {
    for (const route of installRoutes) {
      const r = await s.hit({ actor: ADMIN, personAuthority: true }, route);
      assert.deepEqual({ route, status: r.status }, { route, status: 200 });
    }
    assert.deepEqual(s.reached, [
      "attachHttpApp xoxb-new new-signing-secret",
      "deleteApp deleteRemote=true",
      "appStatus",
      "createApp",
    ]);
  } finally {
    await s.close();
  }
});

test("an org admin on the browser path installs the persona's Slack app", async () => {
  const s = await start();
  try {
    const r = await s.hit({ browser: ADMIN }, "attach");
    assert.equal(r.status, 200);
    assert.deepEqual(s.reached, ["attachHttpApp xoxb-new new-signing-secret"]);
  } finally {
    await s.close();
  }
});
