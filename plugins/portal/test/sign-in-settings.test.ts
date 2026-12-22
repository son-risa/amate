import test from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const PUBLIC = "http://portal.test";
const CORE = "http://core.test";
Object.assign(process.env, {
  PUBLIC_WEB_URL: PUBLIC,
  CORE_API_URL: CORE,
  PORTAL_SESSION_SECRET: "sign-in-settings-portal-value",
  CORE_SIGNING_SECRET: "sign-in-settings-core-value",
  OIDC_CLIENT_ID: "portal-client",
});

const { publicKey, privateKey } = await generateKeyPair("EdDSA");
const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "EdDSA" };
const realFetch = globalThis.fetch;
const providerCalls: string[] = [];
let tokenClient = "";
let nonce = "";

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === "localhost") return realFetch(input, init);
  if (url.origin === CORE) {
    if (url.pathname === "/v1/admin/whoami") return Response.json({ isAdmin: true, role: "org_admin" });
    if (url.pathname.startsWith("/v1/principals/"))
      return Response.json({ canonicalId: decodeURIComponent(url.pathname.split("/")[3]!) });
    return Response.json({ ok: true, allowed: true });
  }
  if (url.pathname.endsWith("/keys")) return Response.json({ keys: [jwk] });
  providerCalls.push(url.href);
  if ((init?.method ?? "GET") === "GET")
    return Response.json({ sub: "idp-subject", email: "admin@example.com", email_verified: true });
  tokenClient = Buffer.from(new Headers(init?.headers).get("authorization")?.split(" ")[1] ?? "", "base64").toString();
  const idToken = await new SignJWT({ nonce })
    .setProtectedHeader({ alg: "EdDSA", kid: "k1" })
    .setIssuer("https://slack.com")
    .setAudience("portal-client")
    .setSubject("idp-subject")
    .setIssuedAt()
    .setExpirationTime("2m")
    .sign(privateKey);
  return Response.json({ access_token: "test-access", id_token: idToken });
};

const SETTINGS = [
  "OIDC_CLIENT_SECRET",
  "OIDC_END_SESSION_ENDPOINT",
  "OIDC_PROMPT",
  "OIDC_SCOPES",
  "OIDC_TOKEN_ENDPOINT",
  "OIDC_USERINFO_ENDPOINT",
  "PORTAL_IMPERSONATE_TTL_S",
];

const cookiesOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0]!)
    .join("; ");

async function signInWith(name: string, env: Record<string, string>) {
  for (const key of SETTINGS) delete process.env[key];
  Object.assign(process.env, env);
  const { server } = (await import(`../src/index.ts?${name}`)) as { server: Server };
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  providerCalls.length = 0;
  try {
    const login = await fetch(`${base}/auth/login`, { redirect: "manual" });
    const authorize = new URL(login.headers.get("location")!).searchParams;
    nonce = authorize.get("nonce")!;
    const callback = await fetch(`${base}/auth/callback?code=c1&state=${authorize.get("state")}`, {
      redirect: "manual",
      headers: { cookie: cookiesOf(login) },
    });
    const headers = { cookie: cookiesOf(callback), origin: PUBLIC };
    const impersonated = await fetch(`${base}/auth/impersonate?target=bob@example.com`, { method: "POST", headers });
    const signedOut = await fetch(`${base}/auth/logout`, { method: "POST", headers });
    const { endSession } = (await signedOut.json()) as { endSession?: string };
    return {
      scope: authorize.get("scope"),
      prompt: authorize.get("prompt"),
      providerCalls: [...providerCalls],
      tokenClient,
      impersonationSeconds: /Max-Age=(\d+)/.exec(
        impersonated.headers.getSetCookie().find((cookie) => cookie.startsWith("portal_impersonate="))!,
      )?.[1],
      endSession: endSession && new URL(endSession).origin + new URL(endSession).pathname,
    };
  } finally {
    server.close();
  }
}

test("with only a client id, sign-in uses the Slack addresses, the standard scopes and a one-hour impersonation", async () => {
  assert.deepEqual(await signInWith("unset", {}), {
    scope: "openid profile email",
    prompt: null,
    providerCalls: ["https://slack.com/api/openid.connect.token", "https://slack.com/api/openid.connect.userInfo"],
    tokenClient: "portal-client:",
    impersonationSeconds: "3600",
    endSession: undefined,
  });
});

test("each sign-in setting replaces its default", async () => {
  assert.deepEqual(
    await signInWith("set", {
      OIDC_CLIENT_SECRET: "client-value",
      OIDC_END_SESSION_ENDPOINT: "https://idp.test/end",
      OIDC_PROMPT: "consent",
      OIDC_SCOPES: "openid email",
      OIDC_TOKEN_ENDPOINT: "https://idp.test/token",
      OIDC_USERINFO_ENDPOINT: "https://idp.test/me",
      PORTAL_IMPERSONATE_TTL_S: "120",
    }),
    {
      scope: "openid email",
      prompt: "consent",
      providerCalls: ["https://idp.test/token", "https://idp.test/me"],
      tokenClient: "portal-client:client-value",
      impersonationSeconds: "120",
      endSession: "https://idp.test/end",
    },
  );
});
