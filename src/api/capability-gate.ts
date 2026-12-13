import type { IncomingMessage, ServerResponse } from "node:http";
import { externalSlackCapabilityAllowed } from "./external-slack-capability.ts";
import { scopeAuthorizationClaims, type CapabilityClaims } from "../auth/capability-token.ts";
import { sendJson } from "./http.ts";
import { capabilityToken, requestCapability } from "./request-tenant.ts";
import type { App } from "./app.ts";
import type { ServerDeps } from "./deps.ts";
import type { Tenant } from "../tenants/context.ts";

export interface CapabilityWiring {
  app: App;
  deps: ServerDeps;
  capabilityKeys: string[] | undefined;
}

export function capabilityFromHeaders(req: IncomingMessage): string | null {
  return capabilityToken(req, false);
}

export async function verifyCapability(
  req: IncomingMessage,
  res: ServerResponse,
  { app, deps, capabilityKeys }: CapabilityWiring,
  method: string,
  pathname: string,
  required: { aud: string; bearer?: true } | null,
  tenant: Tenant | undefined,
): Promise<CapabilityClaims | null> {
  const requiredAud = required?.aud ?? null;
  const capToken = capabilityToken(req, required?.bearer === true);
  if (!capToken) {
    sendJson(res, 401, { error: "unauthorized", message: `${requiredAud} capability token required` });
    return null;
  }
  const capability = await requestCapability(req, capToken, capabilityKeys);
  if (!capability) {
    sendJson(res, 401, { error: "unauthorized", message: "invalid or expired capability token" });
    return null;
  }
  if (!tenant || capability.tenant !== tenant.id) {
    sendJson(res, 401, { error: "unauthorized", message: "capability token does not belong to this tenant" });
    return null;
  }
  if (
    capability.externalSlack &&
    !(
      capability.aud === "credential-broker" &&
      ((method === "POST" && pathname === "/v1/credentials/broker") ||
        ((method === "GET" || method === "POST") && pathname.startsWith("/v1/credentials/git/")))
    )
  ) {
    sendJson(res, 403, { error: "forbidden", message: "This operation requires a private conversation." });
    return null;
  }
  if (deps.identity) {
    await deps.identity.refresh();
    if (deps.identity.classify(capability.actorId).type !== "internal") {
      sendJson(res, 401, { error: "unauthorized", message: "principal is no longer active" });
      return null;
    }
  }
  if (capability.deployment !== undefined) {
    const publishedApp = await app.getApp(capability.deployment);
    if (
      !publishedApp ||
      publishedApp.id !== capability.deployment ||
      publishedApp.status !== "running" ||
      publishedApp.createdBy !== capability.actorId
    ) {
      sendJson(res, 401, { error: "unauthorized", message: "the published app behind this token is not running" });
      return null;
    }
  }
  if (
    !(capability.externalSlack
      ? tenant !== undefined && (await externalSlackCapabilityAllowed(tenant, capability, deps))
      : await app.authorizesCapabilityScope(scopeAuthorizationClaims(capability)))
  ) {
    sendJson(res, 403, {
      error: "forbidden",
      message: "the acting user is not currently authorized for this conversation",
    });
    return null;
  }
  if (requiredAud && capability.aud !== requiredAud) {
    sendJson(res, 403, {
      error: "forbidden",
      message: `this route requires a capability token with audience "${requiredAud}"`,
    });
    return null;
  }
  return capability;
}
