import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { format, resolveConfig } from "prettier";
import { loadLedger, type Ledger } from "../../requirements.ts";
import { coreRouteTenancies } from "../../route-tenancy.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
export const PRM_FROM = join(HERE, "prm-from.json");
export const ROUTES = join(HERE, "routes.txt");

export type PromiseFrom = { PRM: Array<{ id: string; from: string[] }> };

export function promiseFrom(promises: Ledger["promises"]): PromiseFrom {
  return {
    PRM: Object.entries(promises)
      .filter(([, p]) => p.state === "current")
      .map(([id, p]) => ({ id, from: [...new Set([...p.operations, ...p.settings])] })),
  };
}

export async function routeNames(): Promise<string[]> {
  return (await coreRouteTenancies()).map((r) => r.name);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = JSON.stringify(promiseFrom(loadLedger().promises), null, 2);
  writeFileSync(PRM_FROM, await format(text, { ...(await resolveConfig(PRM_FROM)), filepath: PRM_FROM }));
  writeFileSync(ROUTES, `${(await routeNames()).join("\n")}\n`);
}
