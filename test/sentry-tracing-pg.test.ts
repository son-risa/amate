import { after, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { once } from "node:events";
import { gunzipSync } from "node:zlib";
import * as Sentry from "@sentry/node";
import {
  flushErrorReporting,
  initializeErrorReporting,
  startDispatchTrace,
  tracePhase,
  tracePoolCheckout,
  traceQueued,
} from "../plugins/chassis/src/error-reporting.ts";
import { configurePgPooling, createPgPool, withPgTransaction } from "../src/persistence/pg-pool.ts";

const URL = process.env.DATABASE_URL;
const skip = URL ? false : "set DATABASE_URL (a Postgres) to run the Postgres tracing test";

const captured: Record<string, any>[] = [];
const collector = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const lines = (req.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body).toString().split("\n");
  for (let i = 1; i + 1 < lines.length; i += 2) {
    if (JSON.parse(lines[i]!).type === "transaction") captured.push(JSON.parse(lines[i + 1]!));
  }
  res.end("{}");
});
collector.listen(0, "127.0.0.1");
await once(collector, "listening");
initializeErrorReporting(Sentry, "worker", {
  SENTRY_DSN: `http://public@127.0.0.1:${(collector.address() as AddressInfo).port}/1`,
  SENTRY_TRACES_SAMPLE_RATE: "1",
});
after(async () => {
  collector.closeAllConnections();
  await new Promise<void>((resolve) => collector.close(() => resolve()));
});

