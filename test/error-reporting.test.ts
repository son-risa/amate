import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { gunzipSync } from "node:zlib";
import { isStartupDbConnectTimeout, sanitizeErrorEvent } from "../plugins/chassis/src/error-reporting.ts";
import { sanitizeTransactionEvent, traceStatus } from "../plugins/chassis/src/timing.ts";

test("error event allowlist excludes content, credentials, paths and ambient scope", () => {
  const clean = sanitizeErrorEvent({
    type: undefined,
    message: "private-prompt",
    logentry: { message: "private-prompt" },
    user: { email: "private-email" },
    request: { data: "private-body", headers: { authorization: "private-token" } },
    breadcrumbs: [{ message: "private-breadcrumb" }],
    extra: { payload: "private-payload" },
    contexts: { private: { value: "private-context" } },
    server_name: "private-host",
    transaction: "private-url",
    tags: { service: "core", deployment: "test", private: "private-tag", error_code: "run:failed" },
    exception: {
      values: [
        {
          type: "TypeError",
          value: "private-message",
          stacktrace: {
            frames: [
              {
                filename: "/private-user/src/server.ts?private-query",
                function: "serve",
                lineno: 42,
                vars: { token: "private-local" },
                context_line: "private-source",
                pre_context: ["private-before"],
              },
            ],
          },
        },
      ],
    },
  });
  assert.doesNotMatch(JSON.stringify(clean), /private/);
  assert.equal(clean.exception?.values?.[0]?.type, "TypeError");
  assert.deepEqual(clean.exception?.values?.[0]?.stacktrace?.frames?.[0], {
    filename: "server.ts",
    function: "serve",
    lineno: 42,
    colno: undefined,
    in_app: undefined,
  });
  assert.deepEqual(clean.fingerprint, ["{{ default }}", "run:failed"]);
});

async function runReporting(body: string, enabled = true, env: Record<string, string> = {}) {
  const events: Record<string, any>[] = [];
  const transactions: Record<string, any>[] = [];
  const headers: Record<string, any>[] = [];
  const outbound: Record<string, unknown>[] = [];
  const collector = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const lines = (req.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body).toString().split("\n");
    if (req.url?.includes("outbound")) {
      outbound.push(req.headers);
      res.end("{}");
      return;
    }
    if (lines[0]) headers.push(JSON.parse(lines[0]));
    for (let i = 1; i + 1 < lines.length; i += 2) {
      const type = JSON.parse(lines[i]!).type;
      if (type === "event") events.push(JSON.parse(lines[i + 1]!));
      if (type === "transaction") transactions.push(JSON.parse(lines[i + 1]!));
    }
    res.end("{}");
  });
  collector.listen(0, "127.0.0.1");
  await once(collector, "listening");
  const address = collector.address();
  assert.ok(address && typeof address !== "string");
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import * as Sentry from '@sentry/node';
    import { initializeErrorReporting, reportBackendError, flushErrorReporting, nameRequest, traceCarrier, traceQueued, startDispatchTrace } from './plugins/chassis/src/error-reporting.ts';
    initializeErrorReporting(Sentry, 'test');
    ${body}
  `,
    ],
    {
      cwd: new URL("..", import.meta.url),
      env: {
        ...process.env,
        SENTRY_DSN: enabled ? `http://public@127.0.0.1:${address.port}/42` : "",
        SENTRY_ENVIRONMENT: "verification",
        SENTRY_RELEASE: "test-release",
        SENTRY_DEPLOYMENT: "test-deployment",
        COLLECTOR_PORT: String(address.port),
        ...env,
        ...(env.CORE_API_URL === "collector" ? { CORE_API_URL: `http://127.0.0.1:${address.port}` } : {}),
      },
    },
  );
  let output = "";
  let errors = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  const timeout = setTimeout(() => child.kill("SIGKILL"), 30_000);
  try {
    const [code, signal] = await once(child, "exit");
    return { events, transactions, headers, outbound, code, signal, output, errors };
  } finally {
    clearTimeout(timeout);
    collector.closeAllConnections();
    await new Promise<void>((resolve) => collector.close(() => resolve()));
  }
}

