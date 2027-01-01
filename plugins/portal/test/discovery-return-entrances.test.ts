import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test, type TestContext } from "node:test";
import { calculateJwkThumbprint, EmbeddedJWK, jwtVerify } from "jose";

const ENTRY = new URL("../src/index.ts", import.meta.url).href;
const HOME = mkdtempSync(join(tmpdir(), "qm-portal-start-"));
const SECURE_IDP = "https://idp.example.test";
const START = `
const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = String(input?.url ?? input);
  if (url.startsWith("http://127.0.0.1:")) return real(input, init);
  if (url.startsWith("${SECURE_IDP}/")) return real(process.env.IDP + url.slice(${SECURE_IDP.length}), init);
  console.log("OUTSIDE " + url);
  return Promise.resolve(new Response("{}", { status: 400 }));
};
const portal = await import(process.env.ENTRY);
await portal.startServer({ port: Number(process.env.PORT), host: "127.0.0.1" });
`;

after(() => rmSync(HOME, { recursive: true, force: true }));

const keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
const encoded = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function idToken(claims: object): string {
  const body = `${encoded({ alg: "ES256", kid: "made-up" })}.${encoded(claims)}`;
  const signature = sign("sha256", Buffer.from(body), { key: keys.privateKey, dsaEncoding: "ieee-p1363" });
  return `${body}.${signature.toString("base64url")}`;
}

async function settle(check: () => boolean, log: () => string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`condition never held: ${log()}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function serve(t: TestContext, server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections()));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const named = (issuer: string, at = issuer) => ({
  issuer,
  authorization_endpoint: `${at}/named/authorize`,
  token_endpoint: `${at}/named/token`,
  userinfo_endpoint: `${at}/named/userinfo`,
  jwks_uri: `${at}/named/jwks`,
  end_session_endpoint: `${at}/named/end-session`,
});

async function outsideServices(t: TestContext) {
  const hits: string[] = [];
  const pushed: URLSearchParams[] = [];
  const documents = new Map<string, { status: number; body: unknown }>();
  const calls: { path: string; headers: IncomingHttpHeaders }[] = [];
  const nonces = new Map<string, string>();
  let claims: object = {};
  let tokenType = "Bearer";
  const server = createServer((req, res) => {
    const path = req.url!.split("?")[0]!;
    let sent = "";
    req.on("data", (chunk) => (sent += chunk));
    req.on("end", () => {
      const reply = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (path.startsWith("/v1/")) return reply(200, {});
      hits.push(path);
      calls.push({ path, headers: req.headers });
      const nonce = nonces.get(path);
      const proof = String(req.headers.dpop ?? "..").split(".")[1]!;
      if (nonce && !Buffer.from(proof, "base64url").toString().includes(`"nonce":"${nonce}"`)) {
        res.setHeader("dpop-nonce", nonce);
        if (path.endsWith("/named/token")) return reply(400, { error: "use_dpop_nonce" });
        res.setHeader("www-authenticate", "DPoP error=use_dpop_nonce");
        return reply(401, {});
      }
      if (path.endsWith("/named/par")) pushed.push(new URLSearchParams(sent));
      const document = documents.get(path);
      if (document) return reply(document.status, document.body);
      if (path.endsWith("/named/token"))
        return reply(200, { access_token: "made-up", token_type: tokenType, id_token: idToken(claims) });
      if (path.endsWith("/named/userinfo")) return reply(200, { sub: "U-alice", name: "Alice" });
      if (path.endsWith("/named/jwks"))
        return reply(200, { keys: [{ ...keys.publicKey.export({ format: "jwk" }), kid: "made-up", alg: "ES256" }] });
      return reply(404, {});
    });
  });
  const base = await serve(t, server);
  return {
    base,
    hits,
    pushed,
    calls,
    nonces,
    issue(type: string) {
      tokenType = type;
    },
    answer(path: string, status: number, body: unknown) {
      documents.set(path, { status, body });
    },
    publish(realm: string, body: unknown, status = 200) {
      documents.set(`/${realm}/.well-known/openid-configuration`, { status, body });
    },
    expect(next: object) {
      claims = next;
    },
  };
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

async function startPortal(t: TestContext, idp: string, issuer: string, env: Record<string, string> = {}) {
  const port = await freePort();
  const child: ChildProcess = spawn(process.execPath, ["--input-type=module", "-e", START], {
    cwd: HOME,
    env: {
      PATH: process.env.PATH!,
      HOME,
      ENTRY,
      IDP: idp,
      PORT: String(port),
      CORE_API_URL: idp,
      CORE_SIGNING_SECRET: "made-up-source-words".repeat(3),
      PORTAL_SESSION_SECRET: "made-up-session-words".repeat(3),
      PUBLIC_WEB_URL: "https://app.example.com",
      OIDC_ISSUER: issuer,
      OIDC_CLIENT_ID: "portal-client",
      OIDC_CLIENT_SECRET: "made-up-client-words",
      OIDC_PRINCIPAL_CLAIM: "sub",
      ...env,
    },
  });
  let log = "";
  child.stdout!.on("data", (chunk) => (log += chunk));
  child.stderr!.on("data", (chunk) => (log += chunk));
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill("SIGKILL");
    await once(child, "exit");
  });
  await settle(
    () => log.includes("public front door") || child.exitCode !== null,
    () => log,
  );
  assert.equal(child.exitCode, null, log);
  const base = `http://127.0.0.1:${port}`;
  const jar = new Map<string, string>();
  const visit = async (path: string, method = "GET") => {
    const res = await fetch(`${base}${path}`, {
      method,
      redirect: "manual",
      headers: {
        cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "),
        origin: "https://app.example.com",
        accept: "text/html",
      },
    });
    for (const line of res.headers.getSetCookie()) {
      const [name, ...value] = line.split(";")[0]!.split("=");
      jar.set(name!, value.join("="));
    }
    const page = await res.text();
    return { page, status: res.status, location: res.headers.get("location") ?? "" };
  };
  return { visit, log: () => log };
}

