import { auditRunId, type AuditEvent } from "../audit/audit-log.ts";

export const SKILL_USAGE_READER = "skill-ops";

export const SKILL_USAGE_FILENAME = "skill-usage.jsonl";

export const SKILL_USAGE_DIR = ".agent-turn";

export const SKILL_OPS_DATA_DIR = ".skill-ops";

export const SKILL_USE_DETECTOR = "use-skill-v1";

export const SKILL_USAGE_META_VERSION = 5;

export const SKILL_USAGE_STAMPED_FIELDS = ["ts", "skill", "scope", "principal", "session", "via", "detector"] as const;

export const SKILL_USAGE_GENERATED_FIELDS = ["used"] as const;

export const SKILL_USAGE_GENERATED_VALID_FROM: Record<(typeof SKILL_USAGE_GENERATED_FIELDS)[number], number> = {
  used: 4,
};

export type SkillUseVia = "exec" | "read";

const VIA_VALUES: readonly SkillUseVia[] = ["exec", "read"];

export type UsageLogSource = "supplies" | "uses";

export const SKILL_USAGE_LIMIT = 10000;

export interface UsageLogInput<T> {
  rows: T[];
  atLimit: boolean;
}

export async function probeSource<T>(fetch: (limit: number) => Promise<readonly T[]>): Promise<UsageLogInput<T>> {
  const probed = await fetch(SKILL_USAGE_LIMIT + 1);
  return probed.length > SKILL_USAGE_LIMIT
    ? { rows: probed.slice(0, SKILL_USAGE_LIMIT), atLimit: true }
    : { rows: [...probed], atLimit: false };
}

export function sourcesAtLimit(parts: Record<UsageLogSource, { atLimit: boolean }>): UsageLogSource[] {
  return (Object.keys(parts) as UsageLogSource[]).filter((k) => parts[k].atLimit);
}

export interface UsageLogFetch {
  supplies(q: { limit: number; since?: number; until?: number }): Promise<readonly AuditEvent[]>;
  uses(q: { limit: number; runIds: readonly string[]; since: number }): Promise<readonly AuditEvent[]>;
}

function detailOf<T extends object>(e: AuditEvent): T {
  try {
    return e.detail ? (JSON.parse(e.detail) as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

export async function collectSkillUsage(
  fetch: UsageLogFetch,
  window: { since?: number; until?: number } = {},
): Promise<string[]> {
  const supplies = await probeSource((limit) => fetch.supplies({ limit, ...window }));
  if (!supplies.rows.length) return [];
  const runIds = [...new Set(supplies.rows.map(auditRunId).filter((id) => id !== undefined))];
  if (!runIds.length) return skillUsageLines(supplies.rows, [], sourcesAtLimit({ supplies, uses: NOT_AT_LIMIT }));
  const since = supplies.rows.reduce((at, e) => (e.at < at ? e.at : at), supplies.rows[0]!.at);
  const uses = await probeSource((limit) => fetch.uses({ limit, runIds, since }));
  return skillUsageLines(supplies.rows, uses.rows, sourcesAtLimit({ supplies, uses }));
}

const NOT_AT_LIMIT = { atLimit: false } as const;

function viaOf(seen: Set<string> | undefined): { via: SkillUseVia } | null {
  for (const known of VIA_VALUES) if (seen?.has(known)) return { via: known };
  return null;
}

export function skillUsageLines(
  supplies: readonly AuditEvent[],
  uses: readonly AuditEvent[] = [],
  atLimit: readonly UsageLogSource[] = [],
): string[] {
  const used = new Map<string, Set<string>>();
  for (const u of uses) {
    const runId = auditRunId(u);
    if (!runId) continue;
    const m = detailOf<{ via?: string }>(u);
    const key = `${runId}\u0000${u.resource}`;
    const seen = used.get(key) ?? new Set<string>();
    if (m.via) seen.add(m.via);
    used.set(key, seen);
  }
  const lines: string[] = [
    JSON.stringify({
      record_type: "meta",
      meta_version: SKILL_USAGE_META_VERSION,
      stamped: [...SKILL_USAGE_STAMPED_FIELDS],
      generated: [...SKILL_USAGE_GENERATED_FIELDS],
      generated_valid_from: SKILL_USAGE_GENERATED_VALID_FROM,
      truncated: atLimit.length ? 1 : 0,
      ...(atLimit.length ? { at_limit: [...atLimit] } : {}),
    }),
  ];
  for (const e of supplies) {
    const meta = detailOf<{ sessionId?: string; detector?: string }>(e);
    const runId = auditRunId(e);
    for (const skill of e.resource.split(",").filter(Boolean)) {
      const seen = runId ? used.get(`${runId}\u0000${skill}`) : undefined;
      lines.push(
        JSON.stringify({
          ts: e.at,
          skill,
          scope: e.scopeLabel,
          principal: e.principalId,
          ...(meta.sessionId ? { session: meta.sessionId } : {}),
          ...(runId ? { used: used.has(`${runId}\u0000${skill}`) } : {}),
          ...viaOf(seen),
          ...(meta.detector ? { detector: meta.detector } : {}),
        }),
      );
    }
  }
  return lines.length > 1 ? lines : [];
}
