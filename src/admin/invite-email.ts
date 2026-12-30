import { randomUUID } from "node:crypto";
import pg from "pg";
import { mintSignedPayload } from "../auth/signed-token.ts";
import type { createInvitationReceipts } from "../auth/replay-dedupe.ts";
import type { Tenant } from "../tenants/context.ts";
import type { ExternalMember } from "../identity/external-members.ts";
import { errorCategory } from "../util/errors.ts";
import { trimTrailingSlashes } from "../util/text.ts";
import { type Mailer, ResendError } from "../../plugins/chassis/src/resend.ts";
import { idpAssertionSigner, postAsClient, type ClientAssertion } from "../../plugins/chassis/src/client-assertion.ts";
import { escapeHtml } from "../../plugins/chassis/src/html-escape.ts";
import { supportedLanguage, translator } from "../util/i18n.ts";

export const INVITE_PURPOSE = "accepted-email-invite";
const INVITE_TTL_HOURS = 24;
export const INVITE_TTL_MS = INVITE_TTL_HOURS * 60 * 60 * 1000;

export const INVITE_EMAIL_NOT_CONFIGURED =
  "invitation emails are not configured — set RESEND_API_KEY and AUTH_EMAIL_FROM on core (the same Resend key and verified sender the sign-in broker uses)";

export interface IdpAccounts {
  invite(email: string, returnTo: string): Promise<{ registrationUrl?: string; frozen?: true }>;
  disable(email: string): Promise<"disabled" | "already_disabled" | "not_found" | "protected">;
}

const IDP_INVITE_TIMEOUT_MS = 15_000;

export function createIdpAccounts(
  endpoint: string,
  clientId: string,
  clientSecret: string,
  fetchImpl: typeof fetch = fetch,
  assertion?: ClientAssertion | undefined,
): IdpAccounts {
  const client = { id: clientId, secret: clientSecret, assertion: assertion && idpAssertionSigner(assertion) };
  return {
    async invite(email, returnTo) {
      const r = await postAsClient(
        fetchImpl,
        endpoint,
        client,
        { email, return_to: returnTo },
        { signal: AbortSignal.timeout(IDP_INVITE_TIMEOUT_MS) },
      );
      const body = (await r.json().catch(() => ({}))) as { status?: string; url?: string };
      if (r.status === 201 && body.status === "invited" && typeof body.url === "string")
        return { registrationUrl: body.url };
      if (r.ok && body.status === "registered") return {};
      if (r.ok && body.status === "disabled") return { frozen: true };
      throw new Error(`the identity provider refused the registration link: HTTP ${r.status}`);
    },
    async disable(email) {
      const r = await postAsClient(
        fetchImpl,
        new URL("accounts/disable", endpoint),
        client,
        { email },
        { signal: AbortSignal.timeout(IDP_INVITE_TIMEOUT_MS) },
      );
      const body = (await r.json().catch(() => ({}))) as { status?: string };
      if (r.ok && (body.status === "disabled" || body.status === "already_disabled" || body.status === "not_found"))
        return body.status;
      if (r.status === 409 && body.status === "protected") return "protected";
      throw new Error(`the identity provider refused to freeze the account: HTTP ${r.status}`);
    },
  };
}

function deliveryFailure(error: unknown): string {
  if (error instanceof ResendError) return error.message;
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  if (cause && typeof cause === "object" && "code" in cause) {
    const code = ["ENOTFOUND", "EAI_AGAIN", "CERT_HAS_EXPIRED", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET"].find(
      (name) => name === cause.code,
    );
    if (code) return code;
  }
  return errorCategory(cause instanceof Error ? cause : error);
}

