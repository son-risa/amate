import { test } from "node:test";
import assert from "node:assert/strict";
import { runResultDelivery } from "../src/delivery/run-result-delivery.ts";
import { translator } from "../src/util/i18n.ts";
import { toSlackMrkdwn } from "../src/slack/lib.ts";
import type { Run } from "../src/runs/run-store.ts";
import type { Principal, TurnResult } from "../src/types.ts";
import { TEST_TENANT } from "./support/test-tenant.ts";

const actor: Principal = { id: "internal:U1", type: "internal" };
const ADMIN = "https://portal.example.com/admin/?session=b6f3f9e2-0000-4000-8000-000000000001";

function finished(status: Run["status"], result: TurnResult): Run {
  return {
    id: "r-1",
    tenantId: TEST_TENANT,
    sessionId: "s-1",
    status,
    request: {
      surface: "slack",
      deliveryTarget: "C9:171.001",
      actor,
      conversation: { kind: "dm", threadRef: "t", audience: [actor] },
      origin: { kind: "direct" },
      addressed: true,
      text: "hi",
    },
    result,
    deliveryState: null,
    turnUserSeq: null,
    dedupKey: null,
    attempts: 1,
    errorAttempts: 0,
    maxAttempts: 3,
    priority: 2,
    preemptions: 0,
    handbacks: 0,
    leaseToken: null,
    leaseExpiresAt: null,
    workerId: null,
    createdAt: 1,
    startedAt: 1,
    finishedAt: 2,
  };
}

test("a recovered failure or quarantine note in a Japanese deployment carries no English", () => {
  const ja = translator("ja");
  const notes = [
    runResultDelivery(
      finished("failed", { status: "failed", sessionId: "b6f3f9e2-0000-4000-8000-000000000001", reason: "boom" }),
      () => ADMIN,
      undefined,
      ja,
    ),
    runResultDelivery(
      finished("failed", {
        status: "failed",
        sessionId: "b6f3f9e2-0000-4000-8000-000000000001",
        errorCode: "refusal",
        reason: "400",
      }),
      () => ADMIN,
      undefined,
      ja,
    ),
    runResultDelivery(
      finished("failed", { status: "failed", reason: "lease expired (reaped)" }),
      undefined,
      undefined,
      ja,
    ),
    runResultDelivery(
      finished("done", { status: "refused", refusalKind: "security_quarantine" }),
      undefined,
      undefined,
      ja,
    ),
  ].map((d) => d?.text);
  assert.equal(notes.length, 4);
  for (const text of notes) {
    assert.ok(text, "every one of these runs leaves a note");
    assert.doesNotMatch(text.replace(ADMIN, ""), /[A-Za-z]/, text);
    assert.doesNotMatch(
      text,
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー、。）」』] [\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u,
      text,
    );
  }
  assert.ok(notes[0]!.includes(ADMIN), "the admin link survives translation");
  assert.ok(notes[0]!.includes(`（${ADMIN}）`), notes[0]);
  const rendered = toSlackMrkdwn(notes[0]!);
  assert.ok(rendered.includes(`（<${ADMIN}>）`), rendered);
});
