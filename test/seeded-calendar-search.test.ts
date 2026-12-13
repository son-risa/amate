import "./support/auto-fake-sprites.ts";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildApp, testCore } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { testDatabaseUrl } from "./support/test-database.ts";
import { personalScope } from "../src/types.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { createServer } from "../src/api/server.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import { signedRequestHeaders } from "../plugins/chassis/src/source-auth-sign.ts";

const SECRET = "seeded-calendar-search-secret".repeat(2);

test("an app found by search is titled in the reader's Accept-Language, falling back past a blank name", async () => {
  const config = testConfig({
    dataDir: mkdtempSync(join(tmpdir(), "resource-search-")),
    seedSkills: false,
    signingSecret: SECRET,
  });
  const built = buildApp(config);
  const pg = createPgPool(config.databaseUrl!);
  const server = createServer(built.app, {
    ...testCore(built),
    replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
    signingSecret: SECRET,
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  try {
    const seeded = [
      { id: "seeded-cal" },
      { id: "slugged-cal", name: "team-cal" },
      { id: "blank-cal", displayName: "  " },
      { id: "blank-plain", name: "calendar-notes", displayName: "  ", seed: undefined },
    ];
    for (const row of seeded)
      await pg.q("INSERT INTO deployments (id, json) VALUES ($1, $2)", [
        row.id,
        JSON.stringify({
          seed: "calendar",
          ...row,
          ownerScopeId: personalScope("U1"),
          createdBy: "U1",
          status: "running",
          currentVersion: 1,
          versions: [],
        }),
      ]);
    let nonce = 0;
    const titles = async (language: string) => {
      const path = `/v1/resources/search?principalId=U1&q=calendar&_n=${nonce++}`;
      const res = await fetch(`${base}${path}`, {
        headers: { ...signedRequestHeaders(SECRET, "GET", path, ""), "accept-language": language },
      });
      assert.equal(res.status, 200);
      return ((await res.json()) as { hits: { kind: string; id: string; title: string }[] }).hits
        .filter((h) => h.kind === "apps")
        .map((h) => [h.id, h.title])
        .sort();
    };
    assert.deepEqual(await titles("en"), [
      ["blank-cal", "Calendar"],
      ["blank-plain", "calendar-notes"],
      ["seeded-cal", "Calendar"],
      ["slugged-cal", "Calendar"],
    ]);
    assert.deepEqual(await titles("ja"), [
      ["blank-cal", "予定表"],
      ["blank-plain", "calendar-notes"],
      ["seeded-cal", "予定表"],
      ["slugged-cal", "予定表"],
    ]);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pg.close();
  }
});
