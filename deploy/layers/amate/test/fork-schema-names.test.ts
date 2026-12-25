import { test } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import {
  allPgMigrations,
  applyPgMigrations,
  definePgMigration,
  pgvectorAvailable,
  type PgMigration,
} from "../../../../src/persistence/pg-pool.ts";
import { testBareDatabaseUrl } from "../../../../test/support/test-database.ts";

const PUBLIC_CLASS = `JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'`;
const CATALOG = `
  SELECT 'relation ' || c.relname || ' ' || c.relkind::text || ' rls=' || c.relrowsecurity || '/' || c.relforcerowsecurity
      || ' owner=' || pg_get_userbyid(c.relowner) || ' acl=' || coalesce(c.relacl::text, '')
      || ' persistence=' || c.relpersistence::text || ' replica=' || c.relreplident::text
      || ' options=' || coalesce(array_to_string(c.reloptions, ','), '')
      || ' inherits=' || coalesce((SELECT string_agg(i.inhparent::regclass::text, ',' ORDER BY i.inhseqno)
                                   FROM pg_inherits i WHERE i.inhrelid = c.oid), '') AS line
    FROM pg_class c ${PUBLIC_CLASS}
  UNION ALL SELECT 'column ' || c.relname || '.' || a.attname || ' #' || a.attnum || ' ' || format_type(a.atttypid, a.atttypmod)
      || CASE WHEN a.attnotnull THEN ' not null' ELSE '' END || coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
      || ' identity=' || a.attidentity::text || ' generated=' || a.attgenerated::text
      || ' collation=' || coalesce(a.attcollation::regcollation::text, '')
      || ' storage=' || a.attstorage::text || ' acl=' || coalesce(a.attacl::text, '')
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    ${PUBLIC_CLASS} AND a.attnum > 0 AND NOT a.attisdropped
  UNION ALL SELECT 'constraint ' || k.conrelid::regclass::text || ' ' || k.conname || ' ' || pg_get_constraintdef(k.oid)
    FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace WHERE n.nspname = 'public'
  UNION ALL SELECT 'index ' || pg_get_indexdef(i.indexrelid) || ' valid=' || i.indisvalid || ' clustered=' || i.indisclustered
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid ${PUBLIC_CLASS}
  UNION ALL SELECT 'function ' || pg_get_functiondef(p.oid) || ' acl=' || coalesce(p.proacl::text, '')
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
  UNION ALL SELECT 'aggregate ' || p.oid::regprocedure::text || ' acl=' || coalesce(p.proacl::text, '')
      || ' sfunc=' || a.aggtransfn::text || ' final=' || a.aggfinalfn::text || ' stype=' || format_type(a.aggtranstype, NULL)
      || ' init=' || coalesce(a.agginitval, '')
    FROM pg_proc p JOIN pg_aggregate a ON a.aggfnoid = p.oid JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
  UNION ALL SELECT 'trigger ' || pg_get_triggerdef(g.oid) || ' enabled=' || g.tgenabled::text
    FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid ${PUBLIC_CLASS} AND NOT g.tgisinternal
  UNION ALL SELECT 'internal trigger ' || c.relname || ' ' || coalesce(k.conname, '') || ' '
      || g.tgfoid::regproc::text || ' enabled=' || g.tgenabled::text
    FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid LEFT JOIN pg_constraint k ON k.oid = g.tgconstraint
    ${PUBLIC_CLASS} AND g.tgisinternal
  UNION ALL SELECT 'rule ' || pg_get_ruledef(r.oid) || ' enabled=' || r.ev_enabled::text
    FROM pg_rewrite r JOIN pg_class c ON c.oid = r.ev_class ${PUBLIC_CLASS} AND r.rulename <> '_RETURN'
  UNION ALL SELECT 'policy ' || tablename || ' ' || policyname || ' ' || permissive || ' ' || cmd || ' ' || array_to_string(roles, ',')
      || ' using ' || coalesce(qual, '') || ' check ' || coalesce(with_check, '')
    FROM pg_policies WHERE schemaname = 'public'
  UNION ALL SELECT 'type ' || t.typname || ' ' || t.typtype::text || ' labels='
      || coalesce((SELECT string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = t.oid), '')
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public'`;

async function catalogAfter(migrations: readonly PgMigration[]): Promise<Set<string>> {
  const pool = new pg.Pool({ connectionString: testBareDatabaseUrl(), max: 1 });
  try {
    await applyPgMigrations(pool, migrations);
    return new Set((await pool.query<{ line: string }>(CATALOG)).rows.map((row) => row.line));
  } finally {
    await pool.end();
  }
}

function asProductionMet(fresh: readonly PgMigration[]): PgMigration[] {
  const fork = fresh.filter((m) => m.id.startsWith("fork/"));
  const [schema, ...upstream] = fresh.filter((m) => !m.id.startsWith("fork/"));
  return [schema!, ...fork, ...upstream];
}

