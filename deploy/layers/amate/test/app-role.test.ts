import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import pg from "pg";
import { testBareDatabaseUrl } from "../../../../test/support/test-database.ts";
import { definedShellFunction, inheritedEnv, shellAssignment } from "./fixture.ts";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const START_ALL = readFileSync(join(ROOT, "deploy/layers/amate/start-all.sh"), "utf8");

function startAll(databaseUrl: string, dir: string, command: string, env: NodeJS.ProcessEnv = {}) {
  const script = [
    `cd ${JSON.stringify(ROOT)} || exit 9`,
    'SLOT=""',
    `LOGDIR=${JSON.stringify(dir)}`,
    shellAssignment(START_ALL, "APP_ROLE"),
    ...["port_of", "core_env", "prepare_db"].map((name) => definedShellFunction(START_ALL, name)),
    command,
  ].join("\n");
  return spawnSync("bash", ["-c", script], {
    encoding: "utf8",
    timeout: 120_000,
    env: {
      ...inheritedEnv(),
      DATABASE_URL: databaseUrl,
      NODE_ENV: "test",
      SANDBOX_BACKEND: "local",
      CONNECTOR_SECRET_KEY: "app-role-test-connector-secret-0123456789",
      CAPABILITY_SECRET: "app-role-test-capability-secret-0123456789",
      DATA_DIR: join(dir, "data"),
      ...env,
    },
  });
}

const READ_AS_CORE = `
import { withTenant } from "./src/tenants/context.ts";
import { createPostgresSessionStore } from "./src/sessions/postgres-session-store.ts";
import { createPostgresFileArtifactStore } from "./src/files/postgres-file-artifact-store.ts";
const [tenant, sessionId, fileId] = process.argv.slice(1);
const url = process.env.DATABASE_URL;
const sessions = createPostgresSessionStore(url);
const files = createPostgresFileArtifactStore(url, {});
const seen = await withTenant(tenant, async () => ({
  session: (await sessions.get(sessionId))?.id ?? null,
  file: (await files.get(fileId))?.id ?? null,
}));
console.log(JSON.stringify(seen));
process.exit(0);
`;

test(
  "core started the way start-all.sh starts it, bound to one tenant, cannot see another tenant's session or file",
  { skip: !process.env.DATABASE_URL, timeout: 180_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "app-role-"));
    const url = testBareDatabaseUrl();
    try {
      const prepared = startAll(url, dir, "prepare_db");
      assert.equal(prepared.status, 0, `${prepared.stderr}\n${readFileSync(join(dir, "db.log"), "utf8")}`);

      const owner = new pg.Client({ connectionString: url });
      await owner.connect();
      const scope = "personal:someone@example.com";
      let north: string, south: string;
      try {
        const tenant = async (brand: string) =>
          (
            await owner.query<{ id: string }>(
              "INSERT INTO tenants (settings) VALUES (jsonb_build_object('brandName', $1::text)) RETURNING id::text AS id",
              [brand],
            )
          ).rows[0]!.id;
        north = await tenant("north");
        south = await tenant("south");
        await owner.query(
          "INSERT INTO sessions (id, type, scope_id, thread_ref, created_at, tenant_id) VALUES ('north-session', 'dm', $1, 'web:north', 1, $2)",
          [scope, north],
        );
        await owner.query(
          `INSERT INTO file_artifacts (created_at, updated_at, id, owner_scope_id, path, name, mimetype, size_bytes, direction, created_by, tenant_id)
           VALUES (1, 1, 'north-file', $1, '/north.txt', 'north.txt', 'text/plain', 1, 'upload', 'someone@example.com', $2)`,
          [scope, north],
        );
      } finally {
        await owner.end();
      }

      const read = (tenant: string) =>
        startAll(
          url,
          dir,
          `env $(core_env) node --input-type=module -e "$READ_AS_CORE" ${tenant} north-session north-file`,
          { READ_AS_CORE },
        );
      const own = read(north);
      assert.equal(own.status, 0, own.stderr);
      assert.deepEqual(JSON.parse(own.stdout), { session: "north-session", file: "north-file" });
      const other = read(south);
      assert.equal(other.status, 0, other.stderr);
      assert.deepEqual(JSON.parse(other.stdout), { session: null, file: null });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "start-all.sh migrates with the secrets it starts core with, so a production config that requires them still migrates",
  { skip: !process.env.DATABASE_URL, timeout: 180_000 },
  () => {
    const dir = mkdtempSync(join(tmpdir(), "app-role-"));
    try {
      const prepared = startAll(
        testBareDatabaseUrl(),
        dir,
        "unset ANTHROPIC_API_KEY\nCORE_ENV=(ANTHROPIC_API_KEY=app-role-test-anthropic-key)\nprepare_db",
        { MODEL_PROVIDER: "anthropic" },
      );
      assert.equal(prepared.status, 0, `${prepared.stderr}\n${readFileSync(join(dir, "db.log"), "utf8")}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "start-all.sh refuses to start core when the pooled URL would reach Postgres as the owner",
  { skip: !process.env.DATABASE_URL, timeout: 180_000 },
  () => {
    const dir = mkdtempSync(join(tmpdir(), "app-role-"));
    const url = testBareDatabaseUrl();
    const pooled = new URL(url);
    pooled.searchParams.set("options", "-c role=none");
    try {
      const prepared = startAll(url, dir, "prepare_db", { DATABASE_POOL_URL: pooled.toString() });
      assert.equal(prepared.status, 78, `${prepared.stderr}\n${readFileSync(join(dir, "db.log"), "utf8")}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