test("real SDK sends one redacted exception when captured and logged, plus a classified record", async () => {
  const { events, code } = await runReporting(`
    const cause = Object.assign(new Error('private-cause'), { detail: 'Key (email)=(private-email) already exists' });
    const error = Object.assign(new TypeError('private-message', { cause }), { body: 'private-body', status: 500 });
    reportBackendError(error, undefined, { detail: 'private-extra' });
    console.error('private-request-url', error);
    reportBackendError(new Error('private-record'), 'run:failed');
    await flushErrorReporting();
  `);
  assert.equal(code, 0);
  assert.equal(events.length, 2);
  assert.ok(
    events[0]!.exception.values.length >= 2,
    "the cause travels as its own exception, so its redaction is what is tested",
  );
  assert.doesNotMatch(JSON.stringify(events), /private-/);
  assert.ok(events[0]!.exception.values[0].stacktrace.frames.length);
  assert.equal(events[0]!.tags.deployment, "test-deployment");
  assert.equal(events[0]!.release, "test-release");
  assert.equal(events[1]!.tags.error_code, "run:failed");
});

test("disabled reporting leaves process listeners and logging alone", async () => {
  const { events, code, output } = await runReporting(
    `
    console.log(process.listenerCount('unhandledRejection'), process.listenerCount('uncaughtException'));
    console.error(new Error('private-message'));
    await flushErrorReporting();
  `,
    false,
  );
  assert.equal(code, 0);
  assert.equal(output.trim(), "0 0");
  assert.equal(events.length, 0);
});

test("unhandled rejection flushes a fatal unhandled event and exits", async () => {
  const { events, code } = await runReporting(`Promise.reject(new Error('private-rejection'));`);
  assert.equal(code, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0]!.level, "fatal");
  assert.equal(events[0]!.exception.values[0].mechanism.handled, false);
});

test("fatal reporting preserves the core drain handler and avoids duplicate console events", async () => {
  const { events, code, output, errors } = await runReporting(`
    const { shutdownOnUncaught } = await import('./src/util/process-guard.ts');
    shutdownOnUncaught('qm', () => {
      setTimeout(async () => { console.log('drained'); await flushErrorReporting(); process.exit(1); }, 100);
    });
    setTimeout(() => { throw new TypeError('private-fatal'); }, 0);
  `);
  assert.equal(code, 1);
  assert.equal(output.trim(), "drained");
  assert.match(errors, /^\[qm\] uncaught exception; draining and exiting: TypeError: private-fatal$/m);
  assert.equal(events.length, 1);
  assert.equal(events[0]!.tags["request.surface"], undefined);
});

test("fatal log and report name the core route and request id in flight", async () => {
  const { events, code, errors } = await runReporting(`
    const { shutdownOnUncaught } = await import('./src/util/process-guard.ts');
    const { createInsecureTestServer } = await import('./src/api/server.ts');
    const { bindBootTenant } = await import('./src/tenants/boot.ts');
    await bindBootTenant(async () => '00000000-0000-4000-8000-0000000000a1');
    shutdownOnUncaught('qm', () => setTimeout(async () => { await flushErrorReporting(); process.exit(1); }, 50));
    const blobTransfer = { open: () => new Promise(() => setTimeout(() => Promise.reject(new TypeError('terminated')), 0)) };
    const server = createInsecureTestServer({}, { blobTransfer });
    server.listen(0, '127.0.0.1', () => {
      void fetch('http://127.0.0.1:' + server.address().port + '/v1/blobs/blob_7f3a9c?token=private-query', { headers: { 'x-request-id': 'req-42' } });
    });
  `);
  assert.equal(code, 1);
  assert.match(
    errors,
    /^\[qm\] unhandled rejection during core GET \/v1\/blobs\/:id \(request id req-42\); draining and exiting: TypeError: terminated$/m,
  );
  assert.doesNotMatch(errors, /blob_7f3a9c|private-query/);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0]!.tags, { service: "test", deployment: "test-deployment" });
});

