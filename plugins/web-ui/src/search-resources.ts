import { Box, Boxes, Clock, Rocket, Webhook, type IconNode } from "lucide";
import { t } from "./i18n.ts";
import { deepLinkPath } from "./deep-link.ts";
import { matchesTerms, searchTerms } from "./text-search.ts";

export interface ResourceHit {
  title: string;
  description: string;
  group: string;
  glyph: IconNode;
  href: string;
}
export interface ResourceSearchResponse {
  hits: Array<{
    id: string;
    kind: "skills" | "crons" | "apps" | "webhooks" | "contexts";
    title: string;
    snippet: string;
  }>;
  failed: string[];
  limited?: string[];
}
const kinds = (): Record<string, { group: string; glyph: IconNode }> => ({
  skills: { group: t("Skills"), glyph: Box },
  crons: { group: t("Crons"), glyph: Clock },
  apps: { group: t("Apps"), glyph: Rocket },
  webhooks: { group: t("Webhooks"), glyph: Webhook },
  contexts: { group: t("Contexts"), glyph: Boxes },
});

export function resourceResults(
  result: ResourceSearchResponse,
  base: string,
): { hits: ResourceHit[]; failed: string[] } {
  return {
    hits: result.hits.map((hit) => ({
      title: hit.title,
      description: hit.snippet,
      ...kinds()[hit.kind]!,
      href: deepLinkPath(
        base,
        hit.kind,
        null,
        hit.kind === "contexts" ? hit.id : null,
        hit.kind === "contexts" ? null : hit.id,
      ),
    })),
    failed: result.failed.map((kind) => kinds()[kind]?.group ?? kind),
  };
}

export function matchResources(hits: ResourceHit[], query: string): ResourceHit[] {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  return hits.filter((h) => matchesTerms(`${h.title} ${h.description} ${h.group}`, terms));
}
