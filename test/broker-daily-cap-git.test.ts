import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough, Readable } from "node:stream";
import { brokerGitHttp, GIT_HTTP_BROKER_PREFIX } from "../src/api/git-http-broker.ts";
import { brokerCredentialCall } from "../src/api/credential-broker.ts";
import { createPostgresCredentialUsageSink } from "../src/admin/postgres-credential-usage-sink.ts";
import { testDatabaseUrl } from "./support/test-database.ts";
import { testTenant } from "./support/test-tenant.ts";

const rec = {
  slug: "web-search",
  name: "Web search",
  secret: "tok",
  delivery: "broker",
  host: "api.search.example",
  maxRequestsPerDay: 1,
  deployments: false,
  enabled: true,
  source: "deployment",
};
const reader = { getServiceCredentialSecret: async () => ({ ...rec }) };
const claims = {
  actorId: "U1",
  scopeId: "personal:U1",
  aud: "credential-broker",
  credentials: ["web-search"],
  exp: Date.now() + 600_000,
};

type Captured = PassThrough & { statusCode?: number; getHeader(): undefined; writeHead(status: number): Captured };

function response(): Captured {
  const r = new PassThrough() as Captured;
  r.getHeader = () => undefined;
  r.writeHead = (status: number) => {
    r.statusCode = status;
    return r;
  };
  return r;
}

test("a credential with a daily cap is not relayed past it through the git broker either", async () => {
  const usage = createPostgresCredentialUsageSink(testDatabaseUrl());
  let jsonUpstream = 0;
  const fetchImpl = async () => {
    jsonUpstream++;
    return { status: 200, text: async () => "ok" };
  };
  const call = () =>
    brokerCredentialCall({
      tenant: testTenant,
      claims,
      body: { credential: "web-search", url: "https://api.search.example/search" },
      orgScopeId: "org:o",
      reader,
      fetchImpl,
      usage,
    } as unknown as Parameters<typeof brokerCredentialCall>[0]);
  assert.equal((await call()).status, 200);
  assert.equal((await call()).status, 429);
  assert.equal(jsonUpstream, 1);

  let gitUpstream = 0;
  const url = new URL(
    `${GIT_HTTP_BROKER_PREFIX}web-search/org/repo.git/info/refs?service=git-upload-pack`,
    "http://core.test",
  );
  const req = Object.assign(Readable.from([]), { headers: {} });
  const out = response();
  await brokerGitHttp({
    req,
    res: out,
    app: {},
    deps: {
      control: {},
      serviceCreds: reader,
      auditLog: { record: () => {} },
      credentialUsage: usage,
      gitHttpFetch: async () => {
        gitUpstream++;
        return { status: 200, headers: {}, body: null };
      },
    },
    secret: "s",
    auth: null,
    allowUnsignedSourceAuth: false,
    url,
    pathname: url.pathname,
    method: "GET",
    params: {},
    capability: claims,
    tenant: testTenant,
  } as unknown as Parameters<typeof brokerGitHttp>[0]);
  assert.equal(out.statusCode, 429);
  assert.equal(gitUpstream, 0);
});