test("fatal log marks a request that finished before its work failed", async () => {
  const { events, code, errors } = await runReporting(`
    const { createServer } = await import('node:http');
    const { withRequestContext } = await import('./plugins/chassis/src/error-reporting.ts');
    const { findRoute } = await import('./plugins/chassis/src/router.ts');
    const { shutdownOnUncaught } = await import('./src/util/process-guard.ts');
    shutdownOnUncaught('qm', () => setTimeout(async () => { await flushErrorReporting(); process.exit(1); }, 50));
    const routes = [{ method: 'GET', path: '/api/files/:id/content' }];
    const server = createServer((req, res) => withRequestContext('web-ui', req, res, () => {
      findRoute(routes, req.method, new URL(req.url, 'http://local').pathname);
      res.once('close', () => setTimeout(() => { throw new TypeError('private-fatal'); }, 0));
      res.end();
    }));
    server.listen(0, '127.0.0.1', () => {
      void fetch('http://127.0.0.1:' + server.address().port + '/api/files/f8c1e2/content?sig=private-query', { headers: { 'fly-request-id': 'edge-7', 'x-request-id': 'client-9' } });
    });
  `);
  assert.equal(code, 1);
  assert.match(
    errors,
    /^\[qm\] uncaught exception after web-ui GET \/api\/files\/:id\/content \(request id edge-7\) finished; draining and exiting:/m,
  );
  assert.doesNotMatch(errors, /f8c1e2|private-query|client-9/);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0]!.tags, { service: "test", deployment: "test-deployment" });
});

test("operator error records retain local details and send one classified event after safe logging", async () => {
  const { events, code, output } = await runReporting(`
    const { withErrorReporting } = await import('./src/admin/error-log.ts');
    const { createPostgresErrorLog } = await import('./src/admin/postgres-error-log.ts');
    const { testDatabaseUrl } = await import('./test/support/test-database.ts');
    const { testTenant } = await import('./test/support/test-tenant.ts');
    const errors = withErrorReporting(createPostgresErrorLog(testDatabaseUrl()));
    const error = new Error('private-job-failure');
    console.error('[worker] private-job-failure');
    errors.record(testTenant, {category:'turn', code:'failed', message:error.message, scopeLabel:'private-scope'}, error);
    await errors.flush();
    console.log((await errors.list(testTenant))[0].message);
    await flushErrorReporting();
    process.exit(0);
  `);
  assert.equal(code, 0);
  assert.equal(output.trim(), "private-job-failure");
  assert.equal(events.length, 1);
  assert.equal(events[0]!.tags.error_code, "turn:failed");
  assert.doesNotMatch(JSON.stringify(events), /private-/);
});

