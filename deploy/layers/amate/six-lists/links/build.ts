import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { format, resolveConfig } from "prettier";
import { loadLedger, type Ledger } from "../../requirements.ts";
import { coreRouteTenancies, routeName } from "../../route-tenancy.ts";
import { ROUTE_KIND } from "../../tenancy.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
export const PRM_FROM = join(HERE, "prm-from.json");
export const ROUTES = join(HERE, "routes.txt");
export const ROUTE_PROMISES = join(HERE, "route-promises.json");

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

export type RouteRow = { op: string; promises: string[] };
export type RoutePromises = { _why: string; routes: Record<string, RouteRow & { alias?: string }> };

export async function routePromises(promises: Ledger["promises"]): Promise<RoutePromises> {
  const [{ API_ALIASES }, { apiRoutes }, { findRoute }] = await Promise.all([
    import("../../../../../src/api/browser-session.ts"),
    import("../../../../../src/api/routes/index.ts"),
    import("../../../../../src/api/routes/route.ts"),
  ]);
  const base = JSON.parse(readFileSync(join(HERE, "../base.json"), "utf8")) as {
    ROWS: Array<{ id: string; children: Array<{ kind: string; name: string }> }>;
  };
  const { PRM } = promiseFrom(promises);
  const rows = new Map(
    base.ROWS.flatMap(({ id: op, children }) => {
      const held = PRM.filter((p) => p.from.includes(op)).map((p) => p.id);
      return children
        .filter((child) => child.kind === ROUTE_KIND)
        .flatMap(({ name }) => {
          const [methods, ...path] = name.split(" ") as [string, ...string[]];
          return methods
            .split("・")
            .map((method): [string, RouteRow] => [[method, ...path].join(" "), { op, promises: held }]);
        });
    }),
  );
  const aliases = [...API_ALIASES].map(([name, target]): [string, RouteRow & { alias: string }] => {
    const method = name.split(" ")[0]!;
    const found = findRoute(apiRoutes, method, target);
    const alias = found && routeName(found.route);
    const row = alias && rows.get(alias);
    if (!row) throw new Error(`${name} leads to ${target}, which no row of base.json holds`);
    return [name, { alias, ...row }];
  });
  return {
    _why: "Each web entrance, the operation of base.json that holds it, and the current promises of that operation. A promise belongs to the operation, so it need not have a test through each entrance. One function of the core answers GET, PATCH and DELETE of /v1/crons/:id, and base.json holds it as reading one scheduled run, so the rows of PATCH and DELETE /api/crons/:id show the promises of reading alone, not those of changing (A-065) or deleting (A-066).",
    routes: Object.fromEntries([...rows, ...aliases]),
  };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { promises } = loadLedger();
  const write = async (file: string, value: unknown) =>
    writeFileSync(
      file,
      await format(JSON.stringify(value, null, 2), { ...(await resolveConfig(file)), filepath: file }),
    );
  await write(PRM_FROM, promiseFrom(promises));
  await write(ROUTE_PROMISES, await routePromises(promises));
  writeFileSync(ROUTES, `${(await routeNames()).join("\n")}\n`);
}
