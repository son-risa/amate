import type { Route } from "../../../src/api/routes/route.ts";
import { ROUTE_KIND, TENANCY, type Child, type Tenancy } from "./tenancy.ts";

export type RouteTenancy = { name: string; tenant?: Tenancy };

const ROUTE_TENANCY: Record<string, string> = { none: TENANCY.none, optional: TENANCY.optional };

export function routeName(route: Route<never>): string {
  return "path" in route ? `${route.method} ${route.path}` : `match ${route.handle.name}`;
}

export function routeTenancies(routes: ReadonlyArray<Route<never>>): RouteTenancy[] {
  const seen = new Set<string>();
  return routes.map((route) => {
    const name = routeName(route);
    if (seen.has(name)) throw new Error(`core declares ${name} twice, so a row cannot name one of them`);
    seen.add(name);
    if (route.tenant === undefined) return { name };
    if (typeof route.tenant !== "string") return { name, tenant: { by: route.tenant.by } };
    const tenant = ROUTE_TENANCY[route.tenant];
    if (tenant === undefined) throw new Error(`${name} declares tenant ${route.tenant}, which the rules do not name`);
    return { name, tenant };
  });
}

export async function coreRouteTenancies(): Promise<RouteTenancy[]> {
  const { apiRoutes, rawRoutes } = await import("../../../src/api/routes/index.ts");
  return routeTenancies([...rawRoutes, ...apiRoutes]);
}

export function markRouteTenancy(
  rows: Array<{ children: Child[] }>,
  routes: RouteTenancy[],
  outside: readonly string[],
): void {
  const byName = new Map(routes.map((route) => [route.name, route]));
  const children = rows.flatMap((r) => r.children.filter((c) => c.kind === ROUTE_KIND));
  const held = new Set(children.map((c) => c.name));
  for (const child of children) {
    if (child.tenant !== undefined)
      throw new Error(`base.json names the tenant of ${child.name}; the route declarations hold it`);
    const route = byName.get(child.name);
    if (route !== undefined && outside.includes(child.name))
      throw new Error(`NR names ${child.name}, which is a core route`);
    if (route === undefined && !outside.includes(child.name))
      throw new Error(`${child.name} is neither a core route nor a path NR names`);
    child.tenant = route?.tenant ?? TENANCY.selfNamed;
  }
  for (const name of outside) {
    if (!held.has(name)) throw new Error(`NR names ${name}, which no row holds`);
  }
  for (const route of routes) {
    if (!held.has(route.name)) throw new Error(`${route.name} is a core route but no row holds it`);
  }
}
