import type { ServerResponse } from "node:http";
import { parseScopeId, type ScopeId } from "../../../types.ts";
import { AUDIT_FILTERED_LIMIT } from "../../../admin/postgres-audit-log.ts";
import { sendJson } from "../../http.ts";
import { audit, requireScopedAdmin, SESSIONS_UNLOCK } from "../shared.ts";
import type { AuditQuery } from "../../../audit/audit-log.ts";
import { tenantOf, type ApiCtx } from "../route.ts";
import { collectSkillUsage, SKILL_USAGE_FILENAME } from "../../../skills/usage-log.ts";
import { mergedDirectoryMembers } from "../../../directory/sign-in-members.ts";
import { memberNamer, threadRefLabel, threadRefOwner } from "./common.ts";

const EGRESS_LIST_LIMIT = 1000;
const ERRORS_LIST_LIMIT = 200;
const AUDIT_TAIL_LIMIT = 200;
const AUDIT_EXPORT_LIMIT = 10000;
const AUDIT_READ_RESOURCE: Record<string, string> = { csv: "audit.csv", "usage-log": "audit.usage-log" };
const DETAIL_IS_OPERATIONAL = new Set(["sign_in", "sign_out", "sign_in_denied", "skills.materialize", SESSIONS_UNLOCK]);

export async function egress(ctx: ApiCtx): Promise<void> {
  const { res, deps } = ctx;
  const authz = await requireScopedAdmin(ctx);
  if (!authz) return;
  const { actor, scope } = authz;
  audit(ctx, { principalId: actor.id, action: "egress.read", resource: "egress", scopeLabel: scope });
  const orgWide = parseScopeId(scope).kind === "org";
  const q = orgWide ? { limit: EGRESS_LIST_LIMIT } : { scopeId: scope, limit: EGRESS_LIST_LIMIT };
  const brokerRows = ((await deps.credentialUsage.list(tenantOf(ctx), q)) ?? []).map((s) => ({
    ts: s.ts,
    source: "broker" as string,
    host: s.host,
    scopeLabel: s.scopeLabel,
    principalId: s.principalId,
    allowed: s.status !== "denied",
    status: s.status,
    slug: s.slug,
    ...(s.upstreamStatus !== undefined ? { upstreamStatus: s.upstreamStatus } : {}),
  }));
  const firewallRows = ((await deps.egressAudit.list(tenantOf(ctx), q)) ?? []).map((e) => ({
    ts: e.ts,
    source: e.source,
    host: e.host,
    scopeLabel: e.scopeLabel,
    allowed: e.allowed,
    status: e.verdict ?? (e.allowed ? "ok" : "denied"),
    ...(e.principalId !== undefined ? { principalId: e.principalId } : {}),
    ...(e.port !== undefined ? { port: e.port } : {}),
    ...(e.via !== undefined ? { via: e.via } : {}),
    ...(e.peerIp !== undefined ? { peerIp: e.peerIp } : {}),
  }));
  const records = [...brokerRows, ...firewallRows].sort((a, b) => b.ts - a.ts).slice(0, EGRESS_LIST_LIMIT);
  const denied = records.filter((r) => !r.allowed).length;
  const hosts = new Set(records.map((r) => r.host).filter(Boolean)).size;
  const bySource = { broker: brokerRows.length, firewall: firewallRows.length };
  return sendJson(res, 200, { scopeId: scope, records, total: records.length, denied, hosts, bySource });
}

export async function listAdminErrors(ctx: ApiCtx): Promise<void> {
  const { res, deps, url } = ctx;
  const authz = await requireScopedAdmin(ctx);
  if (!authz) return;
  const { actor, scope } = authz;
  audit(ctx, { principalId: actor.id, action: "errors.read", resource: "errors", scopeLabel: scope });
  const orgWide = parseScopeId(scope).kind === "org";
  const sessionId = url.searchParams.get("sessionId") || undefined;
  const filters = {
    ...(orgWide ? {} : { scopeId: scope }),
    ...(sessionId ? { sessionId } : {}),
  };
  const rawLimit = Number(url.searchParams.get("limit") ?? ERRORS_LIST_LIMIT);
  const rawOffset = Number(url.searchParams.get("offset") ?? 0);
  if (!Number.isSafeInteger(rawLimit) || rawLimit < 1 || !Number.isSafeInteger(rawOffset) || rawOffset < 0) {
    return sendJson(res, 400, {
      error: "bad_request",
      message: "limit must be a positive integer and offset a non-negative integer.",
    });
  }
  const limit = Math.min(rawLimit, ERRORS_LIST_LIMIT);
  const total = await deps.errors.count(tenantOf(ctx), filters);
  if (url.searchParams.get("count")) return sendJson(res, 200, { scopeId: scope, total });
  const lastOffset = total ? Math.floor((total - 1) / limit) * limit : 0;
  const offset = Math.min(rawOffset, lastOffset);
  const errors = (await deps.errors.list(tenantOf(ctx), { ...filters, limit, offset })) ?? [];
  return sendJson(res, 200, { scopeId: scope, errors, total, limit, offset });
}

const millis = (raw: string | null): number | undefined => {
  if (!raw) return undefined;
  const asNumber = Number(raw);
  const at = Number.isFinite(asNumber) && raw.trim() !== "" ? asNumber : Date.parse(raw);
  return Number.isFinite(at) ? at : undefined;
};

