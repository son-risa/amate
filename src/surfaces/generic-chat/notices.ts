import type { DeliveryStore } from "../../delivery/delivery-store.ts";
import { unfinishedTurnText, userFacingFailureClause } from "../../../plugins/chassis/src/failure-copy.ts";
import { reachEnqueue } from "../../reach/reach.ts";
import type { Run } from "../../runs/run-store.ts";
import type { Destination, TurnResult } from "../../types.ts";
import type { Translate } from "../../util/i18n.ts";
import type { RunNotice } from "../../delivery/run-result-delivery.ts";
import { drivenLive } from "../turn-flow.ts";
import { parseGenericChatRef } from "./protocol.ts";
import { pendingApprovalNote } from "../refusals.ts";

function noticeText(t: Translate, result: Partial<TurnResult>, cards = false): string | undefined {
  if (result.status === "pending_approval")
    return cards && result.pendingApprovals?.length ? undefined : pendingApprovalNote(result, t);
  if (result.status === "refused" && result.refusalKind !== "approval_denied")
    return unfinishedTurnText(userFacingFailureClause(result, t), t);
  return undefined;
}

export function genericChatRunNotice(t: Translate): RunNotice {
  return (run: Run) => {
    if (
      !run.request.surface ||
      !run.request.deliveryTarget ||
      !parseGenericChatRef(run.request.surface, run.request.deliveryTarget) ||
      run.request.origin.kind !== "human" ||
      drivenLive(run.request) ||
      !run.result
    )
      return undefined;
    return noticeText(t, run.result, run.request.liveReplies === true);
  };
}

export function createGenericChatNotices(deps: { deliveries: DeliveryStore; t: Translate }) {
  return {
    async guest(destination: Destination, idempotencyKey: string): Promise<void> {
      await reachEnqueue({
        deliveries: deps.deliveries,
        destination,
        text: deps.t("I only take requests from the team I work for, so I can't help with this one here."),
        idempotencyKey,
      });
    },
    async unanswered(result: Partial<TurnResult>, destination: Destination, idempotencyKey: string): Promise<void> {
      const text = noticeText(deps.t, result);
      if (text) await reachEnqueue({ deliveries: deps.deliveries, destination, text, idempotencyKey });
    },
  };
}
