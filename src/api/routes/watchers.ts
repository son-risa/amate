import { z } from "zod";
import type { RuntimeChoice } from "../../agent/agent.ts";
import { canManageWatchers } from "../../auth/self-read-audience.ts";
import { watchAccounts, watchOptions, watchRoute, watchSetup, watchSource } from "../../connectors/watch-sources.ts";
import { isCronRuntime } from "../../cron/runtime.ts";
import { parseScopeId } from "../../types.ts";
import { approvedReplays } from "../contract.ts";
import { audit } from "./shared.ts";
import { errMessage, reportFailure } from "../../util/errors.ts";
import { actionApproved } from "../action-approval.ts";
import { sendJson } from "../http.ts";
import { supportedLanguage, translator } from "../../util/i18n.ts";
import { tenantOf, type ApiCtx, type Route } from "./route.ts";

const setup = z.strictObject({
  source: watchSource,
  instruction: z.string().trim().min(1).nullable(),
  runtime: z.custom<RuntimeChoice | null>(isCronRuntime).optional(),
});

async function manage(ctx: ApiCtx) {
  const { capability, res } = ctx;
  const { watchers } = ctx.deps;
  if (!capability || !canManageWatchers(capability)) return sendJson(res, 403, { error: "private_connections" });
  const { actorId: owner, scopeId: scope } = capability;
  const group = parseScopeId(scope).kind === "group";
  try {
    if (ctx.method === "GET") {
      const accounts = !group && (await watchAccounts(ctx));
      if (accounts) return sendJson(res, 200, accounts);
      const watches = await watchers.list(owner, scope);
      return sendJson(res, 200, { ...watchOptions(ctx.deps, group), watches });
    }
    const parsed = setup.safeParse(ctx.body);
    if (!parsed.success) return sendJson(res, 400, { error: "bad_request" });
    const { source, instruction } = parsed.data;
    if (group || "grantId" in source) return sendJson(res, 403, { error: "wrong_watch_scope" });
    const { error, registration } = await watchSetup(ctx, source, instruction !== null);
    if (instruction && error) return sendJson(res, 409, { error });
    const watch = await watchers.save(tenantOf(ctx), owner, parsed.data, scope, async (replace, editing) => {
      if (
        !replace &&
        (editing || !registration) &&
        !approvedReplays.has(ctx.req) &&
        (await ctx.deps.featureFlags.enabled("watch_without_approval", scope))
      )
        return true;
      const t = translator(supportedLanguage(ctx.deps.defaultLanguage));
      const route = watchRoute(source);
      let summary = t("Watch {route}", { route });
      if (!instruction) summary = registration?.pause?.(t, route) ?? t("Pause {route}", { route });
      else if (editing) summary = t("Update watch instructions or model for {route}", { route });
      else if (registration) summary = registration.start(t, route);
      else if (replace) summary = t("Switch connection or feed for {route}", { route });
      return actionApproved(ctx, { summary });
    });
    if (res.writableEnded) return;
    if (watch)
      audit(ctx, {
        principalId: owner,
        action: instruction ? "watch.save" : "watch.pause",
        resource: watch.id,
        scopeLabel: scope,
      });
    return watch ? sendJson(res, 201, { watch }) : sendJson(res, 404, { error: "not_found" });
  } catch (error) {
    reportFailure("Watch setup", error);
    return sendJson(res, 400, { error: "watch_setup_failed", message: errMessage(error) });
  }
}

export const watcherRoutes: ReadonlyArray<Route<ApiCtx>> = [
  { method: "GET", path: "/v1/watchers", auth: "either", handle: manage },
  { method: "POST", path: "/v1/watchers", auth: "either", handle: manage },
];
