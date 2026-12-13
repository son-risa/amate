import { translator } from "../src/util/i18n.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { refusalNote, refusalDelivery, postThenAckRunDelivery } from "../src/slack/lib.ts";
import { unsharedAppRefusal } from "../src/personas/persona-service.ts";
import {
  personaSlackPluginConfig,
  slackAccountConfigsFromEnv,
  slackPluginConfigFromEnv,
  slackTranslate,
} from "../src/slack/config.ts";

const ADMIN_URL = "https://portal.example.com/admin/?view=history&session=s-1";

test("refusalNote: a failure renders the core-supplied admin link and drops the misleading DM/internal steer", () => {
  const note = refusalNote({ reason: "An unknown error occurred", adminUrl: ADMIN_URL }, "channel", translator("en"));
  assert.match(note, /An unknown error occurred/);
  assert.match(note, /Full error: https:\/\/portal\.example\.com\/admin\/\?view=history&session=s-1/);
  assert.doesNotMatch(note, /fully-internal/, "a turn error is not a boundary refusal — no internal-channel advice");
});

test("refusalNote: a boundary (internal-only) refusal keeps the DM/internal steer and never links", () => {
  const note = refusalNote(
    {
      status: "refused",
      refusalKind: "internal_only",
      reason: "internal-only: shared audience includes a non-internal participant",
      adminUrl: ADMIN_URL,
    },
    "channel",
    translator("en"),
  );
  assert.equal(
    note,
    "I can't respond here — internal-only: shared audience includes a non-internal participant. Try a DM or a fully-internal channel.",
  );
  assert.doesNotMatch(note, /Full error/, "boundary refusals have nothing to debug in admin");
});

test("refusalNote: no adminUrl ⇒ reason only, no dangling link", () => {
  const note = refusalNote({ reason: "approval declined for git push" }, "dm", translator("en"));
  assert.match(note, /approval declined for git push/);
  assert.doesNotMatch(note, /Full error/);
});

test("refusalNote: a typed refusal reads as a human note, with no error framing and no link", () => {
  const note = refusalNote(
    { status: "refused", refusalKind: "model_budget", reason: "the model budget is spent", adminUrl: ADMIN_URL },
    "channel",
    translator("en"),
  );
  assert.equal(note, "the model budget is spent");
  assert.doesNotMatch(note, /error/i);
});

test("refusalNote: a failed turn hides the internal reason but keeps the admin link", () => {
  const note = refusalNote(
    { status: "failed", reason: "TypeError: fetch failed at sandbox.ts:42", adminUrl: ADMIN_URL },
    "dm",
    translator("en"),
  );
  assert.doesNotMatch(note, /TypeError|sandbox\.ts/);
  assert.match(note, /something went wrong on my end/);
  assert.match(note, /Full error: https:/);
});

test("refusalNote: a security quarantine is human-safe and hides the internal reason", () => {
  const note = refusalNote(
    {
      refusalKind: "security_quarantine",
      reason: "Auto quarantined suspicious or unscreenable external input before the agent ran.",
      adminUrl: ADMIN_URL,
    },
    "channel",
    translator("en"),
  );

  assert.equal(
    note,
    "I couldn't act because my security screen flagged part of this message or its conversation context. Please retry without the flagged context, or ask an admin to review the quarantine.",
  );
  assert.doesNotMatch(note, /Auto quarantined|unscreenable|Full error/);
});

test("refusalDelivery: quarantine posts in-thread only when addressed; every unprompted refusal stays silent", () => {
  assert.equal(refusalDelivery({ refusalKind: "security_quarantine" }, false), "thread");
  assert.equal(refusalDelivery({ refusalKind: "security_quarantine" }, true), "silent");
  assert.equal(refusalDelivery({}, true), "silent");
  assert.equal(refusalDelivery({}, false), "requester");
});

test("postThenAckRunDelivery: acknowledges only after the Slack post succeeds", async () => {
  const calls: string[] = [];
  let finishPost!: () => void;
  const posting = postThenAckRunDelivery({
    post: () =>
      new Promise<void>((resolve) => {
        calls.push("post");
        finishPost = resolve;
      }),
    ack: () => calls.push("ack"),
    release: () => calls.push("release"),
  });

  assert.deepEqual(calls, ["post"]);
  finishPost();
  await posting;
  assert.deepEqual(calls, ["post", "ack"]);
});

