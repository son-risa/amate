import type { OrgBranding, ScopedConfigStore } from "./config-store.ts";
import type { ScopeId } from "../types.ts";
import { swallowAs } from "../util/errors.ts";
import { tenantSettings } from "../tenants/settings.ts";
import { perTenant } from "../tenants/cache.ts";
import { boundTenant } from "../tenants/context.ts";

const LABEL_STRIP = /[\u0000-\u001F\u007F-\u009F\u2028\u2029<>{}]/g;
const ACCENT_RE = /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const MARK_URL_RE = /^https:\/\/[^\s"'()\\;]+$/;
const MARK_URL_CAP = 500;
const UPSTREAM_NAME = /\bQM\b/g;

const resolvedLabel = perTenant<{ selfLabel?: string }>(() => ({}));
const labelSlot = () => (boundTenant() === undefined ? undefined : resolvedLabel());

export function currentSelfLabel(): string | undefined {
  return labelSlot()?.selfLabel;
}

export function brandText(text: string): string {
  const label = currentSelfLabel();
  if (!label) return text;
  return text
    .split(label)
    .map((part) => part.replace(UPSTREAM_NAME, () => label))
    .join(label);
}

export function cleanBrandingLabel(value: unknown, cap?: number): string | undefined {
  const cleaned = (typeof value === "string" ? value : "").replace(LABEL_STRIP, "").trim();
  return [...cleaned].slice(0, cap).join("") || undefined;
}

function cleanBrandingUrl(value: unknown): string | undefined {
  const cleaned = (typeof value === "string" ? value : "").replace(LABEL_STRIP, "").trim();
  return cleaned.length <= MARK_URL_CAP && MARK_URL_RE.test(cleaned) ? cleaned : undefined;
}

export function sanitizeBranding(raw: {
  accent?: unknown;
  mark?: unknown;
  markUrl?: unknown;
  selfLabel?: unknown;
  orgName?: unknown;
  greeting?: unknown;
  supportSlackUrl?: unknown;
}): OrgBranding | undefined {
  const accentRaw = (typeof raw.accent === "string" ? raw.accent : "").replace(LABEL_STRIP, "").trim();
  const accent = accentRaw && ACCENT_RE.test(accentRaw) ? accentRaw : undefined;
  const markRaw = typeof raw.mark === "string" ? raw.mark.replace(/["\\]/g, "") : undefined;
  const mark = cleanBrandingLabel(markRaw, 2);
  const markUrl = cleanBrandingUrl(raw.markUrl);
  const supportSlackUrl = cleanBrandingUrl(raw.supportSlackUrl);
  const selfLabel = cleanBrandingLabel(raw.selfLabel, 40);
  const orgName = cleanBrandingLabel(raw.orgName, 40);
  const greeting = cleanBrandingLabel(raw.greeting);
  const branding: OrgBranding = {
    ...(accent ? { accent } : {}),
    ...(mark ? { mark } : {}),
    ...(markUrl ? { markUrl } : {}),
    ...(selfLabel ? { selfLabel } : {}),
    ...(orgName ? { orgName } : {}),
    ...(greeting ? { greeting } : {}),
    ...(supportSlackUrl ? { supportSlackUrl } : {}),
  };
  return Object.keys(branding).length ? branding : undefined;
}

export async function resolveBranding(
  config: Pick<ScopedConfigStore, "getBrandingDurable"> | undefined,
  orgScope: ScopeId,
  dflt?: OrgBranding,
): Promise<OrgBranding> {
  const stored = config
    ? await config.getBrandingDurable(orgScope).catch(swallowAs<OrgBranding | null>("branding: durable read", null))
    : null;
  const branding =
    sanitizeBranding({
      accent: stored?.accent ?? dflt?.accent,
      mark: stored?.mark ?? dflt?.mark,
      markUrl: stored?.markUrl ?? dflt?.markUrl,
      selfLabel: stored?.selfLabel ?? dflt?.selfLabel,
      orgName: stored?.orgName ?? tenantSettings().brandName ?? dflt?.orgName,
      greeting: stored?.greeting,
      supportSlackUrl: stored?.supportSlackUrl ?? dflt?.supportSlackUrl,
    }) ?? {};
  const slot = labelSlot();
  if (slot) slot.selfLabel = branding.selfLabel;
  return branding;
}