type Portal = Awaited<ReturnType<typeof startPortal>>;

async function signIn(
  portal: Portal,
  idp: { pushed: URLSearchParams[]; expect(claims: object): void },
  issuer: string,
  returnTo = "/",
) {
  const login = await portal.visit(`/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
  const authorize = new URL(login.location);
  const asked = idp.pushed.at(-1) ?? authorize.searchParams;
  const now = Math.floor(Date.now() / 1000);
  idp.expect({
    iss: issuer,
    aud: "portal-client",
    sub: "U-alice",
    nonce: asked.get("nonce"),
    iat: now,
    exp: now + 600,
  });
  const callback = await portal.visit(`/auth/callback?code=made-up&state=${asked.get("state")}`);
  return { authorize: `${authorize.origin}${authorize.pathname}`, query: [...authorize.searchParams], callback };
}

test("PRM-487: the portal signs people in and out through the endpoints its issuer's discovery document names, and refuses a wrong document", async (t) => {
  const idp = await outsideServices(t);
  const issuer = `${idp.base}/realm`;
  idp.publish("realm", named(issuer));
  const portal = await startPortal(t, idp.base, issuer);
  assert.equal(idp.hits[0], "/realm/.well-known/openid-configuration", portal.log());
  const signed = await signIn(portal, idp, issuer);
  assert.equal(signed.authorize, `${issuer}/named/authorize`);
  assert.ok(idp.hits.includes("/realm/named/token"), portal.log());
  assert.ok(idp.hits.includes("/realm/named/jwks"), portal.log());
  assert.ok(idp.hits.includes("/realm/named/userinfo"), portal.log());
  assert.equal(signed.callback.status, 302, portal.log());
  const left = new URL((await portal.visit("/auth/logout", "POST")).location, "https://app.example.com");
  assert.equal(`${left.origin}${left.pathname}`, `${issuer}/named/end-session`);

  idp.publish("slashed", named(`${idp.base}/slashed`));
  const slashed = await startPortal(t, idp.base, `${idp.base}/slashed/`);
  const slashedLogin = new URL((await slashed.visit("/auth/login")).location);
  assert.equal(`${slashedLogin.origin}${slashedLogin.pathname}`, `${idp.base}/slashed/named/authorize`, slashed.log());

  const refusals = [
    { realm: "other", body: named(`${idp.base}/impostor`, `${idp.base}/other`), status: 200, why: "does not match" },
    { realm: "gone", body: named(`${idp.base}/gone`), status: 404, why: "returned 404" },
    { realm: "scalar", body: "openid-configuration", status: 200, why: "not an object" },
  ];
  for (const { realm, body, status, why } of refusals) {
    idp.publish(realm, body, status);
    const refused = await startPortal(t, idp.base, `${idp.base}/${realm}`);
    assert.ok(refused.log().includes(why), `${realm}: ${refused.log()}`);
    const login = await refused.visit("/auth/login");
    assert.equal(new URL(login.location).origin, "https://slack.com", `${realm}: ${login.location}`);
  }

  const secure = `${SECURE_IDP}/secure`;
  idp.publish("secure", { ...named(secure), token_endpoint: "http://idp.example.test/secure/named/token" });
  const downgraded = await startPortal(t, idp.base, secure);
  const attempt = await signIn(downgraded, idp, secure);
  assert.equal(attempt.authorize, `${secure}/named/authorize`, downgraded.log());
  const outside = downgraded.log().match(/^OUTSIDE .*$/gm);
  assert.deepEqual(outside, ["OUTSIDE https://slack.com/api/openid.connect.token"], downgraded.log());
});

test("PRM-2158: when the discovery document names a pushed authorization endpoint, the portal hands the sign-in request over there and the browser carries only its reference", async (t) => {
  const idp = await outsideServices(t);
  const issuer = `${idp.base}/realm`;
  idp.publish("realm", { ...named(issuer), pushed_authorization_request_endpoint: `${issuer}/named/par` });
  idp.answer("/realm/named/par", 201, { request_uri: "urn:made-up:1", expires_in: 60 });
  const portal = await startPortal(t, idp.base, issuer);
  const { authorize, query, callback } = await signIn(portal, idp, issuer);
  assert.equal(authorize, `${issuer}/named/authorize`);
  assert.deepEqual(query, [
    ["client_id", "portal-client"],
    ["request_uri", "urn:made-up:1"],
  ]);
  const asked = idp.pushed[0]!;
  assert.equal(asked.get("redirect_uri"), "https://app.example.com/auth/callback");
  assert.equal(asked.get("response_type"), "code");
  assert.equal(asked.get("code_challenge_method"), "S256");
  assert.ok(asked.get("code_challenge") && asked.get("scope"), asked.toString());
  assert.equal(callback.status, 302, portal.log());

  const refusals = [
    {
      status: 400,
      body: { error: "invalid_request", error_description: "unknown redirect" },
      why: "HTTP 400 invalid_request unknown redirect",
    },
    { status: 201, body: {}, why: "returned no request_uri" },
  ];
  for (const { status, body, why } of refusals) {
    idp.answer("/realm/named/par", status, body);
    const login = await portal.visit("/auth/login");
    assert.equal(login.status, 502);
    assert.equal(login.location, "");
    assert.match(login.page, /sign you in/);
    assert.ok(portal.log().includes(why), portal.log());
  }

  const production = {
    NODE_ENV: "production",
    OIDC_ALLOWED_EMAIL_DOMAIN: "example.com",
    OIDC_PRINCIPAL_CLAIM: "email",
  };
  const overHttp = startPortal(t, idp.base, issuer, {
    ...production,
    OIDC_AUTH_ENDPOINT: "https://idp.example.test/authorize",
    OIDC_TOKEN_ENDPOINT: "https://idp.example.test/token",
    OIDC_USERINFO_ENDPOINT: "https://idp.example.test/userinfo",
    OIDC_JWKS_URI: "https://idp.example.test/keys",
  });
  await assert.rejects(overHttp, /must be https .*\/named\/par\n.*refusing to start: 1 misconfiguration/s);
  const blank = startPortal(t, idp.base, "https://slack.com", { ...production, OIDC_TOKEN_ENDPOINT: "" });
  await assert.rejects(blank, /OIDC endpoint must be https .*network: \n.*refusing to start: 1 misconfiguration/s);
});

async function readProof(call: { path: string; headers: IncomingHttpHeaders }) {
  const { payload, protectedHeader } = await jwtVerify(String(call.headers.dpop), EmbeddedJWK, { typ: "dpop+jwt" });
  assert.deepEqual(Object.keys(protectedHeader.jwk!).sort(), ["crv", "kty", "x", "y"]);
  const { iat, jti, ...said } = payload;
  assert.ok(Math.abs(iat! - Date.now() / 1000) < 60);
  return { said, jti, key: await calculateJwkThumbprint(protectedHeader.jwk!) };
}

test("PRM-2159: when the discovery document offers DPoP, each sign-in proves a key of its own to the token and userinfo endpoints", async (t) => {
  const idp = await outsideServices(t);
  const issuer = `${idp.base}/realm`;
  idp.publish("realm", { ...named(issuer), dpop_signing_alg_values_supported: ["RS256", "ES256"] });
  const portal = await startPortal(t, idp.base, issuer);
  const token = { htm: "POST", htu: `${issuer}/named/token` };
  const userinfo = {
    htm: "GET",
    htu: `${issuer}/named/userinfo`,
    ath: createHash("sha256").update("made-up").digest("base64url"),
  };
  const attempt = async () => {
    idp.calls.length = 0;
    const { callback } = await signIn(portal, idp, issuer);
    return { status: callback.status, calls: idp.calls.filter(({ path }) => /token|userinfo/.test(path)) };
  };

  idp.issue("DPoP");
  const first = await attempt();
  assert.equal(first.status, 302, portal.log());
  const proofs = await Promise.all(first.calls.map(readProof));
  assert.deepEqual(
    proofs.map(({ said }) => said),
    [token, userinfo],
  );
  assert.equal(first.calls[1]!.headers.authorization, "DPoP made-up");
  assert.equal(proofs[0]!.key, proofs[1]!.key);

  idp.nonces.set("/realm/named/token", "for-token").set("/realm/named/userinfo", "for-userinfo");
  const asked = await attempt();
  assert.equal(asked.status, 302, portal.log());
  const answers = await Promise.all(asked.calls.map(readProof));
  assert.deepEqual(
    answers.map(({ said }) => said),
    [token, { ...token, nonce: "for-token" }, userinfo, { ...userinfo, nonce: "for-userinfo" }],
  );
  assert.equal(new Set([...proofs, ...answers].map(({ jti }) => jti)).size, 6);
  assert.equal(new Set([...proofs, ...answers].map(({ key }) => key)).size, 2);

  idp.nonces.clear();
  idp.answer("/realm/named/token", 400, { error: "invalid_dpop_proof", error_description: "made-up clock" });
  const refused = await attempt();
  assert.deepEqual([refused.status, refused.calls.length], [400, 1]);
  assert.match(portal.log(), /token exchange failed: HTTP 400 invalid_dpop_proof made-up clock/);
});

test("PRM-2159: a token the provider did not tie to the key is used as a bearer token, and a provider that does not offer ES256 gets no proof", async (t) => {
  const idp = await outsideServices(t);
  for (const [realm, algs, proven] of [
    ["offers", ["ES256"], [true, false]],
    ["other", ["RS256"], [false, false]],
  ] as const) {
    const issuer = `${idp.base}/${realm}`;
    idp.publish(realm, { ...named(issuer), dpop_signing_alg_values_supported: algs });
    const portal = await startPortal(t, idp.base, issuer);
    idp.calls.length = 0;
    const { callback } = await signIn(portal, idp, issuer);
    assert.equal(callback.status, 302, portal.log());
    const calls = idp.calls.filter(({ path }) => /token|userinfo/.test(path));
    assert.deepEqual(
      calls.map(({ headers }) => headers.dpop !== undefined),
      proven,
    );
    assert.equal(calls[1]!.headers.authorization, "Bearer made-up");
  }
});

test("PRM-10: sign-in returns to an app, but never to a reserved name or to the portal's own host as if it were an app", async (t) => {
  const idp = await outsideServices(t);
  const issuer = `${idp.base}/realm`;
  idp.publish("realm", named(issuer));
  const portal = await startPortal(t, idp.base, issuer, {
    PORTAL_APPS_DOMAIN: "example.com",
    PORTAL_APPS_RESERVED_NAMES: "www,api",
  });
  const landing = async (returnTo: string) => {
    const { callback } = await signIn(portal, idp, issuer, returnTo);
    assert.equal(callback.status, 302, portal.log());
    return callback.location;
  };
  assert.equal(await landing("https://notes.example.com/x"), "https://notes.example.com/x");
  assert.equal(await landing("https://www.example.com/x"), "/");
  assert.equal(await landing("https://WWW.example.com/x"), "/");
  assert.equal(await landing("https://api.example.com/x"), "/");
  assert.equal(await landing("https://app.example.com/x"), "/");
});
