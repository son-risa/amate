import { MAIL_BROKER_AUD } from "../../auth/capability-token.ts";
import { realBrokerFetch } from "../credential-broker.ts";
import { brokerMailCall } from "../mail-broker.ts";
import { sendJson } from "../http.ts";
import { activeRun, audit } from "./shared.ts";
import type { ApiCtx, Route } from "./route.ts";

async function brokerMail(ctx: ApiCtx): Promise<void> {
  const { res, deps, body, capability } = ctx;
  if (!deps.connectorTokens) return sendJson(res, 404, { error: "not_found" });
  if (!(await activeRun(ctx)))
    return audit(ctx, {
      principalId: capability!.actorId,
      action: "mail.broker",
      resource: capability!.mail?.host ?? "(none)",
      scopeLabel: capability!.scopeId,
      status: "denied",
      detail: "inactive_run",
    });
  const result = await brokerMailCall({
    claims: capability!,
    body: body as Record<string, unknown>,
    tokens: deps.connectorTokens,
    fetchImpl: deps.brokerFetch ?? realBrokerFetch,
    audit: (event) => audit(ctx, event),
  });
  return sendJson(res, result.status, result.json);
}

export const mailRoutes: ReadonlyArray<Route<ApiCtx>> = [
  { method: "POST", path: "/v1/mail/broker", auth: { aud: MAIL_BROKER_AUD }, handle: brokerMail },
];
