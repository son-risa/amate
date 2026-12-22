import { hash } from "node:crypto";
import { createPgPool } from "../persistence/pg-pool.ts";
import type { ScopeId } from "../types.ts";
import { UUID } from "../sessions/items.ts";
import { principalLinks } from "../directory/person-refs.ts";
import type { AuditEvent, AuditLog, AuditQuery } from "../audit/audit-log.ts";
import type { Tenant } from "../tenants/context.ts";
import type { ErrorLog } from "./error-log.ts";
import { errMessage } from "../util/errors.ts";
import { retrying } from "../util/async.ts";
import { pgTextSafe } from "../util/text.ts";
import { likeContains } from "../persistence/like.ts";
import { decryptSecret, deriveConnectorKey, encryptSecret } from "../connectors/connector-client-store.ts";

function rowToEvent(r: Record<string, unknown>): AuditEvent {
  return {
    at: Number(r.at),
    principalId: String(r.principal_id),
    action: String(r.action),
    resource: String(r.resource),
    scopeLabel: r.scope_label as ScopeId,
    ...(r.status == null ? {} : { status: String(r.status) }),
    ...(r.detail == null ? {} : { detail: String(r.detail) }),
    ...(r.impersonated_by == null ? {} : { impersonatedBy: String(r.impersonated_by) }),
  };
}

const COLS = "at, principal_id, action, resource, scope_label, status, detail, impersonated_by";
const MAX = 50000;
const RETRY_DELAYS_MS = [250, 1000, 4000] as const;

function optionalText(v: string | undefined): string | null {
  return v == null ? null : pgTextSafe(v);
}

export const AUDIT_FILTERED_LIMIT = 2000;

function auditConditions(
  params: unknown[],
  { scopeLabel, principalId, action, since, until, resourceContains }: Omit<AuditQuery, "limit" | "runIds">,
): string[] {
  const conds: string[] = [];
  if (scopeLabel !== undefined) {
    const userId = scopeLabel.startsWith("personal:") ? scopeLabel.slice("personal:".length) : "";
    params.push(scopeLabel);
    const n = params.length;
    if (principalLinks() && UUID.test(userId)) {
      params.push(userId);
      conds.push(
        `(scope_label = $${n} OR lower(scope_label) IN (SELECT 'personal:' || lower(l.alias_id) FROM user_links l WHERE l.tenant_id = $1 AND l.user_id = $${n + 1}::uuid))`,
      );
    } else {
      conds.push(`scope_label = $${n}`);
    }
  }
  if (principalId !== undefined) {
    params.push(principalId);
    conds.push(`principal_id = $${params.length}`);
  }
  if (action !== undefined) {
    const one = typeof action === "string" ? action : action[0]!;
    params.push(one.endsWith(".") ? `${one}%` : one);
    conds.push(one.endsWith(".") ? `action LIKE $${params.length}` : `action = $${params.length}`);
  }
  if (since !== undefined) {
    params.push(since);
    conds.push(`at >= $${params.length}`);
  }
  if (until !== undefined) {
    params.push(until);
    conds.push(`at <= $${params.length}`);
  }
  if (resourceContains !== undefined) {
    params.push(likeContains(resourceContains));
    conds.push(`resource LIKE $${params.length} ESCAPE '\\'`);
  }
  return conds;
}

