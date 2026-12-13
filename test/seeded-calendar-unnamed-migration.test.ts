import { test } from "node:test";
import assert from "node:assert/strict";
import { createPgPool, migrateDatabase } from "../src/persistence/pg-pool.ts";
import type { PublishedApp } from "../src/deploy/deploy-store.ts";
import { testDatabaseUrl, testDeployBackings } from "./support/test-database.ts";

test("fork/0002 drops only the English default name an earlier core saved on seeded calendars", async () => {
  const url = testDatabaseUrl();
  await migrateDatabase(url);
  const { deployments } = testDeployBackings({}, url);
  const app = (id: string, more: Partial<PublishedApp>) =>
    ({
      id,
      ownerScopeId: "personal:ada",
      createdBy: "ada",
      status: "running",
      currentVersion: 1,
      versions: [],
      ...more,
    }) as PublishedApp;
  const rows = [
    app("default", { seed: "calendar", displayName: "Calendar" }),
    app("named", { seed: "calendar", displayName: "My week" }),
    app("plain", { displayName: "Calendar" }),
    app("lower", { seed: "calendar", displayName: "calendar" }),
    app("padded", { seed: "calendar", displayName: " Calendar" }),
    app("bare", { seed: "calendar" }),
  ];
  for (const row of rows) await deployments.put(row.id, row);
  const pg = createPgPool(url);
  await pg.q("DELETE FROM qm_schema_migrations WHERE id = 'fork/0002-seeded-calendar-unnamed'");
  await migrateDatabase(url);
  assert.deepEqual(await Promise.all(rows.map(async (row) => (await deployments.get(row.id))?.displayName)), [
    undefined,
    "My week",
    "Calendar",
    "calendar",
    " Calendar",
    undefined,
  ]);
  await pg.close();
});
