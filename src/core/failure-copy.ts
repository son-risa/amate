import type { TurnResult } from "../types.ts";
import type { Translate } from "../util/i18n.ts";
import {
  genericFailureClause,
  securityQuarantineRefusalText,
  providerBlockClause,
  userFacingFailureText,
} from "../../plugins/chassis/src/failure-copy.ts";

interface FailureShape {
  status?: string;
  reason?: string;
  refusalKind?: TurnResult["refusalKind"];
  errorCode?: string;
}

export function standaloneFailureText(result: FailureShape, t: Translate): string | undefined {
  return result.refusalKind ? userFacingFailureText(result, t) : undefined;
}

export function unfinishedTurnText(clause: string, t: Translate): string {
  return `⚠️ ${t("I couldn't finish that turn: {clause}", { clause })}`;
}

const withoutJaPeriod = (text: string): string => text.replace(/。$/u, "");

export function userFacingFailureClause(result: FailureShape, t: Translate): string {
  if (result.refusalKind === "security_quarantine") return withoutJaPeriod(securityQuarantineRefusalText(t));
  if (result.status === "failed" || !result.reason) return providerBlockClause(result, t) ?? genericFailureClause(t);
  return withoutJaPeriod(t(result.reason));
}
