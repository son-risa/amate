import type { TurnResult } from "../types.ts";
import { joinSentences, type Translate } from "../util/i18n.ts";
import { standaloneFailureText, userFacingFailureClause } from "../../plugins/chassis/src/failure-copy.ts";

export function refusalDelivery(
  result: { refusalKind?: TurnResult["refusalKind"] },
  unprompted: boolean,
): "thread" | "requester" | "silent" {
  if (unprompted) return "silent";
  return result.refusalKind === "security_quarantine" ? "thread" : "requester";
}

export async function postThenAckRunDelivery(opts: {
  post: () => Promise<unknown>;
  ack: () => void;
  release: () => void;
}): Promise<void> {
  try {
    await opts.post();
  } catch (err) {
    opts.release();
    throw err;
  }
  opts.ack();
}

export function personaAccessRefusal(t: Translate): string {
  return t("I'm not shared with you, so I can't answer. One of my owners can give you access.");
}

export function pendingApprovalNote(result: { reason?: string }, t: Translate): string {
  return result.reason ? t(result.reason) : t("This conversation is waiting on a pending approval.");
}

export function refusalNote(
  result: { status?: string; reason?: string; adminUrl?: string; refusalKind?: TurnResult["refusalKind"] },
  kind: "dm" | "channel",
  t: Translate,
): string {
  if (result.refusalKind === "persona_access") return personaAccessRefusal(t);
  if (result.refusalKind === "internal_only") {
    const reason = result.reason ? t(result.reason) : t("refused");
    return kind === "dm"
      ? t("I can't respond just now — {reason}.", { reason })
      : t("I can't respond here — {reason}. Try a DM or a fully-internal channel.", { reason });
  }
  const standalone = standaloneFailureText(result, t);
  if (standalone) return standalone;
  const clause = userFacingFailureClause(result, t);
  return joinSentences(
    t("I hit an error and couldn't finish — {clause}.", { clause }),
    result.adminUrl ? t("Full error: {url}", { url: result.adminUrl }) : "",
    kind === "dm" ? "" : t("Try again, or DM me."),
  );
}
