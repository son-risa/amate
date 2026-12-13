import { screenReasonText } from "../src/core/orchestrator/security-screen.ts";
import { translator } from "../src/util/i18n.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { standaloneFailureText, unfinishedTurnText, userFacingFailureClause } from "../src/core/failure-copy.ts";
import {
  genericFailureText,
  securityQuarantineRefusalText,
  userFacingFailureText,
} from "../plugins/chassis/src/failure-copy.ts";

test("the shared failure policy renders quarantine canned, refused reasons verbatim, everything else generic", () => {
  const quarantine = {
    status: "refused",
    refusalKind: "security_quarantine",
    reason: "internal screening details",
  } as const;
  assert.equal(userFacingFailureText(quarantine, translator("en")), securityQuarantineRefusalText(translator("en")));
  assert.doesNotMatch(userFacingFailureText(quarantine, translator("en")), /internal screening details/);
  assert.equal(userFacingFailureClause(quarantine, translator("en")), securityQuarantineRefusalText(translator("en")));
  assert.equal(standaloneFailureText(quarantine, translator("en")), securityQuarantineRefusalText(translator("en")));

  const budget = { status: "refused", refusalKind: "model_budget", reason: "the model budget is spent" } as const;
  assert.equal(userFacingFailureText(budget, translator("en")), "the model budget is spent");
  assert.equal(standaloneFailureText(budget, translator("en")), "the model budget is spent");
  assert.equal(userFacingFailureClause(budget, translator("en")), "the model budget is spent");

  const authored = { status: "refused", reason: "you're not a member of that context" };
  assert.equal(userFacingFailureText(authored, translator("en")), "you're not a member of that context");
  assert.equal(userFacingFailureClause(authored, translator("en")), "you're not a member of that context");
  assert.equal(standaloneFailureText(authored, translator("en")), undefined);

  const failed = { status: "failed", reason: "TypeError: fetch failed at sandbox.ts:42" };
  assert.equal(userFacingFailureText(failed, translator("en")), genericFailureText(translator("en")));
  assert.equal(userFacingFailureClause(failed, translator("en")), "something went wrong on my end");
  assert.doesNotMatch(userFacingFailureText(failed, translator("en")), /TypeError|sandbox\.ts/);

  const blocked = { status: "failed", errorCode: "refusal", reason: "Provider finish_reason: content_filter" };
  assert.equal(
    userFacingFailureClause(blocked, translator("en")),
    "the model provider blocked the reply (Provider finish_reason: content_filter)",
  );
  assert.equal(
    userFacingFailureText(blocked, translator("en")),
    "I couldn't finish that: the model provider blocked the reply (Provider finish_reason: content_filter).",
  );

  const keyRefused = { status: "failed", errorCode: "account", reason: "Billing account is not in good standing" };
  assert.equal(
    userFacingFailureText(keyRefused, translator("en")),
    "I couldn't finish that: the model provider refused the model key (Billing account is not in good standing); whoever owns that key needs to fix its billing or access, or replace it.",
  );

  assert.equal(userFacingFailureText({ status: "refused" }, translator("en")), genericFailureText(translator("en")));
});

test("a refusal clause keeps the reason's own last character, and only a Japanese sentence period is dropped inside parentheses", () => {
  const en = translator("en");
  assert.equal(
    userFacingFailureClause({ status: "refused", reason: "blocked `make deploy!`" }, en),
    "blocked `make deploy!`",
  );
  assert.equal(userFacingFailureClause({ status: "refused", reason: "denied by policy." }, en), "denied by policy.");
  const ja = translator("ja");
  const quarantine = { status: "refused", refusalKind: "security_quarantine", reason: "x" } as const;
  const text = unfinishedTurnText(userFacingFailureClause(quarantine, ja), ja);
  assert.doesNotMatch(text, /。）/);
  assert.match(text, /^⚠️ そのターンを終えられませんでした（.+[^。]）$/u);
});

test("a screen reason that names an inherited object key still reads as the generic ja verdict", () => {
  const t = translator("ja");
  assert.equal(screenReasonText("constructor", t, "ja"), "セキュリティ検査が厳格と判定しました");
  assert.equal(t("toString"), "toString");
});
