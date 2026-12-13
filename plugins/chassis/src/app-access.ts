export type GeneralAccess = "restricted" | "org" | "public";

export const isOrgScope = (scope: string): boolean => scope === "org" || scope.startsWith("org:");

export function generalAccessOf(opts: {
  public: boolean;
  grantees: ReadonlyArray<{ scope: string }>;
  owners?: ReadonlyArray<string>;
}): GeneralAccess {
  if (opts.public) return "public";
  if (opts.owners?.some(isOrgScope)) return "org";
  return opts.grantees.some((g) => isOrgScope(g.scope)) ? "org" : "restricted";
}

type Translate = (key: string, vars?: Record<string, string>) => string;

export const publicAccessNote = (t: Translate): string => t("Anyone on the internet with the link can open");

const orgNameOrNull = (name?: string | null): string | null => name?.trim() || null;

const orgNameInSentence = (name: string | null | undefined, t: Translate): string =>
  orgNameOrNull(name) ?? t("your organization");

export const orgAccessNote = (name: string | null | undefined, t: Translate): string =>
  t("Anyone signed in to {org} can open", { org: orgNameInSentence(name, t) });

export const orgDisplayName = (name: string | null | undefined, t: Translate): string =>
  orgNameOrNull(name) ?? t("Your organization");