const csvField = (value: string | number | undefined): string => {
  const text = value === undefined ? "" : String(value);
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${guarded.replace(/"/g, '""')}"`;
};

async function sendUsageLog(ctx: ApiCtx, res: ServerResponse, scope: string): Promise<void> {
  const { deps } = ctx;
  const tenant = tenantOf(ctx);
  const { since, until, ...scoped } = auditFilters(ctx, scope);
  const lines = await collectSkillUsage(
    {
      supplies: async (q) =>
        (await deps.auditLog.tail(tenant, { ...q, ...scoped, action: "skills.materialize" })) ?? [],
      uses: async (q) => (await deps.auditLog.tail(tenant, { ...q, ...scoped, action: "skills.use" })) ?? [],
    },
    { ...(since !== undefined ? { since } : {}), ...(until !== undefined ? { until } : {}) },
  );
  res.writeHead(200, {
    "content-type": "application/x-ndjson; charset=utf-8",
    "content-disposition": `attachment; filename="skill-usage-${new Date().toISOString().slice(0, 10)}-${SKILL_USAGE_FILENAME}"`,
    "cache-control": "no-store",
  });
  res.end(lines.length ? `${lines.join("\n")}\n` : "");
}

function auditFilters(ctx: ApiCtx, scope: string): Omit<AuditQuery, "limit"> {
  const { url } = ctx;
  const principalId = url.searchParams.get("principal")?.trim() || undefined;
  const action = url.searchParams.get("action")?.trim() || undefined;
  const since = millis(url.searchParams.get("since"));
  const until = millis(url.searchParams.get("until"));
  return {
    ...(parseScopeId(scope).kind === "org" ? {} : { scopeLabel: scope as ScopeId }),
    ...(principalId ? { principalId } : {}),
    ...(action ? { action } : {}),
    ...(since !== undefined ? { since } : {}),
    ...(until !== undefined ? { until } : {}),
  };
}

export async function listAdminAudit(ctx: ApiCtx): Promise<void> {
  const { res, deps, url } = ctx;
  const authz = await requireScopedAdmin(ctx);
  if (!authz) return;
  const { actor, scope } = authz;
  const format = url.searchParams.get("format");
  const csv = format === "csv";
  const usageLog = format === "usage-log";
  audit(ctx, {
    principalId: actor.id,
    action: "audit.read",
    resource:
      (format && Object.hasOwn(AUDIT_READ_RESOURCE, format) ? AUDIT_READ_RESOURCE[format] : undefined) ?? "audit",
    scopeLabel: scope,
  });
  if (usageLog) return sendUsageLog(ctx, res, scope);
  const filters = auditFilters(ctx, scope);
  const resourceContains = url.searchParams.get("resource")?.trim() || undefined;
  const filtered = filters.action !== undefined || resourceContains !== undefined;
  const filteredCap = filtered ? AUDIT_FILTERED_LIMIT : AUDIT_TAIL_LIMIT;
  const cap = csv ? AUDIT_EXPORT_LIMIT : filteredCap;
  const requested = Math.floor(Number(url.searchParams.get("limit")));
  const limit = Number.isFinite(requested) && requested > 0 ? Math.min(requested, cap) : cap;
  const query: AuditQuery = { limit, ...filters, ...(resourceContains === undefined ? {} : { resourceContains }) };
  if (csv) {
    const rows = (await deps.auditLog.tail(tenantOf(ctx), query)) ?? [];
    const header = ["at", "principalId", "action", "resource", "scopeLabel", "status", "detail"];
    const body = [
      header.join(","),
      ...rows.map((e) =>
        [
          new Date(e.at).toISOString(),
          e.principalId,
          e.action,
          e.resource,
          e.scopeLabel,
          e.status,
          DETAIL_IS_OPERATIONAL.has(e.action) ? e.detail : undefined,
        ]
          .map(csvField)
          .join(","),
      ),
    ].join("\n");
    res.writeHead(200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    });
    return void res.end(`${body}\n`);
  }
  const cursor = url.searchParams.get("cursor");
  const newest = resourceContains === undefined && cursor === null;
  const page = newest
    ? { events: (await deps.auditLog.tail(tenantOf(ctx), query)) ?? [], nextCursor: undefined }
    : await deps.auditResourcePage(tenantOf(ctx), query, cursor);
  if (!page) return sendJson(res, 400, { error: "bad_request", message: "Invalid audit cursor" });
  const ids = new Set<string>();
  for (const { principalId, resource } of page.events) {
    ids.add(principalId);
    const owner = threadRefOwner(resource);
    if (owner) ids.add(owner);
  }
  const nameOf = memberNamer(await mergedDirectoryMembers(deps, { tenant: tenantOf(ctx), ids: [...ids] }));
  const events = page.events.map((e) => {
    const displayName = nameOf(e.principalId);
    const resourceLabel = threadRefLabel(e.resource, nameOf);
    return {
      ts: e.at,
      principalId: e.principalId,
      ...(displayName && displayName !== e.principalId ? { displayName } : {}),
      action: e.action,
      scopeLabel: e.scopeLabel,
      resource: e.resource,
      ...(resourceLabel ? { resourceLabel } : {}),
      ...(e.status ? { status: e.status } : {}),
      ...(e.detail && DETAIL_IS_OPERATIONAL.has(e.action) ? { detail: e.detail } : {}),
      ...(e.impersonatedBy ? { impersonatedBy: e.impersonatedBy } : {}),
    };
  });
  return sendJson(res, 200, {
    scopeId: scope,
    events,
    truncated: newest ? events.length >= limit : page.nextCursor !== undefined,
    nextCursor: page.nextCursor,
  });
}
