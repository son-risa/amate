import {
  generalAccessOf,
  orgAccessNote,
  orgDisplayName,
  publicAccessNote,
  type GeneralAccess,
} from "../../plugins/chassis/src/app-access.ts";
import { parseScopeId, type ScopeKind } from "../types.ts";
import type { Translate } from "../util/i18n.ts";

export type AppAccess = {
  level: GeneralAccess;
  label: string;
  detail: string;
  canEdit: boolean;
};

const NOUNS: Record<ScopeKind, [one: string, many: string]> = {
  personal: ["person", "people"],
  channel: ["channel", "channels"],
  group: ["group chat", "group chats"],
  team: ["team", "teams"],
  org: ["organization", "organizations"],
  persona: ["persona", "personas"],
};

export function appAccess(opts: {
  ownerScopeId: string;
  public: boolean;
  grantees: ReadonlyArray<{ scope: string }>;
  canEdit: boolean;
  orgName?: string | undefined;
  t: Translate;
}): AppAccess {
  const { canEdit, t } = opts;
  const general = generalAccessOf({ ...opts, owners: [opts.ownerScopeId] });
  if (general === "public") return { level: "public", label: t("Public"), detail: publicAccessNote(t), canEdit };
  if (general === "org")
    return { level: "org", label: orgDisplayName(opts.orgName, t), detail: orgAccessNote(opts.orgName, t), canEdit };
  const owner = parseScopeId(opts.ownerScopeId).kind === "personal" ? [] : [opts.ownerScopeId];
  const kinds = [...new Set([...owner, ...opts.grantees.map((g) => g.scope)])].flatMap(
    (scope) => parseScopeId(scope).kind ?? [],
  );
  if (!kinds.length)
    return {
      level: general,
      label: t("Restricted"),
      detail: canEdit ? t("Only you can open") : t("Only the owner can open"),
      canEdit,
    };
  const counts = new Map<ScopeKind, number>();
  for (const kind of kinds) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const words = [...counts].map(([kind, n]) => `${n} ${NOUNS[kind][n === 1 ? 0 : 1]}`);
  const [only] = counts;
  let label = only && counts.size === 1 ? words[0]! : "Shared";
  if (only && counts.size === 1 && only[1] === 1 && only[0] !== "personal") {
    const noun = NOUNS[only[0]][0];
    label = noun[0]!.toUpperCase() + noun.slice(1);
  }
  return {
    level: general,
    label,
    detail: `Shared with ${new Intl.ListFormat("en", { type: "conjunction" }).format(words)}`,
    canEdit,
  };
}
