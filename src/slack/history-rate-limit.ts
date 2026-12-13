import { translator, type Translate } from "../util/i18n.ts";

export const SHARED_SLACK_HISTORY_LIMIT = 15;

export function slackHistoryRateLimitMessage(
  error: unknown,
  opts: { setupUrl?: string; managed?: boolean; format?: "slack"; t?: Translate } = {},
): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const value = error as { code?: unknown; retryAfter?: unknown; data?: { error?: unknown } };
  if (value.code !== "slack_webapi_rate_limited_error" && value.data?.error !== "ratelimited") return undefined;
  const t = opts.t ?? translator("en");
  const seconds = Number(value.retryAfter);
  const wait = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null;
  const limited = t("Slack is temporarily limiting history reads, so I may be missing earlier context.");
  const retry = (setup?: string): string => {
    if (wait !== null)
      return setup
        ? t("Try again in {seconds} seconds, or {setup}.", { seconds: wait, setup })
        : t("Try again in {seconds} seconds.", { seconds: wait });
    return setup ? t("Try again shortly, or {setup}.", { setup }) : t("Try again shortly.");
  };
  if (!opts.managed) return opts.format === "slack" ? undefined : `${limited} ${retry()}`;
  let setupUrl: string | undefined;
  try {
    const url = new URL(opts.setupUrl ?? "");
    if (url.protocol === "https:" && !url.username && !url.password) setupUrl = url.href;
  } catch {
    setupUrl = undefined;
  }
  if (!setupUrl) return opts.format === "slack" ? undefined : `${limited} ${retry()}`;
  const label = t("set up your own Slack app");
  const setup =
    opts.format === "slack"
      ? `<${setupUrl.replace(/&/g, "&amp;").replace(/</g, "%3C").replace(/>/g, "%3E").replace(/\|/g, "%7C")}|${label}>`
      : `[${label}](${setupUrl})`;
  return `${limited} ${retry(setup)}`;
}
