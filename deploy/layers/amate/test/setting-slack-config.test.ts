import { test } from "node:test";
import { slackPluginConfigFromEnv } from "../../../../src/slack/config.ts";
import { assertSettingRows } from "./setting-pairs.ts";

const base = { SLACK_BOT_TOKEN: "xoxb-base", SLACK_APP_TOKEN: "xapp-base", SLACK_SIGNING_SECRET: "signing-base" };

test("with the bot, app and signing tokens in the env, slackPluginConfigFromEnv leaves each of 25 Slack settings at its default when it is not set, and with one set, uses that value: numbers as given, the display name, icon, deny message and events mode trimmed, the allow list lowercased without @, an empty bot token, an empty app token in socket mode, an empty signing secret in HTTP mode or DEV_INSTANCE_NO_SLACK=1 turning Slack off, and HTTP mode running without an app token", () => {
  assertSettingRows(
    (env) => slackPluginConfigFromEnv({ ...base, ...env }),
    [
      ["DEFAULT_LANGUAGE", "language", undefined, "ja", "ja"],
      ["DEV_INSTANCE_NO_SLACK", "botToken", "xoxb-base", "1", undefined],
      ["DEV_INTROSPECTION", "devIntrospection.port", undefined, "1", 0],
      ["PUBLIC_WEB_URL", "webUiPublicUrl", undefined, "https://web.example.test", "https://web.example.test"],
      [
        "QM_SLACK_SERVICE_URL",
        "sharedServiceUrl",
        undefined,
        "https://slack-service.example.test",
        "https://slack-service.example.test",
      ],
      ["SLACK_ACK_CAP_MS", "ackCapMs", undefined, "7001", 7001],
      ["SLACK_ALLOW_FROM", "allowFrom", undefined, " @Alice, bob ", ["alice", "bob"]],
      ["SLACK_API_URL", "apiUrl", undefined, "https://slack.example.test/api/", "https://slack.example.test/api/"],
      ["SLACK_APP_TOKEN", "appToken", "xapp-base", "xapp-set", "xapp-set"],
      ["SLACK_APP_TOKEN", "botToken", "xoxb-base", "", undefined],
      ["SLACK_BOT_DISPLAY_NAME", "botIdentity.username", undefined, " Helper ", "Helper"],
      ["SLACK_BOT_ICON_EMOJI", "botIdentity.icon_emoji", undefined, " :robot_face: ", ":robot_face:"],
      ["SLACK_BOT_TOKEN", "botToken", "xoxb-base", "xoxb-set", "xoxb-set"],
      ["SLACK_BOT_TOKEN", "appToken", "xapp-base", "", undefined],
      ["SLACK_CHANNEL_MEMBERS_TTL_MS", "channelMembersTtlMs", undefined, "7001", 7001],
      ["SLACK_COPILOT_BOT_TOKEN", "copilotBotToken", undefined, "xoxb-copilot-set", "xoxb-copilot-set"],
      ["SLACK_DENY_MESSAGE", "denyMessage", undefined, " Not for you ", "Not for you"],
      ["SLACK_EVENTS_MODE", "eventsMode", undefined, " http ", "http"],
      ["SLACK_EVENTS_MODE", "botToken", "xoxb-base", { SLACK_EVENTS_MODE: " http ", SLACK_APP_TOKEN: "" }, "xoxb-base"],
      ["SLACK_EVENTS_PORT", "eventsPort", undefined, "7001", 7001],
      ["SLACK_HISTORY_LIMIT", "historyLimit", undefined, "150", 150],
      ["SLACK_IDENTITY_EMAIL", "identityEmail", undefined, "1", "1"],
      ["SLACK_LOG_LEVEL", "logLevel", undefined, "debug", "debug"],
      ["SLACK_RECENT_MESSAGES", "recentMessages", undefined, "7001", 7001],
      ["SLACK_SIGNING_SECRET", "signingSecret", "signing-base", "signing-set", "signing-set"],
      [
        "SLACK_SIGNING_SECRET",
        "botToken",
        "xoxb-base",
        { SLACK_EVENTS_MODE: "http", SLACK_SIGNING_SECRET: "" },
        undefined,
      ],
      ["SLACK_USER_CACHE_TTL_MS", "userCacheTtlMs", undefined, "7001", 7001],
      ["SLACK_USER_SNAPSHOT_TTL_MS", "userSnapshotTtlMs", undefined, "7001", 7001],
      ["SLACK_USER_TOKEN", "userToken", undefined, "xoxp-user-set", "xoxp-user-set"],
    ],
  );
});
