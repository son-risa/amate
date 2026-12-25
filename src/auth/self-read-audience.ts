import { ownPrivateConversation } from "../directory/person.ts";
import { isSystemActor, parseScopeId, scopeId, type ScopeId } from "../types.ts";
import type { ScopedConfigStore } from "../resolution/config-store.ts";
import type { ActingClaims, CapabilityClaims } from "./capability-token.ts";

export const ADMIN_PRIVATE_READ = "this admin read returns private content — ask the agent in a DM";

export const PRIVATE_THINGS_ELSEWHERE =
  "this admin call reads or changes a person's private things — ask the agent in a DM or an Open conversation";

export async function mayOpenPrivateThings(
  claims: ActingClaims,
  config: Pick<ScopedConfigStore, "resolveSharingPostureDurable">,
): Promise<boolean> {
  if (claims.scopeId === undefined || parseScopeId(claims.scopeId).kind === "personal") return true;
  if (claims.botActor === true || claims.personAuthority !== true) return false;
  return (await config.resolveSharingPostureDurable(scopeId("personal", claims.actorId), claims.scopeId)) === "open";
}

export interface SelfReadAudience {
  inOwnPrivate: boolean;
  roomScope?: ScopeId;
  internalRoom: boolean;
}

function internalDeliveryAudience(capability: CapabilityClaims): boolean {
  return (
    capability.internalAudience === true &&
    capability.audienceScopeId === capability.scopeId &&
    !capability.members?.some((member) => member.type !== "internal")
  );
}

export function canManageWatchers(capability: CapabilityClaims): boolean {
  if (!capability.personAuthority || capability.botActor || capability.deployment) return false;
  const { inOwnPrivate, internalRoom } = selfReadAudience(capability, capability.actorId);
  return (
    (inOwnPrivate && capability.ownerConnections === true) ||
    (internalRoom && parseScopeId(capability.scopeId).kind === "group")
  );
}

export function selfReadAudience(
  capability: CapabilityClaims | null | undefined,
  principalId: string,
): SelfReadAudience {
  if (!capability) return { inOwnPrivate: true, internalRoom: false };
  const internal = internalDeliveryAudience(capability);
  const audience = capability.audienceScopeId ?? capability.destination?.audienceScopeId;
  if (internal && ownPrivateConversation(principalId, capability.scopeId, audience)) {
    return { inOwnPrivate: true, internalRoom: false };
  }
  const ownSystemScope = internal && isSystemActor(principalId) && audience === scopeId("personal", principalId);
  const isRoom = audience !== undefined && parseScopeId(audience).kind !== "personal";
  const roomScope = isRoom || ownSystemScope ? audience : undefined;
  return {
    inOwnPrivate: false,
    ...(roomScope ? { roomScope } : {}),
    internalRoom: internal && isRoom,
  };
}
