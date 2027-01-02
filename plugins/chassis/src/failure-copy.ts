export type FailureTranslate = (key: string, vars?: Record<string, string | number>) => string;

export interface FailureLike {
  status?: string;
  reason?: string;
  refusalKind?: string;
  errorCode?: string;
}

export function securityQuarantineRefusalText(t: FailureTranslate): string {
  return t(
    "I couldn't act because my security screen flagged part of this message or its conversation context. Please retry without the flagged context, or ask an admin to review the quarantine.",
  );
}

export function genericFailureClause(t: FailureTranslate): string {
  return t("something went wrong on my end");
}

export function genericFailureText(t: FailureTranslate): string {
  return t("Something went wrong on my end and I couldn't finish that. Try again in a moment.");
}

export function providerBlockClause(result: FailureLike, t: FailureTranslate): string | undefined {
  if (!result.reason) return undefined;
  if (result.errorCode === "refusal")
    return t("the model provider blocked the reply ({reason})", { reason: result.reason });
  if (result.errorCode === "account" || result.errorCode === "auth")
    return t(
      "the model provider refused the model key ({reason}); whoever owns that key needs to fix its billing or access, or replace it",
      { reason: result.reason },
    );
  return undefined;
}

export function userFacingFailureText(result: FailureLike, t: FailureTranslate): string {
  if (result.refusalKind === "security_quarantine") return securityQuarantineRefusalText(t);
  if (result.status === "refused" && result.reason) return t(result.reason);
  const blocked = providerBlockClause(result, t);
  if (blocked) return t("I couldn't finish that: {clause}.", { clause: blocked });
  return genericFailureText(t);
}

const withoutJaPeriod = (text: string): string => text.replace(/。$/u, "");

export function userFacingFailureClause(result: FailureLike, t: FailureTranslate): string {
  if (result.refusalKind === "security_quarantine") return withoutJaPeriod(securityQuarantineRefusalText(t));
  if (result.status === "failed" || !result.reason) return providerBlockClause(result, t) ?? genericFailureClause(t);
  return withoutJaPeriod(t(result.reason));
}

export function standaloneFailureText(result: FailureLike, t: FailureTranslate): string | undefined {
  return result.refusalKind ? userFacingFailureText(result, t) : undefined;
}

export function unfinishedTurnText(clause: string, t: FailureTranslate): string {
  return `⚠️ ${t("I couldn't finish that turn: {clause}", { clause })}`;
}
