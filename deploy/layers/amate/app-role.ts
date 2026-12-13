import pg from "pg";

const USAGE = "usage: DATABASE_URL=<owner login> node app-role.ts create|check <role>";
const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

const [command, role, ...rest] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if ((command !== "create" && command !== "check") || !role || !IDENTIFIER.test(role) || rest.length || !url) {
  console.error(USAGE);
  process.exit(2);
}

const urls = command === "check" ? [url, process.env.DATABASE_POOL_URL].filter((u): u is string => !!u) : [url];
for (const connectionString of urls) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    if (command === "create") {
      await client.query(`DO $role$ BEGIN
        CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOBYPASSRLS;
      EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
      END $role$`);
    } else {
      const { rows } = await client.query<{ name: string; rolsuper: boolean; rolbypassrls: boolean }>(
        "SELECT current_user AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
      );
      const seen = rows[0];
      if (seen?.name !== role || seen.rolsuper || seen.rolbypassrls) {
        console.error(
          `core would reach Postgres as ${seen?.name ?? "an unknown role"} (superuser=${String(seen?.rolsuper)}, bypassrls=${String(seen?.rolbypassrls)}), not as ${role} under row security`,
        );
        process.exitCode = 1;
      }
    }
  } finally {
    await client.end();
  }
}
