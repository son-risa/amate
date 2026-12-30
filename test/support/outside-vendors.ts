import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { Agent } from "undici";
import { createPgPool } from "../../src/persistence/pg-pool.ts";
import { ownerUrl, TEST_TENANT } from "./test-tenant.ts";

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

export async function vendorSigner() {
  const key = await generateKeyPair("RS256");
  return {
    jwks: { keys: [{ ...(await exportJWK(key.publicKey)), kid: "k1", alg: "RS256" }] },
    sign: (issuer: string, audience: string, claims: JWTPayload) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer(issuer)
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(key.privateKey),
  };
}

export function assertInsideRequest(url: URL) {
  if (url.hostname !== "127.0.0.1" && !url.hostname.endsWith("sprites.dev") && !url.hostname.endsWith(".invalid"))
    throw new Error(`unexpected outside request to ${url.origin}${url.pathname}`);
}

export function rerouteOutsideConnections() {
  const rerouted = new Map<string, string>();
  const loopback = new Agent();
  const dispatch = Agent.prototype.dispatch;
  Agent.prototype.dispatch = function (options, handler) {
    const origin = rerouted.get(new URL(options.origin!).origin);
    if (!origin) throw new Error(`unexpected outside request to ${options.origin}`);
    return dispatch.call(loopback, { ...options, origin }, handler);
  };
  return { rerouted, restore: () => void (Agent.prototype.dispatch = dispatch) };
}
