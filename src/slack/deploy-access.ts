import type { App } from "../api/app-types.ts";
import type { SlackCoreClient } from "../api/slack-core-client.ts";
import type { IdentityService } from "../identity/identity-service.ts";
import { principalDestination } from "../reach/reach.ts";
import { parseScopeId, scopeId, type ActorAssertion, type Destination } from "../types.ts";
import type { Directory } from "./directory.ts";
import { parseBlockAction, parseInteractionBody } from "./payloads.ts";
import { updateSlackMessage } from "./messaging.ts";
import { errMessage, swallowAs } from "../util/errors.ts";
import { joinSentences, type Translate } from "../util/i18n.ts";
import { uuidSchema } from "../util/ids.ts";
import type { Tenant } from "../tenants/context.ts";
import { appTitle } from "../deploy/deploy-store.ts";

const ACTIONS = ["deploy_access_approve", "deploy_access_decline"] as const;
type Request = NonNullable<Destination["deploymentAccess"]>;

export function parseDeployAccess(value: string): Request {
  if (value.length > 2000) throw new Error("Invalid access request.");
  const r = JSON.parse(value) as Request;
  if (
    !r ||
    Object.keys(r).length !== 2 ||
    typeof r.deploymentId !== "string" ||
    !uuidSchema.safeParse(r.deploymentId).success ||
    typeof r.requesterId !== "string" ||
    !/^[^\s\p{Cc}<>|:]{1,320}$/u.test(r.requesterId)
  )
    throw new Error("Invalid access request.");
  return r;
}

export function deployAccessMessage(
  t: Translate,
  request: Request,
  text: string,
): { text: string; blocks: Array<Record<string, unknown>> } {
  const value = JSON.stringify(request);
  parseDeployAccess(value);
  return {
    text,
    blocks: [
      { type: "section", text: { type: "plain_text", text: text.slice(0, 3000) } },
      {
        type: "actions",
        elements: ACTIONS.map((action_id, i) => ({
          type: "button",
          action_id,
          value,
          text: { type: "plain_text", text: i === 0 ? t("Approve") : t("Decline") },
          style: i === 0 ? "primary" : "danger",
        })),
      },
    ],
  };
}

export async function decideAppAccess(
  tenant: Tenant,
  app: App,
  identity: IdentityService,
  value: string,
  assertion: ActorAssertion,
  approve: boolean,
  t: Translate,
): Promise<string> {
  const { deploymentId: publishedAppId, requesterId } = parseDeployAccess(value);
  await identity.refresh(true);
  const actor = identity.resolve(assertion);
  if (!identity.isInternal(actor)) throw new Error(t("Only the app's owner can decide this request."));
  const home = await app.getArtifactHome("deploy", publishedAppId);
  if (
    !home ||
    !(await (parseScopeId(home.ownerScopeId).kind === "personal"
      ? app.belongsToScope(actor.id, home.ownerScopeId)
      : app.canManageArtifactHome(home.ownerScopeId, home.createdBy, actor.id)))
  )
    throw new Error(t("Only the app's owner can decide this request."));
  const d = await app.getApp(publishedAppId);
  if (!d) throw new Error(t("That app no longer exists."));
  const label = appTitle(d, t);
  if (approve) {
    const grantee = scopeId("personal", requesterId);
    const existing = (await app.appGrantees(publishedAppId)).find(
      (g) => g.scope === grantee && g.permission === "write",
    );
    await app.grant(tenant, {
      ownerScopeId: home.ownerScopeId,
      ref: home.grantRef,
      granteeScopeId: grantee,
      permission: existing?.permission ?? "read",
      grantedBy: actor.id,
    });
    return t('Approved. {requester} can now open "{label}".', { requester: requesterId, label });
  }
  await app.enqueueDelivery({
    destination: principalDestination(requesterId, actor.id),
    text: t('{actor} declined your request for access to "{label}".', { actor: actor.id, label }),
    idempotencyKey: `deploy-declined:${publishedAppId}:${requesterId.toLowerCase()}:${Math.floor(Date.now() / 86_400_000)}`,
  });
  return t("Declined. {requester} was told.", { requester: requesterId });
}

export function registerDeployAccessActions(
  app: { action(pattern: RegExp, handler: (args: any) => Promise<void>): void },
  deps: { core: SlackCoreClient; directory: Directory; t: Translate },
): void {
  app.action(/^deploy_access_/, async ({ ack, body, action, client }) => {
    await ack();
    const parsed = parseBlockAction(action, ACTIONS);
    const { clickerId, channel, messageTs } = parseInteractionBody(body);
    if (!parsed || !clickerId || !channel || !messageTs) return;
    try {
      const actor = await deps.directory.classifyActor(client, clickerId);
      const text = await deps.core.decideAppAccess(parsed.value, actor, parsed.actionId === ACTIONS[0]);
      await updateSlackMessage(client, channel, messageTs, text, [
        { type: "section", text: { type: "plain_text", text } },
      ]);
    } catch (error) {
      await client.chat
        .postEphemeral({
          channel,
          user: clickerId,
          text: joinSentences(
            deps.t("Couldn't complete that."),
            errMessage(error),
            deps.t("You can try the button again."),
          ),
        })
        .catch(swallowAs("slack: app access decision failure", undefined));
    }
  });
}