async function partings(fresh: readonly PgMigration[]): Promise<string[]> {
  const [freshly, production] = await Promise.all([catalogAfter(fresh), catalogAfter(asProductionMet(fresh))]);
  assert.ok(
    [...freshly].some((l) => l.startsWith("relation ai_role_spend r rls=true/false")) &&
      [...production].some((l) => l.startsWith("relation audit_log r rls=true/false")),
    "the fork's and upstream's tables are missing from the catalog, so nothing was compared",
  );
  return [
    ...[...freshly].filter((line) => !production.has(line)).map((line) => `only fresh:      ${line}`),
    ...[...production].filter((line) => !freshly.has(line)).map((line) => `only production: ${line}`),
  ].sort();
}

const vector = process.env.DATABASE_URL ? await pgvectorAvailable(testBareDatabaseUrl()) : false;
const migrations = allPgMigrations({ vector });

function onEveryForkTable(action: string, column = "tenant_id"): string {
  return `DO $$ DECLARE r record; BEGIN
    FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = '${column}'
             WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'ai\\_%' LOOP
      EXECUTE format('${action}', r.relname);
    END LOOP; END $$`;
}

function withUpstream(id: string, statements: string[]): PgMigration[] {
  const at = migrations.findIndex((m) => m.id.startsWith("fork/"));
  return [...migrations.slice(0, at), definePgMigration({ id, statements }), ...migrations.slice(at)];
}

test(
  "a database that met the fork before upstream's migrations ends up the same as one built fresh",
  { skip: !process.env.DATABASE_URL, timeout: 180_000 },
  async () => {
    assert.ok(
      migrations.some((m) => m.id.startsWith("fork/")) && migrations.some((m) => m.id.startsWith("migrations/")),
      "the fork's or upstream's numbered migrations are missing, so the two orders are the same",
    );
    assert.deepEqual(
      await partings(migrations),
      [],
      "production applied the fork's migrations before upstream's newer ones and never runs them again, so production and a fresh database part ways. Reconcile it in a new fork migration before merging the sync.",
    );
  },
);

test(
  "an upstream migration that rewrites what the fork made, changes who may read it, or collides with a name Postgres picked for it, is caught",
  { skip: !process.env.DATABASE_URL, timeout: 180_000 },
  async () => {
    const rewritten = await partings(
      withUpstream("migrations/9999-rewrite-tenant-keys", [
        `DO $$ DECLARE r record; BEGIN
           FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id'
                    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'ai\\_%' LOOP
             EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', r.relname, r.relname || '_tenant');
             EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE', r.relname, r.relname || '_tenant');
           END LOOP; END $$`,
      ]),
    );
    assert.ok(
      rewritten.some((line) => line.startsWith("only production: constraint ai_role_spend ai_role_spend_tenant")),
      rewritten.join("\n"),
    );
    const revoked = await partings(
      withUpstream("migrations/9999-revoke-public", [
        `DO $$ DECLARE r record; BEGIN
           FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'ai\\_%' LOOP
             EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', r.relname);
           END LOOP; END $$`,
      ]),
    );
    assert.ok(
      revoked.some((line) => line.startsWith("only production: relation ai_role_spend r") && line.includes("acl={")),
      revoked.join("\n"),
    );
    const forms: [string, string, string][] = [
      [
        "column-grant",
        "GRANT SELECT (tenant_id) ON public.%I TO PUBLIC",
        "only production: column ai_role_spend.tenant_id",
      ],
      [
        "disable-triggers",
        "ALTER TABLE public.%I DISABLE TRIGGER ALL",
        "only production: internal trigger ai_role_spend",
      ],
      ["replica", "ALTER TABLE public.%I REPLICA IDENTITY FULL", "only production: relation ai_role_spend r"],
      ["fillfactor", "ALTER TABLE public.%I SET (fillfactor = 70)", "only production: relation ai_role_spend r"],
      [
        "storage",
        "ALTER TABLE public.%I ALTER COLUMN role_key SET STORAGE EXTERNAL",
        "only production: column ai_role_spend.role_key",
      ],
    ];
    for (const [name, action, expected] of forms) {
      const column = name === "storage" ? "role_key" : "tenant_id";
      const parted = await partings(withUpstream(`migrations/9999-${name}`, [onEveryForkTable(action, column)]));
      assert.ok(
        parted.some((line) => line.startsWith(expected)),
        `${name}: ${parted.join("\n")}`,
      );
    }
    await assert.rejects(
      partings(withUpstream("migrations/9999-implicit-name", ["CREATE TABLE public.ai_role_spend_id_seq (a int)"])),
      { code: "42P07" },
    );
  },
);
