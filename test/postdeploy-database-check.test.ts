import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { runSessionSmoke } from "../src/deployment/postdeploy-smoke.ts";
import { testBareDatabaseUrl } from "./support/test-database.ts";

const core = createServer((req, res) => {
  const { pathname } = new URL(req.url!, "http://core");
  res.setHeader("content-type", "application/json");
  res.end(
    JSON.stringify({
      status: "ok",
      sessionId: "smoke",
      reply: "QM deployment canary passed.",
      session: { title: "Deployment canary" },
      items: [{ kind: "UserMessage" }, { kind: "AgentMessage" }],
      ...(pathname === "/v1/admin/errors" ? { errors: [] } : {}),
    }),
  );
});
before(() => new Promise<void>((resolve) => core.listen(0, "127.0.0.1", resolve)));
after(() => {
  core.closeAllConnections();
  return new Promise<void>((resolve) => core.close(() => resolve()));
});

test("the check after a swap fails and names a parallel-safe function that catches errors, or a broken index", async (t) => {
  const databaseUrl = testBareDatabaseUrl();
  const database = new pg.Client({ connectionString: databaseUrl });
  await database.connect();
  t.after(() => database.end());
  const check = () =>
    runSessionSmoke(
      {
        adminGrants: "josh@example.com:org_admin",
        orgId: "acme",
        portalIdentitySecret: "portal-person-secret",
        signingSecret: "source-secret",
        port: 0,
        databaseUrl,
      },
      `http://127.0.0.1:${(core.address() as AddressInfo).port}`,
    );
  await check();

  const catches = (safety: string) =>
    database.query(
      `CREATE OR REPLACE FUNCTION catches_errors() RETURNS void LANGUAGE plpgsql ${safety}
       AS $$ BEGIN PERFORM 1; EXCEPTION WHEN OTHERS THEN NULL; END $$`,
    );
  await catches("PARALLEL SAFE");
  await assert.rejects(check(), /parallel-safe PL\/pgSQL exception handlers: .*catches_errors/);
  await catches("PARALLEL UNSAFE");
  await check();

  await database.query("CREATE TABLE twins (id int); INSERT INTO twins VALUES (1), (1)");
  await assert.rejects(
    database.query("CREATE UNIQUE INDEX CONCURRENTLY twins_once ON twins (id)"),
    /could not create unique index/,
  );
  await assert.rejects(check(), /invalid PostgreSQL indexes: .*twins_once/);
  await database.query("DROP INDEX twins_once");
  await check();
});
