import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { renderSlackManifests } from "../src/slack-manifests.ts";
import { slackBotDisplayName } from "../src/slack-bot-name.ts";
import type { QmConfig } from "../src/config.ts";

interface SlackManifest {
  oauth_config: { scopes: { bot: string[] } };
  settings: { event_subscriptions: { bot_events: string[] } };
}

const manifest = (url: URL): SlackManifest => JSON.parse(readFileSync(url, "utf8")) as SlackManifest;

const manifestConfig = (botName?: string): QmConfig =>
  ({
    orgId: "acme",
    publicUrl: "https://qm.example.com",
    ...(botName ? { botName } : {}),
  }) as QmConfig;

test("rendered Slack manifests default to qm naming", () => {
  const { bot, sso } = renderSlackManifests(manifestConfig());
  assert.match(bot, /name: qm\n/);
  assert.match(bot, /display_name: qm\n/);
  assert.match(bot, /description: qm workspace agent for acme\n/);
  assert.match(sso, /name: qm SSO\n/);
  assert.match(sso, /description: Sign in to your qm deployment with Slack\n/);
});

test("botName renames both rendered Slack manifests", () => {
  const { bot, sso } = renderSlackManifests(manifestConfig("straylight"));
  assert.match(bot, /name: straylight\n/);
  assert.match(bot, /display_name: straylight\n/);
  assert.match(bot, /description: straylight workspace agent for acme\n/);
  assert.match(sso, /name: straylight SSO\n/);
  assert.match(sso, /description: Sign in to your straylight deployment with Slack\n/);
  assert.doesNotMatch(bot, /\bqm\b/);
});

test("a Japanese botName keeps the app name and gives the bot user an ASCII display name", () => {
  const { bot, sso } = renderSlackManifests(manifestConfig("仕様の相談係"));
  assert.match(bot, /\n {2}name: "仕様の相談係"\n/);
  assert.match(bot, /display_name: bot\n/);
  assert.match(sso, /name: "仕様の相談係 SSO"\n/);
});

test("a botName whose ASCII part reads as a YAML number or boolean stays a string", () => {
  for (const [botName, display] of [
    ["第2版", "2"],
    ["真true", "true"],
    ["空null", "null"],
    ["版1e3", "1e3"],
    ["版0o12", "0o12"],
    ["版0x1F", "0x1F"],
    ["版0b101", "0b101"],
  ]) {
    const { bot } = renderSlackManifests(manifestConfig(botName!));
    assert.match(bot, new RegExp(`display_name: "${display}"\n`));
  }
});

test("every bot name reads back from the rendered manifest as the same strings in YAML 1.1 and 1.2", () => {
  const alphabet = "abnoyNOTY019 ._-:#~";
  const short = [...alphabet].flatMap((a) => ["", ...alphabet].map((b) => a + b));
  const special = [
    ...["yes", "no", "on", "off", "true", "false", "null", "y", "n", "nan", "inf"].flatMap((w) => [
      w,
      w.toUpperCase(),
      w[0]!.toUpperCase() + w.slice(1),
      `.${w}`,
    ]),
    "0o12",
    "0x1F",
    "0b101",
    "1_000",
    "1e3",
    "1:30",
    "2024-01-01",
    "+1",
    "-1",
    "0.5",
    "1.",
    "~",
    "=",
    "<<",
  ];
  for (const raw of [...short, ...special]) {
    for (const name of [raw, `版${raw}`]) {
      const { bot } = renderSlackManifests(manifestConfig(name));
      for (const version of ["1.1", "1.2"] as const) {
        const read = parse(bot, { version }) as {
          display_information: { name: unknown; description: unknown };
          features: { bot_user: { display_name: unknown } };
        };
        assert.equal(read.features.bot_user.display_name, slackBotDisplayName(name), `${version} ${name}`);
        assert.equal(read.display_information.name, name, `${version} ${name}`);
        assert.equal(read.display_information.description, `${name} workspace agent for acme`, `${version} ${name}`);
      }
    }
  }
});

test("the CLI Slack manifest template matches the plugin's scopes and events", () => {
  const template = manifest(new URL("../templates/slack-manifest.json", import.meta.url));
  const plugin = manifest(new URL("../../src/slack/manifest.json", import.meta.url));
  assert.deepEqual([...template.oauth_config.scopes.bot].sort(), [...plugin.oauth_config.scopes.bot].sort());
  assert.deepEqual(
    [...template.settings.event_subscriptions.bot_events].sort(),
    [...plugin.settings.event_subscriptions.bot_events].sort(),
  );
});
