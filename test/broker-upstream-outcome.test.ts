import { test } from "node:test";
import assert from "node:assert/strict";
import { brokerCredentialCall, relayToUpstream, upstreamOutcome } from "../src/api/credential-broker.ts";
import type { CapabilityClaims } from "../src/auth/capability-token.ts";
import type { DecryptedServiceCredential, ServiceCredentialReader } from "../src/credentials/keychain.ts";
import { createPostgresCredentialUsageSink } from "../src/admin/postgres-credential-usage-sink.ts";
import { testDatabaseUrl } from "./support/test-database.ts";
import { Readable, PassThrough } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { brokerGitHttp } from "../src/api/git-http-broker.ts";
import { CAPABILITY_TTL_MS, CREDENTIAL_BROKER_AUD } from "../src/auth/capability-token.ts";
import type { BaseCtx } from "../src/api/routes/route.ts";
import type { ServerDeps } from "../src/api/deps.ts";
import { testTenant } from "./support/test-tenant.ts";
import { testCore } from "./support/build-app.ts";

test("a broker records an upstream that refused or failed as an error", () => {
  for (const status of [200, 201, 204, 302, 404, 600]) assert.equal(upstreamOutcome(status), "ok", String(status));
  for (const status of [401, 403, 429, 500, 503]) assert.equal(upstreamOutcome(status), "error", String(status));
});

test("a broker hands back the upstream's Retry-After, and answers a call that got no answer as unreachable while logging why", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const slow = await relayToUpstream(
    async () => ({ status: 429, retryAfter: "30", text: async () => "slow down" }),
    "https://api.x.com/2/a",
    { method: "GET", headers: {} },
    "the host could not be reached",
    "",
  );
  assert.equal(slow.outcome, "error");
  assert.equal(slow.upstreamStatus, 429);
  assert.deepEqual(slow.result, { status: 200, json: { status: 429, retryAfter: "30", body: "slow down" } });
  const down = await relayToUpstream(
    async () => {
      throw new Error("connection refused");
    },
    "https://api.x.com/2/a",
    { method: "GET", headers: {} },
    "the host could not be reached",
    "",
  );
  assert.equal(down.upstreamStatus, null);
  assert.deepEqual(down.result, {
    status: 502,
    json: { error: "upstream_unreachable", message: "the host could not be reached" },
  });
  const cut = await relayToUpstream(
    async () => ({
      status: 200,
      text: async () => {
        throw new Error("socket hang up");
      },
    }),
    "https://api.x.com/2/a",
    { method: "GET", headers: {} },
    "the host could not be reached",
    "",
  );
  assert.equal(cut.result.status, 502, "a body cut off mid-read is unreachable, not a thrown request");
  assert.equal(cut.outcome, "error");
  const lines = logged.mock.calls.map((c) => String(c.arguments[0]));
  assert.equal(lines.length, 2);
  assert.match(lines[0]!, /connection refused/);
  assert.match(lines[1]!, /socket hang up/);
  for (const line of lines) assert.doesNotMatch(line, /\/2\/a/, "the logged cause names the host, not the path");
});

test("the service broker audits an upstream refusal or failure as such, naming the upstream status", async () => {
  const claims: CapabilityClaims = {
    actorId: "U1",
    scopeId: "personal:U1",
    aud: "credential-broker",
    credentials: ["x-firehose"],
    exp: Date.now() + 60_000,
  };
  const record: DecryptedServiceCredential = {
    name: "x-firehose",
    slug: "x-firehose",
    secret: "s",
    delivery: "broker",
    host: "api.x.com",
    deployments: true,
    enabled: true,
    allowedMethods: ["GET"],
    allowedPathPrefixes: ["/2/"],
  };
  const reader: ServiceCredentialReader = { getServiceCredentialSecret: async () => record };
  for (const [upstream, outcome] of [
    [401, "error"],
    [429, "error"],
    [200, "ok"],
  ] as const) {
    const audits: Array<{ status?: string; detail?: string }> = [];
    const usage = createPostgresCredentialUsageSink(testDatabaseUrl());
    const result = await brokerCredentialCall({
      tenant: testTenant,
      claims,
      body: { credential: "x-firehose", method: "GET", url: "https://api.x.com/2/tweets" },
      orgScopeId: "org:default-org",
      reader,
      appBorrows: async () => true,
      fetchImpl: async () => ({ status: upstream, text: async () => "{}" }),
      usage,
      audit: (event) => audits.push(event),
    });
    assert.equal(result.status, 200, String(upstream));
    assert.equal(audits.at(-1)!.status, outcome, String(upstream));
    assert.equal(audits.at(-1)!.detail, upstream === 200 ? undefined : `upstream ${upstream}`);
    assert.equal((await usage.list(testTenant, { slug: "x-firehose" }))[0]!.status, outcome, String(upstream));
  }
});