export async function sendInvitation(
  tenant: Tenant,
  a: {
    member: ExternalMember;
    org: string;
    invitedBy: string;
    brandName: string;
    portalUrl: string;
    secret: string;
    mailer: Mailer;
    receipts: ReturnType<typeof createInvitationReceipts>;
    language?: string;
  },
): Promise<string | undefined> {
  const { email, inviteId, expiresAt, updatedAt: iat } = a.member;
  const aud = trimTrailingSlashes(a.portalUrl);
  const jti = randomUUID();
  const exp = iat + INVITE_TTL_MS;
  const token = await mintSignedPayload(
    { purpose: INVITE_PURPOSE, inviteId, email, org: a.org, t: tenant.id, aud, iat, exp, jti },
    a.secret,
  );
  const t = translator(supportedLanguage(a.language));
  const signInUrl = `${aud}/auth/invite#token=${encodeURIComponent(token)}`;
  const message = renderInviteEmail({
    to: email,
    brandName: a.brandName,
    invitedBy: a.invitedBy,
    signInUrl,
    expiresAt,
    magicLink: true,
    ...(a.language ? { language: a.language } : {}),
  });
  try {
    const receipt = await a.mailer.send({ to: email, ...message });
    if (!receipt?.trim())
      return t("Invitation email acceptance unconfirmed: unreadable response or missing message ID");
  } catch (e) {
    return t("Invitation email delivery failed: {reason}", { reason: deliveryFailure(e) });
  }
  try {
    if (!(await a.receipts.record(tenant, jti, exp))) return t("Invitation link activation failed: duplicate receipt");
  } catch (e) {
    const reason = e instanceof pg.DatabaseError ? `SQLSTATE ${e.code}` : errorCategory(e);
    console.warn(`[invite] receipt write failed: ${reason}`);
    return t("Invitation email accepted but link activation failed");
  }
}

export function renderInviteEmail(a: {
  to: string;
  brandName: string;
  invitedBy: string;
  signInUrl: string;
  expiresAt: number | null;
  magicLink?: boolean;
  registrationLink?: boolean;
  language?: string;
}): { subject: string; text: string; html: string } {
  const lang = supportedLanguage(a.language);
  const t = translator(lang);
  const access =
    a.expiresAt === null
      ? t("Your access has no expiration date.")
      : t("Your access ends on {date}.", { date: accessEnd(a.expiresAt, lang) });
  const instruction = instructionOf(a, t);
  const button = a.registrationLink ? t("Create a passkey") : t("Sign in");
  const subject = t("You've been invited to {brand}", { brand: a.brandName });
  const invited = t("{inviter} invited you to {brand}.", { inviter: a.invitedBy, brand: a.brandName });
  const text = [subject, "", invited, "", `${instruction} ${a.signInUrl}`, "", access].join("\n");
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#f5f5f5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:32px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border:1px solid #e5e5e5;border-radius:16px;padding:32px;font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0a0a0a">
<tr><td>
<h1 style="margin:0 0 10px;font-size:20px;font-weight:600">${escapeHtml(subject)}</h1>
<p style="margin:0 0 24px;color:#525252">${escapeHtml(invited)} ${escapeHtml(instruction)}</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(a.signInUrl)}" style="display:inline-block;background:#0a0a0a;color:#ffffff;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:10px">${escapeHtml(button)}</a></p>
<p style="margin:0 0 8px;color:#737373;font-size:13px">${escapeHtml(t("Or paste this address into your browser:"))}</p>
<p style="margin:0 0 24px;word-break:break-all;font-size:12px;color:#525252">${escapeHtml(a.signInUrl)}</p>
<p style="margin:0;color:#737373;font-size:13px">${escapeHtml(access)}</p>
</td></tr></table>
</td></tr></table>
</body></html>`;
  return { subject, text, html };
}

function instructionOf(
  a: { to: string; magicLink?: boolean; registrationLink?: boolean },
  t: ReturnType<typeof translator>,
): string {
  if (a.registrationLink)
    return t(
      "Use this link to create a passkey for this email address ({email}), then sign in with it. The link is valid for 7 days.",
      { email: a.to },
    );
  if (a.magicLink) return t("Use this single-use link to sign in. The link is valid for 24 hours.");
  return t("Sign in using this email address ({email}).", { email: a.to });
}

function accessEnd(expiresAt: number, lang: string): string {
  const date = new Date(expiresAt);
  if (lang === "en") return date.toUTCString();
  return `${new Intl.DateTimeFormat(lang, { dateStyle: "long", timeStyle: "short", timeZone: "UTC" }).format(date)} UTC`;
}
