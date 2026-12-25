import { test } from "node:test";
import assert from "node:assert/strict";
import { createPostgresRunActivityStore } from "../src/runs/postgres-run-activity-store.ts";
import { storedItem } from "../src/sessions/items.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";

const URL = process.env.DATABASE_URL;
const skip = URL ? false : "set DATABASE_URL (a Postgres) to run the pg run-activity tests";

test("pg store: activity written by one instance is readable by another, in arrival order", { skip }, async () => {
  const writer = createPostgresRunActivityStore(URL!);
  const reader = createPostgresRunActivityStore(URL!);
  const runId = `test-run-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const at = (seq: number) => ({ sessionId: "s", seq, createdAt: seq });
  const call = storedItem({ kind: "ToolCall", tool: "execute", callId: "c1", body: { command: "ls" } }, at(1));
  const result = storedItem(
    { kind: "ToolResult", tool: "execute", callId: "c1", text: "ok", body: { code: 0 } },
    at(3),
  );
  try {
    await writer.append(runId, { item: call });
    await writer.append(runId, {
      marker: "text_start",
      seq: 1_000_000,
      createdAt: 2,
      phase: "commentary",
      streamOffset: 4,
    });
    await writer.append(runId, { item: result });

    const got = await reader.list(runId);
    assert.deepEqual(
      got.map((e) => ("item" in e ? e.item.kind : e.marker)),
      ["ToolCall", "text_start", "ToolResult"],
      "arrival order is preserved across instances (a text block start interleaves between call and result)",
    );
    assert.deepEqual(got[0], { item: call }, "items round-trip decoded");
    assert.deepEqual(
      got[1],
      { marker: "text_start", seq: 1_000_000, createdAt: 2, phase: "commentary", streamOffset: 4 },
      "text_start markers keep their phase and stream offset",
    );
    assert.deepEqual(got[2], { item: result });
    assert.deepEqual(await reader.list("no-such-run"), [], "unknown run is empty");
  } finally {
    await writer.close?.();
    await reader.close?.();
  }
});

test("pg store: a run keeps activity older than an hour until it ends", { skip }, async () => {
  const pg = createPgPool(URL!);
  const old = { marker: "text_start", seq: 1, createdAt: 1 } as const;
  const keptOnceAnotherInstancePrunes = async (status: string) => {
    const [writer, other] = [createPostgresRunActivityStore(URL!), createPostgresRunActivityStore(URL!)];
    await pg.query("INSERT INTO runs(id, session_id, status, request, created_at) VALUES ($1,'s',$1,'{}',1)", [status]);
    await writer.append(status, old);
    await other.append("another-run", old);
    const kept = (await other.list(status)).length === 1;
    await Promise.all([writer.close?.(), other.close?.()]);
    return kept;
  };
  try {
    for (const status of ["pending", "running"])
      assert.equal(await keptOnceAnotherInstancePrunes(status), true, status);
    for (const status of ["done", "failed"]) assert.equal(await keptOnceAnotherInstancePrunes(status), false, status);
  } finally {
    await pg.close();
  }
});
