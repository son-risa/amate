import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import test, { mock } from "node:test";
import { loadConfig } from "../../../../src/config.ts";
import { authorizeUrl, createSecretClientResolver } from "../../../../src/connectors/oauth.ts";
import { createEnvSecretSource } from "../../../../src/credentials/secret-source.ts";
import { slackPluginConfigFromEnv } from "../../../../src/slack/config.ts";
import { apiServerDeps } from "../../../../src/start.ts";
import { withTenant } from "../../../../src/tenants/context.ts";
import { TEST_TENANT } from "../../../../test/support/test-tenant-id.ts";

test("the Slack debug port is DEV_HEALTH_PORT, or any free port when unset, and only with DEV_INTROSPECTION=1", () => {
  const debug = (env: Record<string, string>) =>
    slackPluginConfigFromEnv({ SLACK_BOT_TOKEN: "xoxb-test", SLACK_APP_TOKEN: "xapp-test", ...env })!.devIntrospection;
  assert.deepEqual(debug({ DEV_INTROSPECTION: "1", DEV_HEALTH_PORT: "4100" }), { port: 4100 });
  assert.deepEqual(debug({ DEV_INTROSPECTION: "1" }), { port: 0 });
  assert.equal(debug({ DEV_HEALTH_PORT: "4100" }), undefined);
});

test("the outbound-traffic gate listens on loopback port 48081, or on AUTHZ_PORT when set", () => {
  const reportListen = `data:text/javascript,${encodeURIComponent(
    'import { Server } from "node:net"; Server.prototype.listen = (port, host) => { console.log(`asked ${host}:${port}`); process.exit(0); };',
  )}`;
  const gate = fileURLToPath(new URL("../../../../src/egress-authz-main.ts", import.meta.url));
  const asked = (env: Record<string, string>) => {
    const { AUTHZ_PORT: _, ...inherited } = process.env;
    const run = spawnSync(process.execPath, ["--import", reportListen, gate], {
      env: { ...inherited, NODE_ENV: "test", ...env },
      encoding: "utf8",
    });
    return /asked (\S+)/.exec(run.stdout)?.[1] ?? run.stderr;
  };
  assert.equal(asked({}), "127.0.0.1:48081");
  assert.equal(asked({ AUTHZ_PORT: "48999" }), "127.0.0.1:48999");
});

test("Google and Linear sign-in links carry the client id of their own setting, and are refused by its name without one", async () => {
  for (const [provider, setting] of [
    ["google", "GOOGLE_OAUTH_CLIENT_ID"],
    ["linear", "LINEAR_OAUTH_CLIENT_ID"],
  ] as const) {
    const pair = { [setting.replace("_ID", "_SECRET")]: "client-value" };
    const link = async (env: Record<string, string>) =>
      new URL(
        authorizeUrl(provider, {
          redirectUri: "https://app.test/cb",
          state: "s",
          client: await createSecretClientResolver(createEnvSecretSource(env))(provider, {}),
        }),
      ).searchParams.get("client_id");
    assert.equal(await link({ ...pair, [setting]: `${provider}-client` }), `${provider}-client`);
    await assert.rejects(link(pair), new RegExp(`provider not configured — set ${setting} `));
  }
});

const managedSlack = (env: Record<string, string>) => {
  const saved: unknown[] = [];
  const slackInstallation = {
    enableManaged: async () => true,
    get: async () => undefined,
    setManaged: async (value: unknown) => saved.push(value),
  };
  const built = { slackInstallation } as unknown as Parameters<typeof apiServerDeps>[2];
  const slack = apiServerDeps(
    loadConfig({}),
    { QM_SLACK_SERVICE_URL: "https://slack-service.test", ...env },
    built,
    undefined,
  ).managedSlack!;
  return { slack, saved };
};

test("the managed Slack service is called with QM_SLACK_SERVICE_TOKEN, and not at all without one", async (t) => {
  const sent: Array<string | null> = [];
  mock.method(globalThis, "fetch", async (_url: URL, init: RequestInit) => {
    sent.push(new Headers(init.headers).get("authorization"));
    return Response.json({ url: "https://slack-service.test/go" });
  });
  t.after(() => mock.restoreAll());
  const start = (env: Record<string, string>) => withTenant(TEST_TENANT, () => managedSlack(env).slack.start());
  await assert.rejects(start({}), /isn't enabled for this workspace yet/);
  assert.deepEqual(sent, []);
  await start({ QM_SLACK_SERVICE_TOKEN: "service-value" });
  assert.deepEqual(sent, ["Bearer service-value"]);
});

test("with QM_SLACK_APP_ID set only that Slack app can be installed, and without it any app can", async () => {
  const install = async (env: Record<string, string>, appId: string) => {
    const { slack, saved } = managedSlack({ QM_SLACK_SERVICE_TOKEN: "service-value", ...env });
    let status = 0;
    await withTenant(TEST_TENANT, () =>
      slack.handle(
        {
          method: "POST",
          url: "/v1/slack/managed/installation",
          headers: { authorization: "Bearer service-value" },
        } as IncomingMessage,
        {
          getHeader: () => undefined,
          writeHead: (code: number) => (status = code),
          end: () => {},
        } as unknown as ServerResponse,
        { installId: "i1", installedAt: 1, appId, teamId: "T1", botToken: "xoxb-test" },
      ),
    );
    return [status, saved.length];
  };
  assert.deepEqual(await install({ QM_SLACK_APP_ID: "A1" }, "A1"), [202, 1]);
  assert.deepEqual(await install({ QM_SLACK_APP_ID: "A1" }, "A2"), [400, 0]);
  assert.deepEqual(await install({}, "A2"), [202, 1]);
});