test("transaction allowlist keeps timing shape only and rejects unsafe names", () => {
  const clean = sanitizeTransactionEvent(
    {
      type: "transaction",
      event_id: "b".repeat(32),
      transaction: "GET /v1/sessions/:id",
      transaction_info: { source: "url" },
      start_timestamp: 10,
      timestamp: 10.5,
      environment: "verification",
      release: "test-release",
      user: { id: "private-user" },
      request: { url: "https://private-host/v1/sessions/private-id", headers: { authorization: "private-token" } },
      breadcrumbs: [{ message: "private-breadcrumb" }],
      extra: { sql: "private-sql" },
      server_name: "private-host",
      spans: [
        { span_id: "1", trace_id: "2", description: "SELECT private", start_timestamp: 10, timestamp: 10.1, data: {} },
      ],
      tags: { service: "core", http_status: "private", private: "private-tag", surface: "private-tag" },
      measurements: { queue_wait: { value: 5, unit: "millisecond" }, private: { value: 1, unit: "millisecond" } },
      contexts: {
        trace: {
          trace_id: "a".repeat(32),
          span_id: "c".repeat(16),
          op: "http.server",
          status: "ok",
          data: { private: 1, http_status: "200", surface: "web", page: "private id", "sentry.sample_rate": 1 },
        },
        otel: { resource: { "service.name": "private-host" } },
        runtime: { name: "node" },
        private: { value: "private-context" },
      },
    },
    "node",
  );
  assert.doesNotMatch(JSON.stringify(clean), /private/);
  assert.equal(clean?.transaction, "GET /v1/sessions/:id");
  assert.deepEqual(clean?.transaction_info, { source: "route" });
  assert.deepEqual(clean?.tags, { service: "core", http_status: "200", surface: "web", page: "other" });
  assert.deepEqual(clean?.measurements, { queue_wait: { value: 5, unit: "millisecond" } });
  assert.deepEqual(clean?.spans, []);
  assert.deepEqual(clean?.contexts?.trace, {
    trace_id: "a".repeat(32),
    span_id: "c".repeat(16),
    op: "http.server",
    status: "ok",
    origin: "manual",
  });
  const base = {
    type: "transaction" as const,
    start_timestamp: 1,
    timestamp: 2,
    contexts: { trace: { trace_id: "a".repeat(32), span_id: "c".repeat(16), op: "queue.task", status: "ok" } },
  };
  for (const transaction of ["GET /v1/sessions/1234?token=private", "private text", "GET https://x/", undefined])
    assert.equal(sanitizeTransactionEvent({ ...base, transaction }, "node"), null);
  assert.equal(sanitizeTransactionEvent({ ...base, transaction: "run", timestamp: 0 }, "node"), null);
  assert.equal(sanitizeTransactionEvent({ ...base, transaction: "run", contexts: {} }, "node"), null);
  const traced = (op: string, status: string) => ({
    ...base,
    transaction: "run",
    contexts: { trace: { ...base.contexts.trace, op, status } },
  });
  assert.equal(sanitizeTransactionEvent(traced("private.op", "ok"), "node"), null);
  assert.equal(sanitizeTransactionEvent(traced("queue.task", "private status"), "node"), null);
  assert.equal(sanitizeTransactionEvent(traced("queue.task", "ok"), "node")?.contexts?.trace?.op, "queue.task");
  const bucketed = sanitizeTransactionEvent(
    {
      ...traced("queue.task", "ok"),
      contexts: {
        trace: {
          ...base.contexts.trace,
          op: "queue.task",
          status: "ok",
          data: { surface: "private-surface", origin: "private-origin", http_status: "private", page: "private" },
        },
      },
    },
    "node",
  );
  assert.deepEqual(bucketed?.tags, { surface: "other", origin: "other", http_status: "other", page: "other" });
  const inherited = sanitizeTransactionEvent(
    {
      ...traced("queue.task", "ok"),
      contexts: {
        trace: {
          ...base.contexts.trace,
          op: "queue.task",
          status: "ok",
          data: { toString: "private prompt", constructor: "private-user", hasOwnProperty: "private" },
        },
      },
    },
    "node",
  );
  assert.deepEqual(inherited?.tags, {});
});

test("trace statuses map HTTP outcomes", () => {
  assert.deepEqual([200, 302, 401, 403, 404, 429, 422, 500].map(traceStatus), [
    "ok",
    "ok",
    "unauthenticated",
    "permission_denied",
    "not_found",
    "resource_exhausted",
    "invalid_argument",
    "internal_error",
  ]);
});

