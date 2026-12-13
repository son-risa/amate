import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { exchangeCode, type OidcConfig } from "../src/oidc.ts";
import { clientAssertionFrom, idpAssertionSigner } from "../../chassis/src/client-assertion.ts";

const cfg: OidcConfig = {
  authEndpoint: "https://idp.example/oidc/authorize",
  tokenEndpoint: "https://idp.example/oidc/token",
  userinfoEndpoint: "https://idp.example/oidc/userinfo",
  clientId: "123.456",
  clientSecret: "shh",
  scopes: "openid profile email",
  redirectUri: "https://agent.example.com/auth/callback",
  issuer: "https://idp.example/oidc",
  jwksUri: "https://idp.example/oidc/jwks",
};

test("exchangeCode names the client with a signed ES256 assertion instead of the shared secret", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const seen: RequestInit[] = [];
  const stub = (async (_url: string | URL | Request, init?: RequestInit) => {
    seen.push(init ?? {});
    return new Response(JSON.stringify({ access_token: "AT", id_token: null }), { status: 200 });
  }) as typeof fetch;
  const before = Math.floor(Date.now() / 1000);
  await exchangeCode(
    { ...cfg, assertion: idpAssertionSigner({ key: privateKey, kid: "k1", audience: "https://idp.example/oidc" }) },
    { code: "CODE", codeVerifier: "VER" },
    stub,
  );
  assert.equal(seen.length, 1);
  assert.equal((seen[0]!.headers as Record<string, string>).authorization, undefined);
  const body = new URLSearchParams(String(seen[0]!.body));
  assert.equal(body.get("client_id"), cfg.clientId);
  assert.equal(body.get("client_assertion_type"), "urn:ietf:params:oauth:client-assertion-type:jwt-bearer");
  assert.equal(body.get("code"), "CODE");
  const [head, claims, sig] = body.get("client_assertion")!.split(".");
  assert.ok(
    verify(
      "sha256",
      Buffer.from(`${head}.${claims}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(sig!, "base64url"),
    ),
  );
  assert.deepEqual(JSON.parse(Buffer.from(head!, "base64url").toString()), { alg: "ES256", kid: "k1", typ: "JWT" });
  const c = JSON.parse(Buffer.from(claims!, "base64url").toString());
  assert.equal(c.iss, cfg.clientId);
  assert.equal(c.sub, cfg.clientId);
  assert.equal(c.aud, "https://idp.example/oidc");
  assert.ok(c.iat >= before && c.exp - c.iat === 60);
  assert.match(c.jti, /^[0-9a-f-]{36}$/);
});

test("exchangeCode falls back to the shared secret when the provider still refuses the assertion", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const seen: RequestInit[] = [];
  const stub = (async (_url: string | URL | Request, init?: RequestInit) => {
    seen.push(init ?? {});
    return seen.length === 1
      ? new Response(JSON.stringify({ error: "invalid_client" }), { status: 401 })
      : new Response(JSON.stringify({ access_token: "AT" }), { status: 200 });
  }) as typeof fetch;
  const out = await exchangeCode(
    { ...cfg, assertion: idpAssertionSigner({ key: privateKey, kid: "k1", audience: "https://idp.example/oidc" }) },
    { code: "CODE", codeVerifier: "VER" },
    stub,
  );
  assert.equal(out.accessToken, "AT");
  assert.equal(seen.length, 2);
  assert.equal(
    (seen[1]!.headers as Record<string, string>).authorization,
    `Basic ${Buffer.from("123.456:shh").toString("base64")}`,
  );
  assert.equal(new URLSearchParams(String(seen[1]!.body)).get("client_assertion"), null);
  assert.match(
    String(warn.mock.calls[0]?.arguments[0]),
    /refused the signed assertion \(401 \{"error":"invalid_client"\}\)/,
  );
});

test("clientAssertionFrom warns and keeps basic when the settings are partial or the key is not a P-256 private key", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const aud = "https://idp.example/oidc";
  const pemOf = (namedCurve: string) =>
    generateKeyPairSync("ec", { namedCurve }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const p256 = pemOf("P-256");
  assert.equal(clientAssertionFrom({}, aud), undefined);
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(clientAssertionFrom({ IDP_CLIENT_ASSERTION_KID: "k1" }, aud), undefined);
  assert.match(String(warn.mock.calls[0]?.arguments[0]), /IDP_CLIENT_ASSERTION_KEY missing/);
  assert.equal(
    clientAssertionFrom({ IDP_CLIENT_ASSERTION_KEY: p256, IDP_CLIENT_ASSERTION_KID: "k1" }, undefined),
    undefined,
  );
  assert.match(String(warn.mock.calls[1]?.arguments[0]), /OIDC_ISSUER missing/);
  assert.equal(
    clientAssertionFrom({ IDP_CLIENT_ASSERTION_KEY: "not a key", IDP_CLIENT_ASSERTION_KID: "k1" }, aud),
    undefined,
  );
  assert.match(String(warn.mock.calls[2]?.arguments[0]), /IDP_CLIENT_ASSERTION_KEY is unreadable/);
  assert.equal(
    clientAssertionFrom({ IDP_CLIENT_ASSERTION_KEY: pemOf("P-384"), IDP_CLIENT_ASSERTION_KID: "k1" }, aud),
    undefined,
  );
  assert.match(String(warn.mock.calls[3]?.arguments[0]), /not a P-256 private key \(ec secp384r1\)/);
  assert.equal(
    clientAssertionFrom({ IDP_CLIENT_ASSERTION_KEY: p256, IDP_CLIENT_ASSERTION_KID: "k1" }, "https://slack.com"),
    undefined,
  );
  assert.match(String(warn.mock.calls[4]?.arguments[0]), /OIDC_ISSUER is Slack/);
  const ready = clientAssertionFrom({ IDP_CLIENT_ASSERTION_KEY: p256, IDP_CLIENT_ASSERTION_KID: "k1" }, aud);
  assert.equal(ready?.kid, "k1");
  assert.equal(ready?.audience, aud);
  assert.equal(ready?.key.asymmetricKeyDetails?.namedCurve, "prime256v1");
  assert.equal(warn.mock.callCount(), 5);
});

test("exchangeCode retries with the shared secret on a 400 invalid_client but not on other 400s", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const signed = { ...cfg, assertion: idpAssertionSigner({ key: privateKey, kid: "k1", audience: cfg.issuer }) };
  const run = async (first: Response) => {
    const seen: RequestInit[] = [];
    const stub = (async (_url: string | URL | Request, init?: RequestInit) => {
      seen.push(init ?? {});
      return seen.length === 1 ? first : new Response(JSON.stringify({ access_token: "AT" }), { status: 200 });
    }) as typeof fetch;
    const out = await exchangeCode(signed, { code: "CODE", codeVerifier: "VER" }, stub).catch((e: Error) => e);
    return { out, seen };
  };

  const client = await run(new Response(JSON.stringify({ error: "invalid_client" }), { status: 400 }));
  assert.deepEqual(client.out, { accessToken: "AT", idToken: null });
  assert.equal(client.seen.length, 2);
  assert.match(
    String(warn.mock.calls[0]?.arguments[0]),
    /refused the signed assertion \(400 \{"error":"invalid_client"\}\)/,
  );

  const grant = await run(new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }));
  assert.equal(grant.seen.length, 1);
  assert.match(String(grant.out), /token exchange failed: HTTP 400/);
  assert.equal(warn.mock.callCount(), 1);
});