test("a run with Postgres queries reaches Sentry with no spans and no query text", { skip }, async () => {
  const pg = (await import("pg")).default;
  const pool = new pg.Pool({ connectionString: URL, max: 1 });
  let detached: Promise<unknown> | undefined;
  try {
    await Sentry.startSpan({ name: "probe", op: "queue.process" }, async () => {
      await pool.query("SELECT $1::text AS value, 'private-literal' AS literal", ["private-param"]);
      await pool.query("/* private-comment */ SELECT 1");
      await pool.query("private_not_sql").catch(() => undefined);
      detached = new Promise((resolve) => setTimeout(resolve, 300)).then(() =>
        pool.query("SELECT 'private-detached' AS late"),
      );
      await Promise.all([
        pool.query("SELECT pg_sleep(0.05)"),
        pool.query("UPDATE pg_settings SET setting = setting WHERE false"),
      ]);
    });
    await detached;
    for (let i = 0; i < 40 && !captured.some((event) => event.transaction === "probe"); i++) {
      await flushErrorReporting();
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const probe = captured.find((event) => event.transaction === "probe");
    assert.ok(probe, "the transaction arrived");
    await flushErrorReporting();
    assert.doesNotMatch(JSON.stringify(captured), /private/);
    assert.equal(
      captured.filter((event) => event.contexts.trace.op === "db").length,
      0,
      "work that outlives its transaction is not sent as a transaction of its own",
    );
    assert.doesNotMatch(JSON.stringify(probe), /private|pg_sleep|pg_settings|postgres(ql)?:\/\//);
    assert.deepEqual(probe.spans, []);
  } finally {
    await pool.end();
  }
});

test("a long run keeps its first-token time and sends no spans", { skip }, async () => {
  const pg = (await import("pg")).default;
  const pool = new pg.Pool({ connectionString: URL, max: 1 });
  try {
    await traceQueued(undefined, "long-run", {}, async () => {
      await Promise.all([pool.query("SELECT pg_sleep(0.02)"), pool.query("SELECT 'contended'")]);
      const dispatch = startDispatchTrace();
      for (let i = 0; i < 700; i++) await pool.query("SELECT $1::int", [i]);
      dispatch.firstToken();
      await pool.query("SELECT pg_sleep(0.02)");
    });
    for (let i = 0; i < 40 && !captured.some((event) => event.transaction === "long-run"); i++) {
      await flushErrorReporting();
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const run = captured.find((event) => event.transaction === "long-run");
    assert.ok(run, "the transaction arrived");
    assert.ok(run.contexts.trace.data.time_to_first_text > 0, "first-token time survives a late first token");
    assert.deepEqual(run.spans, []);
  } finally {
    await pool.end();
  }
});

test("a run with more spans than Sentry takes sends none of them", async () => {
  await traceQueued(undefined, "tied-run", {}, async () => {
    const start = Date.now() / 1000;
    for (let i = 0; i < 499; i++) {
      Sentry.startInactiveSpan({ name: "early", op: "task", startTime: start + i / 1000 }).end(
        start + i / 1000 + 0.0005,
      );
    }
    const tied = start + 1;
    Sentry.startSpan({ name: "parent", op: "task", startTime: tied }, () => {
      Sentry.startSpan({ name: "child", op: "task", startTime: tied }, () => {
        Sentry.startInactiveSpan({ name: "grandchild", op: "task", startTime: tied }).end(tied + 0.001);
      });
    });
  });
  for (let i = 0; i < 40 && !captured.some((event) => event.transaction === "tied-run"); i++) {
    await flushErrorReporting();
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const run = captured.find((event) => event.transaction === "tied-run");
  assert.ok(run, "the transaction arrived");
  assert.deepEqual(run.spans, []);
  assert.equal(run.contexts?.trace?.data?.["qm.truncated_spans"], undefined);
});

test("a pooled run reaches Sentry with its first-token time and no spans", { skip }, async () => {
  configurePgPooling({ queryMax: 1 });
  const store = createPgPool(URL!);
  const bounded = { timeoutMs: 5_000 };
  try {
    await store.q("SELECT 1");
    await traceQueued(undefined, "pooled-run", {}, async () => {
      for (let i = 0; i < 1_100; i++) await store.q("SELECT $1::int", [i], bounded);
      await Promise.all([
        store.q("SELECT pg_sleep(0.05)", [], bounded),
        store.q("UPDATE pg_settings SET setting = setting WHERE false", [], bounded),
      ]);
      await withPgTransaction(await store.pool(), (client) => client.query("SELECT 2"));
      const dispatch = startDispatchTrace();
      dispatch.firstToken();
      dispatch.end();
      await tracePhase("step.persist", async () => undefined);
    });
    const run = await arrived("pooled-run");
    assert.deepEqual(run.spans, []);
    assert.doesNotMatch(JSON.stringify(run), /pg_sleep|pg_settings|postgres(ql)?:\/\//);
    assert.ok(run.contexts.trace.data.time_to_first_text > 0);
  } finally {
    await store.close();
    configurePgPooling({});
  }
});

test("a waiting or failed pool checkout sends its run with no spans", { skip }, async () => {
  configurePgPooling({ queryMax: 1 });
  const store = createPgPool(URL!);
  try {
    const pool = await store.pool();
    const held = await pool.connect();
    const waiting = traceQueued(undefined, "waiting-run", {}, () => pool.query("SELECT 1"));
    await traceQueued(undefined, "releasing-run", {}, async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      held.release();
    });
    await waiting;
    await store.close();
    await traceQueued(undefined, "closed-pool-run", {}, () => assert.rejects(pool.query("SELECT 1"), /calling end/));
    for (const name of ["waiting-run", "releasing-run", "closed-pool-run"])
      assert.deepEqual((await arrived(name)).spans, [], name);
  } finally {
    await store.close();
    configurePgPooling({});
  }
});

test("a run with failed spans sends none of them and no status text", async () => {
  await traceQueued(undefined, "failed-spans-run", {}, async () => {
    await assert.rejects(tracePoolCheckout(() => Promise.reject(new Error("private-no-connection"))));
    for (const message of ["unavailable", "private-driver-text"])
      Sentry.startInactiveSpan({ name: "GET https://example.com/private", op: "http.client" })
        .setStatus({ code: 2, message })
        .end();
  });
  const run = await arrived("failed-spans-run");
  assert.deepEqual(run.spans, []);
  assert.doesNotMatch(JSON.stringify(run), /private/);
});

async function arrived(name: string): Promise<Record<string, any>> {
  for (let i = 0; i < 40 && !captured.some((event) => event.transaction === name); i++) {
    await flushErrorReporting();
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const run = captured.find((event) => event.transaction === name);
  assert.ok(run, "the transaction arrived");
  return run;
}

function query(startTime: number, seconds: number): void {
  Sentry.startInactiveSpan({ name: "SELECT", op: "db", startTime }).end(startTime + seconds);
}

test("a run past the span limit keeps its model-request and first-token times and sends no spans", async () => {
  await traceQueued(undefined, "busy-run", {}, async () => {
    const start = Date.now() / 1000;
    for (let i = 0; i < 600; i++) query(start + i / 10_000, 0.0005);
    await tracePhase(
      "turn.memory_snapshot",
      async () => {
        query(start + 0.1, 0.0005);
        return [1, 2, 3];
      },
      { attributes: (facts) => ({ "qm.facts": facts.length }) },
    );
    const dispatch = startDispatchTrace();
    for (let i = 0; i < 300; i++) query(start + 0.2 + i / 10_000, 0.0005);
    query(start + 0.3, 1.4);
    Sentry.startInactiveSpan({ name: "POST https://model.example/v1/messages", op: "http.client" }).end();
    dispatch.modelRequest();
    await new Promise((resolve) => setTimeout(resolve, 5));
    dispatch.firstToken();
    dispatch.end();
  });
  const run = await arrived("busy-run");
  assert.deepEqual(run.spans, []);
  assert.equal(run.contexts?.trace?.data?.["qm.truncated_spans"], undefined);
  assert.ok(run.contexts.trace.data.time_to_model_request > 0);
  assert.ok(run.contexts.trace.data.time_to_first_text >= run.contexts.trace.data.time_to_model_request);
});

test("first-token time lands on the run even when the stream calls back outside the run's context, with no spans sent", async () => {
  const { EventEmitter } = await import("node:events");
  const stream = new EventEmitter();
  let first: (() => void) | undefined;
  stream.on("delta", () => first?.());
  const outside = new Promise<void>((resolve) => setTimeout(resolve, 30)).then(() => stream.emit("delta"));
  await traceQueued(undefined, "detached-stream-run", {}, async () => {
    const dispatch = startDispatchTrace();
    first = () => dispatch.firstToken();
    await outside;
    dispatch.end();
  });
  const run = await arrived("detached-stream-run");
  assert.ok(run.contexts.trace.data.time_to_first_text >= 20);
  assert.deepEqual(run.spans, []);
});