export function createPostgresAuditLog(connectionString: string, cursorSecret?: string, errors?: ErrorLog) {
  const pg = createPgPool(connectionString);

  const pendingWrites = new Set<Promise<void>>();
  const writeBatch = (tenant: Tenant, events: readonly AuditEvent[]) => {
    if (!events.length) return;
    const write = retrying(
      () =>
        pg.forTenant(tenant).q(
          `INSERT INTO audit_log(${COLS}, tenant_id)
             SELECT at, principal_id, action, resource, scope_label, status, detail, impersonated_by, $9
             FROM unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
               AS t(at, principal_id, action, resource, scope_label, status, detail, impersonated_by)`,
          [
            events.map((e) => e.at),
            events.map((e) => pgTextSafe(e.principalId)),
            events.map((e) => pgTextSafe(e.action)),
            events.map((e) => pgTextSafe(e.resource)),
            events.map((e) => pgTextSafe(e.scopeLabel)),
            events.map((e) => optionalText(e.status)),
            events.map((e) => optionalText(e.detail)),
            events.map((e) => optionalText(e.impersonatedBy)),
            tenant.id,
          ],
        ),
      { delaysMs: RETRY_DELAYS_MS, label: "[audit]" },
    )
      .then(() => undefined)
      .catch((err) => {
        console.error("[audit] failed to persist event to durable store:", errMessage(err));
        for (const e of events)
          errors?.record(tenant, {
            category: "audit",
            code: "audit_persist_failed",
            message: `${e.action} on ${e.resource} by ${e.principalId} was not recorded: ${errMessage(err)}`,
            scopeLabel: e.scopeLabel,
          });
      });
    pendingWrites.add(write);
    void write.finally(() => pendingWrites.delete(write));
  };
  const log: AuditLog = {
    record(tenant, e) {
      writeBatch(tenant, [e]);
    },
    recordMany(tenant, events) {
      writeBatch(tenant, events);
    },
    async recordOnce(tenant, key, e) {
      await pg.forTenant(tenant).q(
        `INSERT INTO audit_log(${COLS}, idempotency_key, tenant_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING`,
        [
          e.at,
          pgTextSafe(e.principalId),
          pgTextSafe(e.action),
          pgTextSafe(e.resource),
          pgTextSafe(e.scopeLabel),
          optionalText(e.status),
          optionalText(e.detail),
          optionalText(e.impersonatedBy),
          pgTextSafe(key),
          tenant.id,
        ],
      );
    },
    async events(tenant) {
      await Promise.allSettled(pendingWrites);
      const rows = await pg
        .forTenant(tenant)
        .q(`SELECT ${COLS} FROM audit_log WHERE tenant_id = $1 ORDER BY at DESC, id DESC LIMIT $2`, [tenant.id, MAX]);
      return rows.map(rowToEvent).reverse();
    },
    async tail(tenant, { limit, scopeLabel, principalId, action, since, until, runIds, resourceContains }) {
      await Promise.allSettled(pendingWrites);
      if (Array.isArray(action) && action.length !== 1) {
        const batches = await Promise.all(
          action.map((a) =>
            log.tail(tenant, { limit, scopeLabel, principalId, action: [a], since, until, runIds, resourceContains }),
          ),
        );
        return batches
          .flat()
          .sort((a, b) => b.at - a.at)
          .slice(0, limit);
      }
      const params: unknown[] = [tenant.id];
      const conds = [
        "tenant_id = $1",
        ...auditConditions(params, { scopeLabel, principalId, action, since, until, resourceContains }),
      ];
      if (runIds !== undefined) {
        params.push([...runIds]);
        conds.push(`safe_json(replace(detail, '\\u0000', ''))->>'runId' = ANY($${params.length})`);
      }
      params.push(limit);
      const rows = await pg
        .forTenant(tenant)
        .q(
          `SELECT ${COLS} FROM audit_log WHERE ${conds.join(" AND ")} ORDER BY at DESC, id DESC LIMIT $${params.length}`,
          params,
        );
      return rows.map(rowToEvent);
    },
  };
  async function resourcePage(
    tenant: Tenant,
    { limit, resourceContains, action, ...span }: Omit<AuditQuery, "runIds">,
    cursor: string | null,
  ) {
    if (!cursorSecret) throw new Error("Missing audit cursor key");
    const query = hash("sha256", JSON.stringify([tenant.id, resourceContains, action, span]));
    const key = deriveConnectorKey(cursorSecret, `audit-cursor:${query}`);
    let before: string[] = [];
    if (cursor !== null) {
      if (!cursor.startsWith("v2:")) return null;
      try {
        before = decryptSecret(cursor, key).split("~");
      } catch {
        return null;
      }
    }
    await Promise.allSettled(pendingWrites);
    const params: unknown[] = [tenant.id, before[0], before[1], AUDIT_FILTERED_LIMIT + 1, limit + 1];
    const scanned = [
      "tenant_id = $1",
      "($2::bigint IS NULL OR (at, id) <= ($2, $3))",
      ...auditConditions(params, span),
    ];
    const matched = auditConditions(params, { action, resourceContains }).join(" AND ") || "TRUE";
    const rows = await pg.forTenant(tenant).q(
      `SELECT * FROM (
         SELECT id, ${COLS}, row_number() OVER (ORDER BY at DESC, id DESC) AS pos
         FROM audit_log WHERE ${scanned.join(" AND ")}
         ORDER BY at DESC, id DESC LIMIT $4
       ) page WHERE pos = $4 OR (${matched})
       ORDER BY at DESC, id DESC LIMIT $5`,
      params,
    );
    const next = rows.at(-1);
    const more = next && (rows.length > limit || Number(next.pos) > AUDIT_FILTERED_LIMIT);
    return {
      events: (more ? rows.slice(0, -1) : rows).map(rowToEvent),
      nextCursor: more ? encryptSecret(`${next.at}~${next.id}`, key) : undefined,
    };
  }
  return { ...log, resourcePage };
}