const TRACED_REQUESTS = `
  const { createServer } = await import('node:http');
  const collectorUrl = 'http://127.0.0.1:' + process.env.COLLECTOR_PORT;
  let carrier;
  let declinedCarrier;
  let reported = false;
  const server = createServer(async (req, res) => {
    nameRequest(req.method, '/v1/things/:id');
    if (req.url.startsWith('/v1/declined')) declinedCarrier = traceCarrier();
    if (req.url.startsWith('/v1/forged')) {
      reportBackendError(new Error('forged-error'));
      console.log('forged-carrier ' + JSON.stringify(traceCarrier() ?? null));
    }
    if (!reported) {
      reported = true;
      carrier = traceCarrier();
      reportBackendError(new Error('handler-error'));
    }
    await fetch('http://127.0.0.1:' + process.env.COLLECTOR_PORT + '/private-outbound/private-path?token=private-query', {
      headers: { 'x-private': 'private-header' },
    }).catch(() => {});
    res.end('ok');
    setTimeout(() => fetch(collectorUrl + '/private-detached/private-path?token=private-late').catch(() => {}), 100);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  await fetch(collectorUrl + '/private-unparented-outbound/private-path?token=private-root', { headers: { 'x-outside': 'any-span' } }).catch(() => {});
  const forged = { 'sentry-trace': '0123456789abcdef0123456789abcdef-0123456789abcdef-1', baggage: 'sentry-sample_rand=0.00000001,sentry-transaction=private-dsc,sentry-user_id=private-user,sentry-private=private-key,sentry-release=private-release,sentry-environment=private-env,sentry-public_key=private-pk,sentry-trace_id=private-trace,third=private-third' };
  await fetch(base + '/v1/things/private-id?token=private-token', { headers: { 'x-qm-signature': 'private-signature', cookie: 'private-cookie' } });
  await fetch(base + '/v1/forged/private-id', { headers: forged });
  await fetch(base + '/v1/declined/1', { headers: { 'sentry-trace': 'fedcba9876543210fedcba9876543210-fedcba9876543210-0' } });
  console.log('declined-carrier ' + JSON.stringify(declinedCarrier ?? null));
  await traceQueued(declinedCarrier, 'declined-run', {}, async () => {});
  await fetch(base + '/healthz');
  await fetch(base + '/v1/runs/private-id/events');
  await traceQueued(carrier, 'run', { 'messaging.message.id': 'run-1', 'qm.surface': 'web', private: 'private-attribute' }, async () => {
    Sentry.getIsolationScope().setTag('leak', 'private-tag');
    const dispatch = startDispatchTrace();
    await new Promise((resolve) => setTimeout(resolve, 20));
    dispatch.firstToken();
    dispatch.end();
  });
  await traceQueued(undefined, 'stopped-run', {}, async () => ({ stopped: true }), (result) => result.stopped);
  await new Promise((resolve) => setTimeout(resolve, 300));
  reportBackendError(new Error('private-error'));
  server.close();
  await flushErrorReporting();
`;

test("tracing is off unless a valid sample rate is configured; errors still report", async () => {
  for (const env of [{}, { SENTRY_TRACES_SAMPLE_RATE: "5" }, { SENTRY_TRACES_SAMPLE_RATE: "0" }] as Record<
    string,
    string
  >[]) {
    const run = await runReporting(TRACED_REQUESTS, true, env);
    assert.equal(run.code, 0);
    assert.equal(run.transactions.length, 0);
    assert.equal(run.events.length, 3);
  }
});

