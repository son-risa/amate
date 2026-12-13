import { allPgMigrations } from "../../../src/persistence/pg-pool.ts";

export interface Declared {
  byId: ReadonlyMap<string, string>;
}

export function declaredMigrations(): Declared {
  return { byId: new Map(allPgMigrations({ vector: true }).map((m) => [m.id, m.checksum])) };
}

export interface Drift {
  id: string;
  database: string;
  source: string;
}

export function driftAgainst(declared: ReadonlyMap<string, string>, applied: ReadonlyMap<string, string>): Drift[] {
  const drift: Drift[] = [];
  for (const [id, source] of declared) {
    const database = applied.get(id);
    if (database !== undefined && database !== source) drift.push({ id, database, source });
  }
  return drift.sort((a, b) => a.id.localeCompare(b.id));
}

export function parseAppliedRows(tsv: string): Map<string, string> {
  const applied = new Map<string, string>();
  for (const line of tsv.split("\n")) {
    if (line === "") continue;
    const fields = line.split("\t");
    if (fields.length !== 2 || !fields[0] || !fields[1])
      throw new Error(`a migration row is not one id and one checksum: ${JSON.stringify(line)}`);
    applied.set(fields[0], fields[1]);
  }
  return applied;
}

export function report(declared: Declared, applied: ReadonlyMap<string, string>): string {
  const drift = driftAgainst(declared.byId, applied);
  const fresh = [...declared.byId.keys()].filter((id) => !applied.has(id)).sort();
  const lines = [
    `declared=${declared.byId.size}`,
    `applied=${applied.size} fresh=${fresh.length} drift=${drift.length}`,
  ];
  for (const id of fresh) lines.push(`  fresh   ${id}`);
  for (const d of drift) lines.push(`  DRIFT   ${d.id}\n    database=${d.database}\n    source  =${d.source}`);
  return lines.join("\n");
}
