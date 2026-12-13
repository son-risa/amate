import { t } from "./i18n.ts";

const DEFAULT_NAMES = new Map<string, { name: string; label: () => string }>([
  ["gmail", { name: "Email", label: () => t("Email") }],
]);

export function loopName(loop: { name: string; source?: string; sources?: string[] }): string {
  const known = DEFAULT_NAMES.get(loop.source ?? loop.sources?.[0] ?? "");
  return known && loop.name === known.name ? known.label() : loop.name;
}
