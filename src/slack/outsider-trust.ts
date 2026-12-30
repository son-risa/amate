import { createHash } from "node:crypto";
import type { SlackCoreClient } from "../api/slack-core-client.ts";
import { scopeId, type ActorAssertion, type ScopeId } from "../types.ts";
import type { Tenant } from "../tenants/context.ts";
import { errMessage, reportFailure } from "../util/errors.ts";
import { joinSentences, type Translate } from "../util/i18n.ts";
import { slackButton } from "./approval-cards.ts";
import type { Directory } from "./directory.ts";
import { isMpim, type ChannelMeta } from "./identity.ts";
import { slackSectionBlocks } from "./mrkdwn.ts";
import { parseInteractionBody } from "./payloads.ts";

const TRUST_ACTION = "outsiders_trust";

export function roomScope(channel: string, info: ChannelMeta | undefined): ScopeId {
  return scopeId(isMpim(info) ? "group" : "channel", channel);
}

const outsidersIn = (audience: readonly ActorAssertion[]) => audience.filter((person) => person.isExternalGuest);

export function outsiderKeys(audience: readonly ActorAssertion[]): (string | undefined)[] {
  return outsidersIn(audience).map((person) => person.outsiderKey);
}

function outsiderDigest(audience: readonly ActorAssertion[]): string {
  return createHash("sha256")
    .update(JSON.stringify(outsiderKeys(audience).toSorted()))
    .digest("hex");
}

export function outsiderRefusal(
  audience: readonly ActorAssertion[],
  askable: boolean,
  mayTrust: boolean,
  t: Translate,
) {
  const base = t("I can't respond here — this conversation isn't fully internal.");
  const elsewhere = t("Try a DM or a fully-internal channel.");
  const outsiders = outsiderKeys(audience);
  if (!askable) return { text: joinSentences(base, elsewhere) };
  const who = t("From outside your organization: {people}.", {
    people: outsiders.map((key) => `<@${key!.split(":")[1]}>`).join(", "),
  });
  if (!mayTrust)
    return {
      text: joinSentences(
        base,
        who,
        t("An organization owner or admin whose Slack account is connected to me can mention me here to trust them."),
        elsewhere,
      ),
    };
  const text = joinSentences(
    base,
    who,
    t("If you trust them, I'll answer your team here and everyone in the conversation will see what I post."),
    elsewhere,
  );
  return {
    text,
    blocks: [
      ...slackSectionBlocks(text),
      {
        type: "actions",
        elements: [
          slackButton({ actionId: TRUST_ACTION, value: outsiderDigest(audience), label: t("Trust everyone here") }),
        ],
      },
    ],
  };
}

export function registerOutsiderTrustAction(
  app: { action(id: string, handler: (args: any) => Promise<void>): void },
  { core, directory, tenant, t }: { core: SlackCoreClient; directory: Directory; tenant: Tenant; t: Translate },
): void {
  app.action(TRUST_ACTION, async ({ ack, body, action, client, respond }) => {
    await ack();
    const { clickerId, channel } = parseInteractionBody(body);
    if (!clickerId || !channel) return;
    try {
      const actor = await directory.classifyActor(client, clickerId);
      const info = await directory.getChannelInfo(client, channel);
      const { audience } = await directory.channelMembership(client, channel, actor, clickerId, info, Date.now());
      if (outsiderDigest(audience) !== action.value) {
        await respond({
          replace_original: false,
          text: t(
            "The people here changed since I asked, so I didn't trust anyone. Mention me again to see who is here now.",
          ),
        });
        return;
      }
      await core.trustOutsiders(tenant, actor, roomScope(channel, info), outsiderKeys(audience));
    } catch (error) {
      reportFailure("slack: outsider trust", error);
      await respond({
        replace_original: false,
        text: t("Couldn't trust this conversation: {error}", { error: errMessage(error) }),
      });
      return;
    }
    await respond({
      replace_original: true,
      text: t(
        "Trusted. Mention me again and I'll answer. If someone new from outside joins, I'll stop and ask again. To undo this, DM me to stop answering here.",
      ),
    });
  });
}