test("postThenAckRunDelivery: releases recovery when the Slack post fails", async () => {
  const calls: string[] = [];
  await assert.rejects(
    postThenAckRunDelivery({
      post: async () => {
        calls.push("post");
        throw new Error("Slack unavailable");
      },
      ack: () => calls.push("ack"),
      release: () => calls.push("release"),
    }),
    /Slack unavailable/,
  );
  assert.deepEqual(calls, ["post", "release"]);
});

test("refusalNote: boundary copy follows the typed refusal kind, not the reason wording", () => {
  const dm = refusalNote(
    { status: "refused", refusalKind: "internal_only", reason: "guests cannot use this", adminUrl: ADMIN_URL },
    "dm",
    translator("en"),
  );
  assert.equal(dm, "I can't respond just now — guests cannot use this.");
  const untyped = refusalNote(
    { status: "refused", reason: "internal-only lookalike", adminUrl: ADMIN_URL },
    "dm",
    translator("en"),
  );
  assert.match(untyped, /Full error/);
});

test("a bot's own Slack app tells someone it isn't shared with them in the workspace's language", async () => {
  const personas = { role: async () => null };
  const refused = await unsharedAppRefusal(personas, { surface: "slack", personaId: "p-1" }, "u-1", "personal:u-1");
  assert.ok(refused);
  const app = (env: Record<string, string>) =>
    slackTranslate(personaSlackPluginConfig(env, { personaId: "p-1", botToken: "xoxb-test" }, () => ({}) as never));
  assert.equal(
    refusalNote(refused, "channel", app({ DEFAULT_LANGUAGE: "ja" })),
    "私はあなたに共有されていないので、答えられません。私の所有者に、共有を頼んでください。",
  );
  assert.equal(refusalNote(refused, "channel", app({})), refused.reason);
});

test("every Slack app a Japanese deployment starts writes its refusals and failures without English", () => {
  const env = {
    DEFAULT_LANGUAGE: "ja",
    SLACK_BOT_TOKEN: "xoxb-main",
    SLACK_APP_TOKEN: "xapp-main",
    SLACK_ACCOUNTS: JSON.stringify([{ id: "second", botToken: "xoxb-2", appToken: "xapp-2" }]),
  };
  const apps = {
    main: slackPluginConfigFromEnv(env)!,
    account: slackAccountConfigsFromEnv(env)[0]!,
    persona: personaSlackPluginConfig(env, { personaId: "p-1", botToken: "xoxb-p" }, () => ({}) as never),
  };
  const results = [
    {
      status: "refused",
      refusalKind: "internal_only",
      reason: "internal-only: non-internal principals cannot interact",
    },
    {
      status: "refused",
      refusalKind: "internal_only",
      reason: "internal-only: shared audience includes a non-internal participant",
    },
    { status: "refused", refusalKind: "security_quarantine", reason: "screen hit" },
    { status: "refused", refusalKind: "persona_access", reason: "not shared" },
    { status: "refused", reason: "you're not a member of that context", adminUrl: ADMIN_URL },
    { status: "refused", reason: "This deployment is not accepting synchronous work" },
    {
      status: "refused",
      reason:
        "The released output is no longer readable by this conversation’s audience. Request the source again with current access.",
    },
    { status: "failed", errorCode: "refusal", reason: "400", adminUrl: ADMIN_URL },
    { status: "failed", errorCode: "auth", reason: "401" },
    { status: "failed", reason: "TypeError: boom", adminUrl: ADMIN_URL },
  ] as const;
  for (const [name, config] of Object.entries(apps)) {
    const t = slackTranslate(config);
    for (const result of results)
      for (const kind of ["dm", "channel"] as const) {
        const note = refusalNote(result, kind, t);
        assert.doesNotMatch(note.replace(ADMIN_URL, "").replaceAll("DM", ""), /[A-Za-z]/, `${name} ${kind} ${note}`);
        assert.doesNotMatch(
          note,
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー、。）」』] [\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u,
          `${name} ${kind} ${note}`,
        );
        assert.doesNotMatch(note, /。[）」』]/u, `${name} ${kind} ${note}`);
        assert.doesNotMatch(note, /https?:\/\/[\x21-\x7e]+ /u, `${name} ${kind} ${note}`);
      }
  }
});
