import { sendJson } from "../http.ts";
import type { ApiCtx, Route } from "./route.ts";
import type { ScopeId } from "../../types.ts";
import { audit, isObj, orgScope } from "./shared.ts";

const EVENTS = new Set(["sign_in", "sign_out", "sign_in_denied"]);
const MAX_FIELD = 512;

const IP_SHAPE = /^[0-9A-Fa-f:.]{2,45}$/;

const field = (v: unknown): string => (typeof v === "string" ? v.trim().slice(0, MAX_FIELD) : "");

async function ingestAuthAudit(ctx: ApiCtx): Promise<void> {
  const { res, body } = ctx;
  const b = isObj(body) ? body : {};
  const action = field(b.event);
  if (!EVENTS.has(action)) {
    return sendJson(res, 400, { error: "bad_request", message: "event must be sign_in, sign_out or sign_in_denied" });
  }
  const ip = field(b.ip);
  const detail = [field(b.detail), IP_SHAPE.test(ip) ? `ip=${ip}` : ""].filter(Boolean).join(" ");
  audit(ctx, {
    principalId: field(b.principalId) || "unknown",
    action,
    resource: field(b.issuer) || "portal",
    scopeLabel: orgScope() as ScopeId,
    status: action === "sign_in_denied" ? "denied" : "ok",
    ...(detail ? { detail } : {}),
  });
  return sendJson(res, 200, { ok: true });
}

export const authAuditRoutes: ReadonlyArray<Route<ApiCtx>> = [
  { method: "POST", path: "/v1/auth-audit", actor: "system", auth: "source", handle: ingestAuthAudit },
];
