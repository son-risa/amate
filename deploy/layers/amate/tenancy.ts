const OUTSIDE = "外の物";

export const TENANCY = {
  selfNamed: "名乗り",
  none: "組織なし",
  optional: "どちらでも",
  ownerRights: "持ち主の権限",
  keyed: "鍵で引く",
  tenanted: "分かれる",
  onePerDeployment: "配備で 1 つ",
} as const;

export type TableRow = { id: string; kind: string; tenancy?: string; tenancy_why?: string };

export function markTenancy(tables: TableRow[], untenanted: Record<string, string>): void {
  const names = new Set(tables.filter((t) => t.kind !== OUTSIDE).map((t) => t.id));
  for (const name of Object.keys(untenanted)) {
    if (!names.has(name)) throw new Error(`UNTENANTED names ${name}, which the data model does not hold`);
  }
  for (const table of tables) {
    if (table.kind === OUTSIDE) continue;
    const why = untenanted[table.id];
    table.tenancy = why === undefined ? TENANCY.tenanted : TENANCY.onePerDeployment;
    if (why !== undefined) table.tenancy_why = why;
  }
}

export type Tenancy = string | { by: string };

export const tenancyText = (tenancy: Tenancy): string =>
  typeof tenancy === "string" ? tenancy : `${TENANCY.keyed}（${tenancy.by}）`;

export type Child = { kind: string; name: string; note?: string; cells?: string[]; tenant?: Tenancy };

export const ROUTE_KIND = "API の道";
const OPERATOR_TOOL_KIND = "運用の道具（CLI）";
const ANY_KIND: readonly string[] = [TENANCY.selfNamed, TENANCY.none, TENANCY.optional];

export function tenancyAllowed(child: Child): boolean {
  if (child.tenant === undefined) return false;
  if (typeof child.tenant !== "string") return child.kind === ROUTE_KIND;
  return ANY_KIND.includes(child.tenant) || (child.tenant === TENANCY.ownerRights && child.kind === OPERATOR_TOOL_KIND);
}