test("sampled requests and queued runs become scrubbed, connected transactions", async () => {
  const on = await runReporting(TRACED_REQUESTS, true, { SENTRY_TRACES_SAMPLE_RATE: "1" });
  assert.equal(on.code, 0);
  assert.equal(on.events.length, 3);
  assert.match(
    /declined-carrier (.*)/.exec(on.output)?.[1] ?? "",
    /^\{"sentryTrace":"fedcba9876543210fedcba9876543210-[0-9a-f]{16}-0"\}$/,
    "a run queued by an unsampled request carries the negative decision",
  );
  assert.ok(
    on.transactions.every(
      (event) =>
        event.transaction !== "declined-run" && event.contexts.trace.trace_id !== "fedcba9876543210fedcba9876543210",
    ),
    "a run queued by an unsampled request is not resampled",
  );
  const forgedCarrier = /forged-carrier (.*)/.exec(on.output)?.[1];
  assert.ok(forgedCarrier && forgedCarrier !== "null", "a continued request still hands its trace to runs");
  assert.doesNotMatch(forgedCarrier, /private/);
  assert.deepEqual(Object.keys(JSON.parse(forgedCarrier)), ["sentryTrace"]);
  assert.match(forgedCarrier, /"sentryTrace":"0123456789abcdef0123456789abcdef-/);
  assert.doesNotMatch(JSON.stringify(on.transactions), /private/);
  assert.doesNotMatch(JSON.stringify(on.headers), /private/);
  const items = new Map([...on.events, ...on.transactions].map((item) => [item.event_id, item]));
  const traced = on.headers.filter((h) => h.trace);
  assert.ok(traced.length >= on.events.length + on.transactions.length, "every envelope carries a trace header");
  for (const header of traced) {
    const item = items.get(header.event_id);
    assert.equal(header.trace.trace_id, item?.contexts.trace.trace_id, "the envelope trace header matches its event");
    assert.equal(header.trace.release, "test-release");
  }
  assert.doesNotMatch(JSON.stringify(on.events), /private|handler-error|forged-error/);
  assert.ok(
    on.events.every((event) => event.transaction === undefined),
    "errors stay sanitized while traced",
  );
  assert.deepEqual(
    on.transactions.filter((event) => ["db", "http.client"].includes(event.contexts.trace.op)),
    [],
    "detached and unparented work is not sent as its own transaction",
  );
  const names = on.transactions.map((event) => event.transaction);
  assert.deepEqual(names.sort(), ["GET /v1/things/:id", "GET /v1/things/:id", "run", "stopped-run"].sort());
  assert.equal(
    on.transactions.find((event) => event.transaction === "stopped-run")?.contexts.trace.data["qm.cancelled"],
    true,
  );
  const [request] = on.transactions.filter(
    (event) => event.transaction === "GET /v1/things/:id" && event.contexts.trace.op === "http.server",
  );
  assert.ok(request, "the routed request is named by its template");
  assert.equal(request.contexts.trace.data["http.route"], "/v1/things/:id");
  assert.equal(request.request, undefined);
  assert.deepEqual(request.spans, [], "child spans, with their SQL verbs and outbound origins, stay out of Sentry");
  const run = on.transactions.find((event) => event.transaction === "run")!;
  assert.equal(run.contexts.trace.op, "queue.process");
  assert.equal(run.contexts.trace.trace_id, request.contexts.trace.trace_id, "the run continues the request's trace");
  assert.equal(run.contexts.trace.data["messaging.message.id"], "run-1");
  assert.equal(run.contexts.trace.data["qm.surface"], "web");
  assert.ok(run.contexts.trace.data.time_to_first_text >= 15);
  assert.deepEqual(run.tags, { service: "test", deployment: "test-deployment" });
  assert.equal(run.release, "test-release");
  assert.equal(run.environment, "verification");
  for (const event of on.transactions) {
    assert.equal(event.server_name, undefined);
    assert.deepEqual(Object.keys(event.contexts), ["trace"]);
  }
});

test("trace context goes only to QM's own services", async () => {
  const external = await runReporting(TRACED_REQUESTS, true, { SENTRY_TRACES_SAMPLE_RATE: "1" });
  assert.ok(external.outbound.length > 0);
  assert.ok(external.outbound.every((h) => h["sentry-trace"] === undefined && h.baggage === undefined));
  const internal = await runReporting(TRACED_REQUESTS, true, {
    SENTRY_TRACES_SAMPLE_RATE: "1",
    CORE_API_URL: "collector",
  });
  assert.ok(internal.outbound.some((h) => typeof h["sentry-trace"] === "string"));
  const outside = internal.outbound.find((h) => h["x-outside"] === "any-span");
  assert.ok(outside);
  assert.doesNotMatch(
    String(outside["sentry-trace"] ?? ""),
    /-[01]$/,
    "a call made outside any request or run leaves sampling to the service it calls",
  );
});

test("provider refusals and key-account failures are logged but never reported; revoked keys and transient failures are", async () => {
  const { events, code, output } = await runReporting(`
    console.error = () => {};
    const { reportFailure } = await import('./src/util/errors.ts');
    const { withErrorReporting } = await import('./src/admin/error-log.ts');
    const { providerTurnError } = await import('./src/model/provider-error.ts');
    const { testTenant } = await import('./test/support/test-tenant.ts');
    const logged = [];
    const errors = withErrorReporting({ record: (t, e) => logged.push(e.code), flush: async () => {}, list: async () => [], count: async () => 0 });
    const failures = {
      account: providerTurnError({ errorMessage: '402 billing', providerError: { status: 402, type: 'billing_error', code: 'insufficient_credits' } }),
      refusal: providerTurnError({ rawStopReason: 'refusal', errorMessage: 'blocked under the usage policy' }),
      revoked: providerTurnError({ errorMessage: '401 invalid x-api-key', providerError: { status: 401, type: 'authentication_error' } }),
      transient: providerTurnError({ errorMessage: '529 overloaded', providerError: { status: 529, type: 'overloaded_error' } }),
    };
    for (const [code, error] of Object.entries(failures)) errors.record(testTenant, { category: 'turn', code, message: error.raw, scopeLabel: 'private-scope' }, error);
    reportFailure('model verification', providerTurnError({ errorMessage: '402', providerError: { status: 402 } }));
    await flushErrorReporting();
    console.log(JSON.stringify(logged));
    process.exit(0);
  `);
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(output.trim()), ["account", "refusal", "revoked", "transient"]);
  assert.equal(events.map((e) => e.tags.error_code).join(), "turn:revoked,turn:transient");
});

