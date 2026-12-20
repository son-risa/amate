import { html, type TemplateResult } from "lit";
import type { MentionSource } from "./emoji-completion";
import { t } from "./i18n.ts";
import { slackMark } from "./slack-mark";

export interface SlackSkin {
  label: string;
  mentions: MentionSource;
}

export function slackHint(slack: SlackSkin): TemplateResult {
  const text = slack.label ? t("Posts to Slack as {name}", { name: slack.label }) : t("Posts to Slack as you");
  return html`<div class="composer-slack-hint">${slackMark(11)}<span>${text}</span></div>`;
}

export function slackInput(slack: SlackSkin): { label: string; maxLength: number; mentions: MentionSource } {
  const label = slack.label ? t("Reply in Slack as {name}", { name: slack.label }) : t("Reply in Slack as yourself");
  return { label, maxLength: 4000, mentions: slack.mentions };
}
