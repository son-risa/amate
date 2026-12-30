import { createRequire } from "node:module";
import { PUBLIC } from "@microsoft/teams.api";
import type { WebClientOptions } from "@slack/web-api";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { Agent } from "undici";
import { createPgPool } from "../../src/persistence/pg-pool.ts";
import { fakeEntra } from "./fake-entra.ts";
import { ownerUrl, TEST_TENANT } from "./test-tenant.ts";

type Connector = Extract<WebClientOptions["adapter"], (...args: never) => unknown>;

export const ANDO = {
  workspaceId: "ws_01jzn7e61x3a7v9h2r7t2m3q4p",
  apiKey: "ando_sk_test",
  senderKey: "ando-sender-key-1",
};
export const TEAMS = {
  tenantId: "0f2e7c64-5b1a-4d3e-9c8b-2a6f1e4d7b90",
  appId: "3d9b1f27-8e4c-4a6b-b5d2-7c1e9f0a4b63",
  appSecret: "bot-secret",
};
export const TEAMS_SERVICE_URL = "https://smba.trafficmanager.net/amer/";

export async function connectOutsideVendors(databaseUrl: string) {
  const owner = createPgPool(ownerUrl(databaseUrl).toString());
  await owner.q("UPDATE tenants SET settings = settings || $2 WHERE id = $1", [
    TEST_TENANT,
    { ando: ANDO, teams: TEAMS },
  ]);
  return owner;
}

export async function stubOutsideVendors() {
  const key = await generateKeyPair("RS256");
  const keys = { keys: [{ ...(await exportJWK(key.publicKey)), kid: "k1", alg: "RS256" }] };
  const answers = new Map<string, (init?: RequestInit) => Response>();
  answers.set(new URL("keys", PUBLIC.openIdMetadataUrl).href, () => Response.json(keys));
  const rerouted = new Map<string, string>();
  const teams: { roster: unknown[] } = { roster: [] };

  const entra = fakeEntra(() => ({ token: "bot-token" })).network;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === "login.microsoftonline.com") {
      const options = { headers: {}, body: String(init?.body ?? "") };
      const answer =
        init?.method === "POST"
          ? await entra.sendPostRequestAsync(url.href, options)
          : await entra.sendGetRequestAsync(url.href, options);
      return Response.json(answer.body, { status: answer.status });
    }
    const answer = answers.get(`${url.origin}${url.pathname}`);
    if (answer) return answer(init);
    if (url.hostname !== "127.0.0.1" && !url.hostname.endsWith("sprites.dev") && !url.hostname.endsWith(".invalid"))
      throw new Error(`unexpected outside request to ${url.origin}${url.pathname}`);
    return realFetch(input, init);
  };

  const connector: Connector = async (config) => {
    const data = config.url?.toLowerCase().includes("members") ? { members: teams.roster } : { id: "1700000000099" };
    return { data, status: 200, statusText: "OK", headers: {}, config };
  };
  (createRequire(import.meta.url)("axios") as { defaults: { adapter: Connector } }).defaults.adapter = connector;

  const loopback = new Agent();
  const dispatch = Agent.prototype.dispatch;
  Agent.prototype.dispatch = function (options, handler) {
    const origin = rerouted.get(new URL(options.origin!).origin);
    if (!origin) throw new Error(`unexpected outside request to ${options.origin}`);
    return dispatch.call(loopback, { ...options, origin }, handler);
  };

  return {
    answers,
    rerouted,
    teams,
    teamsToken: (audience = TEAMS.appId) =>
      new SignJWT({ serviceurl: TEAMS_SERVICE_URL })
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer(PUBLIC.tokenIssuer)
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(key.privateKey),
    restore: () => {
      globalThis.fetch = realFetch;
      Agent.prototype.dispatch = dispatch;
    },
  };
}