test("reportFailure sends one classified event per distinct failure and skips cancellations and recorded errors", async () => {
  const { events, code } = await runReporting(`
    const { reportFailure } = await import('./src/util/errors.ts');
    const { withErrorReporting } = await import('./src/admin/error-log.ts');
    const { createPostgresErrorLog } = await import('./src/admin/postgres-error-log.ts');
    const { testDatabaseUrl } = await import('./test/support/test-database.ts');
    const { testTenant } = await import('./test/support/test-tenant.ts');
    const errors = withErrorReporting(createPostgresErrorLog(testDatabaseUrl()));
    const recorded = new Error('private-turn-failure');
    errors.record(testTenant, {category:'turn', code:'error', message:recorded.message, scopeLabel:'private-scope'}, recorded);
    reportFailure('scheduler: fire', recorded);
    reportFailure('scheduler: fire', new DOMException('private-cancel', 'AbortError'));
    const infra = new Error('private-db-down');
    reportFailure('scheduler: tick', infra);
    reportFailure('worker: background run crashed', infra);
    reportFailure('audit: persist event', 'private-string-throw');
    const reportedFirst = new Error('private-tool-failure');
    reportFailure('tools: persist artifact', reportedFirst);
    errors.record(testTenant, {category:'turn', code:'error', message:reportedFirst.message, scopeLabel:'private-scope'}, reportedFirst);
    await flushErrorReporting();
    process.exit(0);
  `);
  assert.equal(code, 0);
  assert.deepEqual(
    events.map((event) => event.tags.error_code),
    ["turn:error", "scheduler:tick", "audit:persist_event", "tools:persist_artifact"],
  );
  assert.doesNotMatch(JSON.stringify(events), /private-/);
  assert.equal(events[1]!.exception.values[0].value, "scheduler:tick");
});

test("a database connect timeout counts as transient only in the first five minutes after start", () => {
  const poolTimeout = new Error("timeout exceeded when trying to connect");
  const wrapped = new Error("session-returns: sweep failed", {
    cause: new Error("Connection terminated due to connection timeout", {
      cause: new Error("Connection terminated unexpectedly"),
    }),
  });
  assert.equal(isStartupDbConnectTimeout(poolTimeout, 30_000), true);
  assert.equal(isStartupDbConnectTimeout(wrapped, 30_000), true);
  assert.equal(isStartupDbConnectTimeout(poolTimeout, 5 * 60_000), false);
  assert.equal(isStartupDbConnectTimeout(new Error("Connection terminated unexpectedly"), 30_000), false);
  assert.equal(isStartupDbConnectTimeout(new Error("relation does not exist"), 30_000), false);
  assert.equal(isStartupDbConnectTimeout("timeout exceeded when trying to connect", 30_000), false);
});