test("the git broker audits an upstream refusal or failure as such, and keeps the upstream status on the usage row", async () => {
  for (const [upstream, outcome] of [
    [401, "error"],
    [429, "error"],
    [200, "ok"],
  ] as const) {
    const usage: Array<{ status: string; upstreamStatus?: number }> = [];
    const audits: Array<{ status?: string; detail?: string }> = [];
    const deps: ServerDeps = {
      ...testCore(),
      control: {} as ServerDeps["control"],
      serviceCreds: {
        getServiceCredentialSecret: async () => ({
          slug: "gitlab",
          name: "GitLab git",
          secret: "dXNlcjp0b2tlbg==",
          host: "gitlab.example",
          injection: { scheme: "Basic " },
          allowedMethods: ["GET", "POST"],
          allowedPathPrefixes: ["/acme/repo.git"],
          enabled: true,
        }),
      } as unknown as ServerDeps["serviceCreds"],
      credentialUsage: {
        record: (_tenant: unknown, s: { status: string; upstreamStatus?: number }) => usage.push(s),
      } as unknown as ServerDeps["credentialUsage"],
      auditLog: {
        record: (_tenant: unknown, e: { status?: string; detail?: string }) => audits.push(e),
      } as unknown as ServerDeps["auditLog"],
      gitHttpFetch: async () => ({ status: upstream, headers: {}, body: Readable.from(["0000"]) }),
    };
    const url = new URL(
      "/v1/credentials/git/gitlab/acme/repo.git/info/refs?service=git-upload-pack",
      "http://core.test",
    );
    const req = Readable.from([]) as IncomingMessage;
    req.headers = {};
    const res = new PassThrough() as ServerResponse & PassThrough;
    res.writeHead = ((code: number) => {
      res.statusCode = code;
      return res;
    }) as unknown as typeof res.writeHead;
    await brokerGitHttp({
      req,
      res,
      app: {} as BaseCtx["app"],
      deps,
      secret: "git-http-broker-test",
      auth: null,
      allowUnsignedSourceAuth: false,
      url,
      pathname: url.pathname,
      method: "GET",
      params: {},
      tenant: testTenant,
      capability: {
        actorId: "U1",
        scopeId: "personal:U1",
        aud: CREDENTIAL_BROKER_AUD,
        credentials: ["gitlab"],
        exp: Date.now() + CAPABILITY_TTL_MS,
      },
    } as unknown as BaseCtx);
    assert.equal(res.statusCode, upstream, String(upstream));
    assert.equal(usage.at(-1)!.status, outcome, String(upstream));
    assert.equal(usage.at(-1)!.upstreamStatus, upstream);
    assert.equal(audits.at(-1)!.status, outcome, String(upstream));
    assert.equal(audits.at(-1)!.detail, upstream === 200 ? undefined : `upstream ${upstream}`);
  }
});

test("a broker that cannot reach the upstream logs why without the secret the failed request carried", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const secret = "TOPSECRET-broker\nleak";
  const refuse = () => {
    throw new TypeError(`Headers.append: "Bearer ${secret}" is an invalid header value.`);
  };
  const credential = await brokerCredentialCall({
    tenant: testTenant,
    claims: {
      actorId: "U1",
      scopeId: "personal:U1",
      aud: "credential-broker",
      credentials: ["x-firehose"],
      exp: Date.now() + 60_000,
    },
    body: { credential: "x-firehose", method: "GET", url: "https://api.x.com/2/tweets" },
    orgScopeId: "org:default-org",
    reader: {
      getServiceCredentialSecret: async () => ({
        name: "x-firehose",
        slug: "x-firehose",
        secret,
        delivery: "broker",
        host: "api.x.com",
        deployments: true,
        enabled: true,
        allowedMethods: ["GET"],
        allowedPathPrefixes: ["/2/"],
      }),
    },
    appBorrows: async () => true,
    fetchImpl: async () => refuse(),
  });
  assert.equal(credential.status, 502);

  const deps: ServerDeps = {
    ...testCore(),
    control: {} as ServerDeps["control"],
    serviceCreds: {
      getServiceCredentialSecret: async () => ({
        slug: "gitlab",
        name: "GitLab git",
        secret,
        host: "gitlab.example",
        allowedMethods: ["GET", "POST"],
        allowedPathPrefixes: ["/acme/repo.git"],
        enabled: true,
      }),
    } as unknown as ServerDeps["serviceCreds"],
    credentialUsage: { record: () => {} } as unknown as ServerDeps["credentialUsage"],
    auditLog: { record: () => {} } as unknown as ServerDeps["auditLog"],
    gitHttpFetch: async () => refuse(),
  };
  const url = new URL("/v1/credentials/git/gitlab/acme/repo.git/info/refs?service=git-upload-pack", "http://core.test");
  const req = Readable.from([]) as IncomingMessage;
  req.headers = {};
  const res = new PassThrough() as ServerResponse & PassThrough;
  res.writeHead = ((code: number) => {
    res.statusCode = code;
    return res;
  }) as unknown as typeof res.writeHead;
  res.getHeader = (() => undefined) as typeof res.getHeader;
  await brokerGitHttp({
    req,
    res,
    app: {} as BaseCtx["app"],
    deps,
    secret: "git-http-broker-test",
    auth: null,
    allowUnsignedSourceAuth: false,
    url,
    pathname: url.pathname,
    method: "GET",
    params: {},
    tenant: testTenant,
    capability: {
      actorId: "U1",
      scopeId: "personal:U1",
      aud: CREDENTIAL_BROKER_AUD,
      credentials: ["gitlab"],
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
  } as unknown as BaseCtx);
  assert.equal(res.statusCode, 502);

  const lines = logged.mock.calls.map((c) => c.arguments.map(String).join(" "));
  assert.equal(lines.filter((line) => line.includes("upstream unreachable")).length, 2, lines.join("\n"));
  for (const line of lines) {
    assert.match(line, /TypeError/);
    assert.match(line, /invalid header value/);
    assert.ok(!line.includes("TOPSECRET"), line);
  }
});