test("real SDK does not send a database connect timeout raised right after start, but still sends other failures", async () => {
  const { events, code } = await runReporting(`
    const { reportFailure } = await import('./src/util/errors.ts');
    reportFailure('cron-queue ticker: sweep failed', new Error('timeout exceeded when trying to connect'));
    reportFailure('session-returns: sweep failed', new Error('Connection terminated due to connection timeout'));
    reportFailure('scheduler: tick', new Error('private-db-down'));
    await flushErrorReporting();
  `);
  assert.equal(code, 0);
  assert.deepEqual(
    events.map((event) => event.tags.error_code),
    ["scheduler:tick"],
  );
});

test("human turns are always traced while other runs follow the configured rate", async () => {
  const sampled = await runReporting(
    `
    const { createServer } = await import('node:http');
    let declined;
    const { setRunAttribute } = await import('./plugins/chassis/src/error-reporting.ts');
    const server = createServer((req, res) => { declined = traceCarrier(); res.end('ok'); });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    await fetch('http://127.0.0.1:' + server.address().port + '/v1/things', { headers: { 'sentry-trace': 'fedcba9876543210fedcba9876543210-fedcba9876543210-0' } });
    server.close();
    for (let i = 0; i < 20; i++) {
      await traceQueued(undefined, 'human-run', { 'messaging.message.id': 'run-' + i, 'qm.surface': 'slack', 'qm.origin': 'human' }, async () => setRunAttribute('qm.started_by', 'person'));
      await traceQueued(undefined, 'cron-run', { 'qm.surface': 'cron', 'qm.origin': 'automation' }, async () => {});
      await traceQueued(undefined, 'subagent-run', { 'qm.origin': 'direct' }, async () => {});
    }
    await traceQueued(declined, 'human-after-unsampled-request', { 'qm.origin': 'human' }, async () => {});
    await traceQueued(declined, 'cron-after-unsampled-request', { 'qm.origin': 'automation' }, async () => {});
    await flushErrorReporting();
  `,
    true,
    { SENTRY_TRACES_SAMPLE_RATE: "0.000001" },
  );
  assert.equal(sampled.code, 0);
  const names = sampled.transactions.map((event) => event.transaction);
  assert.equal(names.filter((name) => name === "human-run").length, 20);
  assert.ok(names.includes("human-after-unsampled-request"));
  assert.deepEqual(
    names.filter((name) => !name.startsWith("human-")),
    [],
    "automation, direct and request transactions keep the configured rate and inherited decisions",
  );
  const human = sampled.transactions.find((event) => event.transaction === "human-run")!;
  assert.equal(human.contexts.trace.data["sentry.sample_rate"], 1);
  assert.deepEqual(human.tags, { service: "test", deployment: "test-deployment" });
  assert.equal(human.contexts.trace.data["qm.origin"], "human");
  assert.equal(human.contexts.trace.data["qm.started_by"], "person");
  assert.equal(human.contexts.trace.data["qm.surface"], "slack");
  assert.match(human.contexts.trace.data["messaging.message.id"], /^run-\d+$/);
});

test("execute stages reach Sentry as a run transaction that carries no spans", async () => {
  const { transactions } = await runReporting(
    `
    const { tracePhase, traceElapsed } = await import('./plugins/chassis/src/error-reporting.ts');
    await traceQueued(undefined, 'run', { 'qm.origin': 'human' }, () =>
      tracePhase('exec.run', async () => { traceElapsed('exec.command', 250); return { code: 3 }; }, {
        attributes: (ran) => ({ 'qm.exec.provider': 'sprites', 'qm.exec.exit_code': ran.code }),
      }),
    );
    await flushErrorReporting();
  `,
    true,
    { SENTRY_TRACES_SAMPLE_RATE: "1" },
  );
  const run = transactions.find((event) => event.transaction === "run");
  assert.ok(run, "the run transaction arrived");
  assert.deepEqual(run.spans, []);
});

test("ANR integration is registered when error reporting is enabled", async () => {
  const { code, output } = await runReporting(`
    console.log(Boolean(Sentry.getClient()?.getIntegrationByName("Anr")));
    await flushErrorReporting();
  `);
  assert.equal(code, 0);
  assert.equal(output.trim(), "true");
});
