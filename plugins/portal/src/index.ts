import {
  DESKTOP_LAUNCH_SCRIPT,
  DESKTOP_LAUNCH_SCRIPT_HASH,
  desktopChallenge,
  freshSignInFor,
  mintDesktopConfirm,
  mintDesktopLogin,
  openDesktopConfirm,
  openDesktopInstall,
  openDesktopLogin,
  sealFreshSignIn,
} from "./desktop-login.ts";
import { createSurfaceConfigs } from "./surface-config.ts";
import { createCompanyInstall, DESKTOP_DOWNLOAD_PATH, type CompanyTenantLookup } from "./company-install.ts";
import { INVITE_LOGIN_SCRIPT, INVITE_LOGIN_SCRIPT_HASH } from "./invite-login.ts";
import { clientAssertionFrom, idpAssertionSigner } from "../../chassis/src/client-assertion.ts";
import { isDnsLabel } from "../../chassis/src/dns-label.ts";
import { isSlackIssuer } from "../../chassis/src/slack-issuer.ts";
import { isTenantId } from "../../chassis/src/tenant.ts";
import { reportBackendError, withRequestContext } from "../../chassis/src/error-reporting.ts";
import "./instrument.ts";
import { provisionTrustedAdmin, selfServeWorkspace } from "./trusted-admin.ts";
import {
  CARD_SCENE_PATH,
  cardPage,
  connectErrorHtml,
  connectPage,
  connectWrongRecipientHtml,
  appOnlyDeniedHtml,
  iosInstallUrl,
  iosLinkHtml,
  LOCK_ICON,
  OTHER_WORKSPACE,
  noCompanyHtml,
  noWorkspaceHtml,
  serveCardScene,
  setCardBrandSource,
  signInErrorHtml,
} from "./pages.ts";
import { createHash } from "node:crypto";
import { htmlLang, setBrandLabel, translatorFor, hasTranslation } from "./i18n.ts";
import { createServer, METHODS, type IncomingMessage, type ServerResponse } from "node:http";
import { BlockList, isIP } from "node:net";
import { failUpgrade, isWebSocketUpgrade, responseOnSocket } from "../../chassis/src/websocket-relay.ts";
import type { Duplex } from "node:stream";
import { ADMIN_LOGIN_SCRIPT, ADMIN_LOGIN_SCRIPT_HASH, openAdminLogin } from "./admin-login.ts";
import { LRUCache } from "lru-cache";
import { createCanonicalResolver, IdentityRejected } from "./canonical.ts";
import { createSignedInNames } from "./signed-in-name.ts";
import { createTrustedEntry, trustedEntryConfig, trustedPrincipal } from "./trusted-entry.ts";
import { coreAppHostTenant, createAppHandoff } from "./app-handoff.ts";
import {
  coreEmailTenants,
  coreCompanyTenant,
  createTenantChoice,
  linkWorkspace,
  verifiedEmail,
  type ExternalOrg,
  type SignInTenant,
  type WorkspaceLink,
  type TrustedSignIn,
  type VerifiedSignIn,
} from "./tenant-choice.ts";
import { answerPreflight, parseAllowedOrigins, prepareCors } from "./cors.ts";
import { open, seal, safeEqual } from "../../chassis/src/sealed.ts";
import {
  appSessionKey,
  deriveKey,
  openSession,
  openImpersonation,
  impersonationFor,
  openTmp,
  setCookie,
  sessionCookieHeaders,
  clearCookie,
  readCookie,
  withoutCookies,
  signedOutCookies,
  randomToken,
  sanitizeReturnTo,
  type SessionClaims,
  type ImpersonationClaims,
  type TmpClaims,
  sessionLifetime,
} from "./session.ts";
import {
  pkcePair,
  authorizeLocation,
  exchangeCode,
  fetchUserinfo,
  issuerUserinfo,
  resolvePrincipal,
  AdmissionRefusedError,
  verifyIdToken,
  type OidcConfig,
  type PrincipalRule,
  hostedDomainHint,
} from "./oidc.ts";
import { discoverOidc, type OidcDiscovery } from "./oidc-discovery.ts";
import {
  proxyToApp,
  proxyToUpstream,
  proxyToAppHost,
  relayUpgradeToAppHost,
  FORWARD_AGENT_API_HEADERS,
  FORWARD_APP_GIT_HEADERS,
  FORWARD_DEPLOYMENT_LAYER_HEADERS,
  FORWARD_BROKER_HEADERS,
  INTERNAL_HEADERS,
} from "./proxy.ts";
import { signedHeaders, withSourceAuthNonce } from "../../chassis/src/core-client.ts";
import { coreClaimStore, claimOnce, ClaimStoreUnavailableError } from "../../chassis/src/claims.ts";
import { coreEmailAdmission } from "../../chassis/src/external-members.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../../chassis/src/portal-identity.ts";
import { errChain, errMessage } from "../../chassis/src/errors.ts";
import { personalTokenOf } from "../../chassis/src/personal-token.ts";
import { escapeHtml } from "../../chassis/src/html-escape.ts";
import {
  json,
  sendBuffered,
  serveFavicon,
  readBody,
  PayloadTooLargeError,
  sameOriginRequest as sameOriginFor,
  originOf,
  isLoopbackUrl,
  isSecureOrLoopbackUrl,
  KEEP_ALIVE_TIMEOUT_MS,
  destroyIfRequestFailed,
  logUnansweredCloses,
} from "../../chassis/src/http.ts";
import {
  CORE_API_URL as CORE,
  CORE_ORG_ID as ORG,
  CORE_SIGNING_SECRET,
  PORTAL_IDENTITY_SECRET,
  nodeEnvIsProduction,
  isMissingOrPlaceholder,
} from "../../chassis/src/env.ts";
import { isAppGitRoute } from "../../chassis/src/app-git.ts";
import { createConnectorCallback } from "./connector-callback.ts";
import { matchPublicPassthrough } from "./public-passthrough.ts";

const PUBLIC_URL = (process.env.PUBLIC_WEB_URL ?? "http://localhost:8097").replace(/\/$/, "");
const SESSION_SECRET = process.env.PORTAL_SESSION_SECRET;
const { ttl: SESSION_TTL_S, max: SESSION_MAX_TTL_S } = sessionLifetime();
const SESSION_RENEW_AFTER_S = Math.floor(SESSION_TTL_S / 2);
const APPS_DOMAIN = process.env.PORTAL_APPS_DOMAIN || process.env.DEPLOY_APPS_DOMAIN || undefined;
const APPS_RESERVED_NAMES = new Set(
  (process.env.PORTAL_APPS_RESERVED_NAMES || process.env.DEPLOY_APPS_RESERVED_NAMES || "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean),
);
const COOKIE_DOMAIN = process.env.PORTAL_COOKIE_DOMAIN || undefined;
const STALE_COOKIE_DOMAIN =
  !COOKIE_DOMAIN && APPS_DOMAIN
    ? derivedCookieDomain(hostOf(process.env.PUBLIC_WEB_URL ?? ""), APPS_DOMAIN)
    : undefined;
const IS_PROD = nodeEnvIsProduction();
const SECURE_COOKIES = PUBLIC_URL.startsWith("https://");
const ORIGIN = originOf(PUBLIC_URL);
const API_ALLOWED_ORIGINS = parseAllowedOrigins(process.env.PORTAL_API_ALLOWED_ORIGINS);
const IOS_INSTALL_URL = iosInstallUrl(process.env.PORTAL_IOS_INSTALL_URL);
const LOCAL_AUTH_BYPASS_REQUESTED = process.env.PORTAL_LOCAL_AUTH_BYPASS === "1";
const LOCAL_AUTH_BYPASS = LOCAL_AUTH_BYPASS_REQUESTED && !IS_PROD && isLoopbackUrl(PUBLIC_URL);
const LOCAL_AUTH_PRINCIPAL = process.env.PORTAL_DEV_PRINCIPAL || process.env.USER || "dev-admin";
const NEUTRAL_ACCENT = "#4f46e5";
const surfaceConfigs = createSurfaceConfigs(NEUTRAL_ACCENT, async (tenant, sub) => {
  const path = withSourceAuthNonce("/v1/surface-config", CORE_SIGNING_SECRET);
  const r = await fetch(`${CORE}${path}`, {
    headers: { ...signedHeaders(CORE_SIGNING_SECRET, "GET", path), ...(sub ? portalIdentityHeaders(sub, tenant) : {}) },
    signal: AbortSignal.timeout(2_000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const body = (await r.json()) as {
    branding?: { accent?: unknown; selfLabel?: unknown };
    modelProviderConfigured?: unknown;
  };
  const selfLabel = typeof body.branding?.selfLabel === "string" ? body.branding.selfLabel : undefined;
  setBrandLabel(selfLabel);
  return {
    ...(typeof body.branding?.accent === "string" ? { accent: body.branding.accent } : {}),
    ...(selfLabel === undefined ? {} : { selfLabel }),
    ...(typeof body.modelProviderConfigured === "boolean"
      ? { modelProviderConfigured: body.modelProviderConfigured }
      : {}),
  };
});
setCardBrandSource(() => surfaceConfigs.selfLabel());

const IDP_ASSERTION = clientAssertionFrom(process.env, process.env.OIDC_ISSUER);

const OIDC: OidcConfig = {
  authEndpoint: process.env.OIDC_AUTH_ENDPOINT ?? "https://slack.com/openid/connect/authorize",
  tokenEndpoint: process.env.OIDC_TOKEN_ENDPOINT ?? "https://slack.com/api/openid.connect.token",
  userinfoEndpoint: process.env.OIDC_USERINFO_ENDPOINT ?? "https://slack.com/api/openid.connect.userInfo",
  clientId: process.env.OIDC_CLIENT_ID ?? "",
  clientSecret: process.env.OIDC_CLIENT_SECRET ?? "",
  assertion: IDP_ASSERTION && idpAssertionSigner(IDP_ASSERTION),
  scopes: process.env.OIDC_SCOPES ?? "openid profile email",
  redirectUri: `${PUBLIC_URL}/auth/callback`,
  issuer: process.env.OIDC_ISSUER ?? "https://slack.com",
  jwksUri: process.env.OIDC_JWKS_URI ?? "https://slack.com/openid/connect/keys",
  expectedTeamId: process.env.PORTAL_EXPECTED_TEAM_ID || undefined,
  prompt: process.env.OIDC_PROMPT || undefined,
  hostedDomain: hostedDomainHint(process.env.OIDC_ISSUER ?? "https://slack.com", process.env.OIDC_ALLOWED_EMAIL_DOMAIN),
};
let OIDC_JWKS_CONFIGURED = Boolean(process.env.OIDC_JWKS_URI?.trim());

const AUTH_BROKER_UPSTREAM = (process.env.AUTH_BROKER_UPSTREAM ?? "").replace(/\/$/, "");
const AUTH_BROKER_PREFIX = (process.env.AUTH_BROKER_PREFIX ?? "/idp").replace(/\/$/, "");
const BROKER_PUBLIC_ROUTES: ReadonlyArray<{ method: string; path: string }> = [
  { method: "GET", path: "/authorize" },
  { method: "POST", path: "/authorize" },
  { method: "GET", path: "/verify" },
  { method: "POST", path: "/verify" },
];

export function brokerRouteFor(method: string, pathname: string): string | null {
  if (!AUTH_BROKER_UPSTREAM || !AUTH_BROKER_PREFIX || !pathname.startsWith(`${AUTH_BROKER_PREFIX}/`)) return null;
  const rest = pathname.slice(AUTH_BROKER_PREFIX.length);
  return BROKER_PUBLIC_ROUTES.some((route) => route.method === method && route.path === rest) ? rest : null;
}

const XFF_TRUSTED_HOPS = Math.max(0, Math.trunc(Number(process.env.PORTAL_XFF_TRUSTED_HOPS ?? 0)) || 0);
const ON_FLY = Boolean(process.env.FLY_APP_NAME?.trim());

export function clientIpOf(req: IncomingMessage): string {
  const socket = req.socket.remoteAddress || "unknown";
  if (ON_FLY) {
    const fly = req.headers["fly-client-ip"];
    return typeof fly === "string" && fly.trim() ? fly.trim() : socket;
  }
  if (XFF_TRUSTED_HOPS === 0) return socket;
  const forwarded = req.headers["x-forwarded-for"];
  const hops = (typeof forwarded === "string" ? forwarded : "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops[hops.length - XFF_TRUSTED_HOPS] ?? socket;
}

const PRINCIPAL_RULE: PrincipalRule = {
  requireCoreAdmission: Boolean(AUTH_BROKER_UPSTREAM),
  claim: (process.env.OIDC_PRINCIPAL_CLAIM ?? "email") as PrincipalRule["claim"],
  allowedEmailDomain: process.env.OIDC_ALLOWED_EMAIL_DOMAIN || undefined,
  allowedEmails: process.env.OIDC_ALLOWED_EMAILS?.split(",")
    .map((email) => email.trim())
    .filter(Boolean),
};

const DEV_SECRET = "dev-only-insecure-portal-session-secret";
const sessionKey = deriveKey(SESSION_SECRET ?? DEV_SECRET, "portal.session.v1");
const tmpKey = deriveKey(SESSION_SECRET ?? DEV_SECRET, "portal.tmp.v1");
const logoutHintKey = deriveKey(SESSION_SECRET ?? DEV_SECRET, "portal.logout-hint.v1");
const impersonateKey = deriveKey(SESSION_SECRET ?? DEV_SECRET, "portal.impersonate.v1");
const trustedOidc = trustedEntryConfig(process.env, PUBLIC_URL);
const companyTenant: CompanyTenantLookup | undefined = trustedOidc
  ? (company, principal, email) =>
      coreCompanyTenant(CORE, CORE_SIGNING_SECRET, {
        issuer: trustedOidc.issuer,
        org: company,
        principal,
        ...(email ? { email } : {}),
      })
  : undefined;
const companyInstall = createCompanyInstall({
  publicUrl: PUBLIC_URL,
  origin: ORIGIN,
  org: ORG,
  sessionMaxTtlS: SESSION_MAX_TTL_S,
  companyTenant,
  sendHtml: (res, status, html) => sendHtml(res, status, html),
  signInErrorHtml,
  noCompanyHtml,
});
const trustedSubjectPrefix = trustedOidc
  ? `oidc:${createHash("sha256").update(trustedOidc.issuer).digest("hex")}:`
  : undefined;
const trustedSignInLabel = trustedOidc ? process.env.PORTAL_TRUSTED_OIDC_LABEL?.trim() || undefined : undefined;
const trustedAssertions = Boolean(
  trustedOidc &&
  CORE_SIGNING_SECRET &&
  PORTAL_IDENTITY_SECRET &&
  PORTAL_IDENTITY_SECRET.length >= 32 &&
  PORTAL_IDENTITY_SECRET !== CORE_SIGNING_SECRET,
);
const trustedAdminEnabled = process.env.PORTAL_TRUSTED_OIDC_ADMIN === "1";
if (trustedAdminEnabled && !trustedAssertions)
  throw new Error("Trusted administrator provisioning requires trusted OIDC and a distinct portal identity secret");
const claimTrusted = (key: string, expiresAt: number) =>
  claimOnce(coreClaimStore(CORE, CORE_SIGNING_SECRET, "portal"), key, expiresAt);
const trustedEntry = trustedOidc ? createTrustedEntry(trustedOidc, SESSION_SECRET ?? DEV_SECRET, claimTrusted) : null;
const IMPERSONATE_TTL_S = Number(process.env.PORTAL_IMPERSONATE_TTL_S ?? 3600);
const appHandoff = createAppHandoff({
  publicUrl: PUBLIC_URL,
  lookup: coreAppHostTenant(CORE, CORE_SIGNING_SECRET),
  handoffKey: deriveKey(SESSION_SECRET ?? DEV_SECRET, "portal.handoff.v1"),
  claim: (jti) => claimTrusted(`handoff:${jti}`, Date.now() + 120_000),
  session: (req) => currentSession(req),
  signOut: (res) => setSession(res, signedOutCookies(SECURE_COOKIES, COOKIE_DOMAIN, STALE_COOKIE_DOMAIN)),
  signInApp: (res, who) => setAuthenticatedSession(res, who.sub, who.name, true, who.t, who.host),
  page: (res, status, html) => sendHtml(res, status, html),
  errorHtml: signInErrorHtml,
});

const TMP_TTL_S = 3600;
const TENANT_CHOICE_TTL_S = 600;
const DESKTOP_CONFIRM_TTL_S = 600;
const LOCAL_LOGOUT_COOKIE = "portal_local_logout";
let endSessionEndpoint = process.env.OIDC_END_SESSION_ENDPOINT?.trim() || "";

async function applyOidcDiscovery(): Promise<void> {
  if (isSlackIssuer(OIDC.issuer)) return;
  let found: OidcDiscovery | null = null;
  for (let attempt = 1; attempt <= DISCOVERY_ATTEMPTS && !found; attempt++) {
    try {
      found = await discoverOidc(OIDC.issuer);
    } catch (e) {
      console.warn(
        `[portal] OIDC discovery for ${OIDC.issuer} failed (attempt ${attempt}/${DISCOVERY_ATTEMPTS}): ${errMessage(e, "unknown")}`,
      );
      if (attempt < DISCOVERY_ATTEMPTS) await sleep(DISCOVERY_RETRY_MS);
    }
  }
  if (!found) return;
  const fill = (key: "authEndpoint" | "tokenEndpoint" | "userinfoEndpoint" | "jwksUri", env: string): void => {
    if (process.env[env]?.trim() || !found[key]) return;
    OIDC[key] = found[key];
    if (key === "jwksUri") OIDC_JWKS_CONFIGURED = true;
  };
  fill("authEndpoint", "OIDC_AUTH_ENDPOINT");
  fill("tokenEndpoint", "OIDC_TOKEN_ENDPOINT");
  fill("userinfoEndpoint", "OIDC_USERINFO_ENDPOINT");
  fill("jwksUri", "OIDC_JWKS_URI");
  if (found.parEndpoint) OIDC.parEndpoint = found.parEndpoint;
  if (found.dpop) OIDC.dpop = true;
  if (!endSessionEndpoint && found.endSessionEndpoint) endSessionEndpoint = found.endSessionEndpoint;
}
const CORE_CALL_TIMEOUT_MS = 5_000;

function reportAuth(
  req: IncomingMessage,
  event: "sign_in" | "sign_out" | "sign_in_denied",
  principalId: string,
  detail?: string,
): void {
  const path = withSourceAuthNonce("/v1/auth-audit", CORE_SIGNING_SECRET);
  const rawBody = JSON.stringify({
    event,
    principalId,
    issuer: OIDC.issuer,
    ip: clientIpOf(req),
    ...(detail ? { detail } : {}),
  });
  const who = `${event} (${principalId || "unknown"})`;
  void fetch(`${CORE}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...signedHeaders(CORE_SIGNING_SECRET, "POST", path, rawBody),
    },
    body: rawBody,
    signal: AbortSignal.timeout(CORE_CALL_TIMEOUT_MS),
  })
    .then((r) => {
      if (!r.ok) console.warn(`[portal] auth audit for ${who} was refused by core: ${r.status}`);
    })
    .catch((e: unknown) => {
      console.warn(`[portal] auth audit for ${who} failed: ${errMessage(e, "unknown")}`);
    });
}

const DISCOVERY_ATTEMPTS = 3;
const DISCOVERY_RETRY_MS = 1_000;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const LOGOUT_HINT_COOKIE = "portal_logout_hint";
const LOGOUT_HINT_MAX_BYTES = 3072;

function rememberLogoutHint(idToken: string | null): string[] {
  if (!idToken) return [clearCookie(LOGOUT_HINT_COOKIE, "/auth", SECURE_COOKIES)];
  const sealed = seal({ idt: idToken }, logoutHintKey);
  if (Buffer.byteLength(sealed, "utf8") > LOGOUT_HINT_MAX_BYTES) {
    console.warn(`[portal] id_token is ${Buffer.byteLength(sealed, "utf8")} bytes — signing out without id_token_hint`);
    return [clearCookie(LOGOUT_HINT_COOKIE, "/auth", SECURE_COOKIES)];
  }
  return [setCookie(LOGOUT_HINT_COOKIE, sealed, { path: "/auth", maxAge: SESSION_MAX_TTL_S, secure: SECURE_COOKIES })];
}

function logoutHint(req: IncomingMessage): string {
  const opened = open(readCookie(req.headers.cookie, LOGOUT_HINT_COOKIE), logoutHintKey);
  return typeof opened?.idt === "string" ? opened.idt : "";
}

function providerLogoutUrl(hint: string): string | null {
  if (!endSessionEndpoint) return null;
  try {
    const url = new URL(endSessionEndpoint);
    url.searchParams.set("client_id", OIDC.clientId);
    url.searchParams.set("post_logout_redirect_uri", `${PUBLIC_URL}/`);
    if (hint) url.searchParams.set("id_token_hint", hint);
    return url.toString();
  } catch {
    return null;
  }
}

function jsonObjectOf(text: string | undefined): { value: object } | { problem: string } | null {
  if (!text?.trim()) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { problem: `${errMessage(error)} (${text.length} characters read)` };
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) return { value };
  const kind = Array.isArray(value) ? "an array" : (value === null && "null") || typeof value;
  return { problem: `parsed as ${kind}, not an object (${text.length} characters read)` };
}
const CONSUMED_STATES_MAX = 10_000;
export const consumedStates = new LRUCache<string, number>({ max: CONSUMED_STATES_MAX, ttl: 2 * TMP_TTL_S * 1000 });
export function consumeState(state: string): boolean {
  const now = Date.now();
  const existing = consumedStates.get(state);
  if (existing !== undefined && existing > now) return false;
  consumedStates.set(state, now + TMP_TTL_S * 1000);
  return true;
}

const ADMIN_TTL_MS = 60_000;
const ADMIN_PROBE_TIMEOUT_MS = 6_500;
const ADMIN_PROBE_ATTEMPTS = 2;
const ADMIN_PROBE_RETRY_DELAY_MS = 250;
type AdminProbeRole = "org_admin" | "owner" | "none";
const adminCache = new LRUCache<string, Map<string, AdminProbeRole>>({ max: 10_000, ttl: ADMIN_TTL_MS });

function portalIdentityHeaders(sub: string, t?: string): Record<string, string> {
  return PORTAL_IDENTITY_SECRET
    ? {
        [PORTAL_IDENTITY_HEADER]: mintPortalIdentity(
          { p: sub, ...(t ? { t } : {}), exp: Date.now() + 60_000 },
          PORTAL_IDENTITY_SECRET,
        ),
      }
    : {};
}

async function adminProbeAttempt(sub: string, tenant?: string): Promise<AdminProbeRole | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ADMIN_PROBE_TIMEOUT_MS);
  try {
    const path = withSourceAuthNonce("/v1/admin/whoami", CORE_SIGNING_SECRET);
    const headers = {
      ...signedHeaders(CORE_SIGNING_SECRET, "GET", path),
      "x-admin-actor": `${sub}@${ORG}`,
      ...portalIdentityHeaders(sub, tenant),
    };
    const r = await fetch(`${CORE}${path}`, { headers, signal: ctrl.signal });
    if (!r.ok) {
      console.warn(`[portal] admin probe returned HTTP ${r.status}`);
      return null;
    }
    const j = (await r.json()) as { isAdmin?: unknown; role?: unknown };
    if (typeof j.isAdmin !== "boolean") {
      console.warn("[portal] admin probe returned an invalid admin status");
      return null;
    }
    if (!j.isAdmin) return "none";
    return j.role === "owner" ? "owner" : "org_admin";
  } catch (error) {
    console.warn(`[portal] admin probe failed: ${errMessage(error)}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function adminRoleOf(sub: string, tenant?: string): Promise<AdminProbeRole> {
  const hit = adminCache.get(sub)?.get(tenant ?? "");
  if (hit !== undefined) return hit;
  for (let attempt = 0; attempt < ADMIN_PROBE_ATTEMPTS; attempt++) {
    const role = await adminProbeAttempt(sub, tenant);
    if (role === null) {
      if (attempt + 1 < ADMIN_PROBE_ATTEMPTS)
        await new Promise((resolve) => setTimeout(resolve, ADMIN_PROBE_RETRY_DELAY_MS));
      continue;
    }
    const known = adminCache.get(sub);
    if (known) known.set(tenant ?? "", role);
    else adminCache.set(sub, new Map([[tenant ?? "", role]]));
    return role;
  }
  return "none";
}

async function isOrgAdmin(sub: string, tenant?: string): Promise<boolean> {
  return (await adminRoleOf(sub, tenant)) === "org_admin";
}

const CANONICAL_TIMEOUT_MS = 4_000;

const canonicalPrincipal = createCanonicalResolver(async (sub, tenant) => {
  const path = withSourceAuthNonce(`/v1/principals/${encodeURIComponent(sub)}/canonical`, CORE_SIGNING_SECRET);
  const r = await fetch(`${CORE}${path}`, {
    headers: { ...signedHeaders(CORE_SIGNING_SECRET, "GET", path), ...portalIdentityHeaders(sub, tenant) },
    signal: AbortSignal.timeout(CANONICAL_TIMEOUT_MS),
  });
  if ([401, 403, 404].includes(r.status)) throw new IdentityRejected(`HTTP ${r.status}`);
  if (!r.ok) {
    console.warn(`[portal] canonical principal lookup returned HTTP ${r.status}`);
    return null;
  }
  const body = (await r.json()) as { canonicalId?: unknown; displayName?: unknown; storedName?: unknown };
  const id = typeof body.canonicalId === "string" && body.canonicalId ? body.canonicalId : sub;
  const label = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 200) : "";
  const name = label || (id !== sub && id.includes("@") ? id : "");
  const stored = typeof body.storedName === "string" && body.storedName.trim() !== "";
  return { id, ...(name ? { name } : {}), ...(stored ? { stored: true as const } : {}) };
});

const signedInNames = createSignedInNames({
  core: CORE,
  signingSecret: CORE_SIGNING_SECRET,
  identityHeaders: portalIdentityHeaders,
  timeoutMs: CANONICAL_TIMEOUT_MS,
});

function identityUnavailable(req: IncomingMessage, res: ServerResponse): void {
  if (wantsHtml(req))
    return sendHtml(
      res,
      503,
      connectPage({ title: "Service unavailable", body: "Could not confirm your identity. Try again in a moment." }),
    );
  json(res, 503, { error: "identity_unavailable", message: "could not confirm your identity, try again in a moment" });
}

const PAGE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

function sendHtml(res: ServerResponse, status: number, html: string, csp = PAGE_CSP): void {
  sendBuffered(
    res,
    status,
    {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": csp,
      "cross-origin-opener-policy": "same-origin",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
    html,
  );
}

function isTopLevelNavigation(req: IncomingMessage): boolean {
  return req.headers["sec-fetch-dest"] === "document" && req.headers["sec-fetch-mode"] === "navigate";
}

const sameOriginRequest = (req: IncomingMessage) => sameOriginFor(req, ORIGIN);

function wantsHtml(req: IncomingMessage): boolean {
  const accept = req.headers.accept;
  return typeof accept === "string" && accept.includes("text/html");
}

function hostOf(raw: string): string {
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function derivedCookieDomain(portalHost: string, appsDomain: string): string | undefined {
  const host = portalHost.toLowerCase();
  return host.includes(".") && appsDomain.toLowerCase().endsWith(`.${host}`) ? host : undefined;
}

export function hostIsWithinDomain(host: string, domain: string): boolean {
  const h = host.toLowerCase();
  const d = domain.toLowerCase().replace(/^\./, "");
  return !!h && !!d && (h === d || h.endsWith(`.${d}`));
}

const PRIVATE_NETWORKS = new BlockList();
for (const [network, prefix] of [
  ["127.0.0.0", 8],
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
] as const)
  PRIVATE_NETWORKS.addSubnet(network, prefix, "ipv4");
PRIVATE_NETWORKS.addAddress("::1", "ipv6");
PRIVATE_NETWORKS.addSubnet("fc00::", 7, "ipv6");

export function isPrivateNetworkUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".internal") || host.endsWith(".flycast") || host.endsWith(".local")) return true;
  const family = isIP(host);
  return family !== 0 && PRIVATE_NETWORKS.check(host, family === 4 ? "ipv4" : "ipv6");
}

export function isLoopbackAddress(address: string | null | undefined): boolean {
  if (!address) return false;
  const normalized = address.toLowerCase();
  return (
    normalized === "::1" ||
    normalized === "0:0:0:0:0:0:0:1" ||
    normalized.startsWith("::ffff:127.") ||
    normalized.startsWith("127.")
  );
}

function localDevSession(req: IncomingMessage, nowMs = Date.now(), ignoreLogout = false): SessionClaims | null {
  if (!LOCAL_AUTH_BYPASS) return null;
  if (!isLoopbackAddress(req.socket.remoteAddress)) return null;
  if (!ignoreLogout && readCookie(req.headers.cookie, LOCAL_LOGOUT_COOKIE) === "1") return null;
  const now = Math.floor(nowMs / 1000);
  return { k: "session", sub: LOCAL_AUTH_PRINCIPAL, org: ORG, iat: now, exp: now + SESSION_TTL_S };
}

function currentSession(req: IncomingMessage): SessionClaims | null {
  return storedSession(req) ?? localDevSession(req);
}

function storedSession(req: IncomingMessage): SessionClaims | null {
  return openSession(readCookie(req.headers.cookie, "portal_session"), sessionKey, Date.now(), ORG, SESSION_MAX_TTL_S);
}

async function linkIdentity(
  req: IncomingMessage,
  session: SessionClaims,
  link: WorkspaceLink,
): Promise<Record<string, string> | null> {
  const signedIn = currentSession(req) ?? session;
  const workspace = await linkWorkspace(CORE, CORE_SIGNING_SECRET, link, signedIn);
  if (workspace === null) return null;
  return workspace ? portalIdentityHeaders(signedIn.sub, workspace) : portalIdentityHeaders(session.sub, session.t);
}

const connectorCallback = createConnectorCallback({
  core: CORE,
  signingSecret: CORE_SIGNING_SECRET,
  impersonating: (req, session) => impersonationFor(session, req.headers.cookie, impersonateKey, Date.now()) !== null,
  identity: async (req, session, link) =>
    link ? linkIdentity(req, session, link) : portalIdentityHeaders(session.sub, session.t),
  page: (res, status, html) => sendHtml(res, status, html),
});

async function handleConsentRedeem(
  req: IncomingMessage,
  res: ServerResponse,
  o: { link: string; corePath: string; session: SessionClaims },
): Promise<void> {
  const lang = htmlLang(req.headers["accept-language"]);
  const t = translatorFor(req.headers["accept-language"]);
  const path = withSourceAuthNonce(o.corePath, CORE_SIGNING_SECRET);
  let data: { status?: string; authorizeUrl?: string; provider?: string; clickerConnected?: boolean };
  try {
    const identity = await linkIdentity(req, o.session, { kind: "consent_link", id: o.link });
    if (!identity)
      return sendHtml(
        res,
        403,
        connectPage({ lang, title: t(OTHER_WORKSPACE.title), body: t(OTHER_WORKSPACE.body), icon: LOCK_ICON }),
      );
    const r = await fetch(`${CORE}${path}`, {
      headers: { ...signedHeaders(CORE_SIGNING_SECRET, "GET", path), ...identity },
    });
    data = (await r.json().catch(() => ({}))) as typeof data;
  } catch (error) {
    console.warn(`[portal] connect link redeem failed: ${errMessage(error)}`);
    return sendHtml(
      res,
      502,
      connectErrorHtml(t, lang, t("We couldn't reach the connection service. Please try the link again in a moment.")),
    );
  }
  switch (data.status) {
    case "authorize":
      if (!data.authorizeUrl)
        return sendHtml(
          res,
          502,
          connectErrorHtml(t, lang, t("The connection service returned an unexpected response.")),
        );
      res.writeHead(302, { location: data.authorizeUrl, "cache-control": "no-store" });
      return void res.end();
    case "wrong_recipient":
      return sendHtml(
        res,
        200,
        connectWrongRecipientHtml(t, lang, {
          provider: data.provider ?? "",
          alreadyConnected: !!data.clickerConnected,
        }),
      );
    case "expired":
      return sendHtml(
        res,
        200,
        connectErrorHtml(t, lang, t("This connect link has expired. Ask the agent for a fresh one.")),
      );
    default:
      return sendHtml(
        res,
        200,
        connectErrorHtml(
          t,
          lang,
          t("This connect link is invalid or was already used. Ask the agent for a fresh one."),
        ),
      );
  }
}

async function handleSecretDrop(
  req: IncomingMessage,
  res: ServerResponse,
  o: { method: string; drop: string; corePath: string; session: SessionClaims },
): Promise<void> {
  const dropT = translatorFor(req.headers["accept-language"]);
  const isPost = o.method === "POST";
  let rawBody = "";
  if (isPost) {
    try {
      rawBody = await readBody(req, 64 * 1024);
    } catch (error) {
      if (!(error instanceof PayloadTooLargeError)) throw error;
      return json(res, 413, { error: "too_large", message: "that value is too large" });
    }
  }
  const path = withSourceAuthNonce(o.corePath, CORE_SIGNING_SECRET);
  const language =
    typeof req.headers["accept-language"] === "string" ? { "accept-language": req.headers["accept-language"] } : {};
  let r: Response;
  try {
    const identity = await linkIdentity(req, o.session, { kind: "secret_drop", id: o.drop });
    if (!identity) {
      if (isPost)
        return json(res, 403, {
          error: "other_workspace",
          message: dropT("{title}. {body}", { title: dropT(OTHER_WORKSPACE.title), body: dropT(OTHER_WORKSPACE.body) }),
        });
      return sendHtml(
        res,
        403,
        connectPage({
          lang: htmlLang(req.headers["accept-language"]),
          title: dropT(OTHER_WORKSPACE.title),
          body: dropT(OTHER_WORKSPACE.body),
          icon: LOCK_ICON,
        }),
      );
    }
    r = await fetch(`${CORE}${path}`, {
      method: isPost ? "POST" : "GET",
      headers: {
        ...signedHeaders(CORE_SIGNING_SECRET, isPost ? "POST" : "GET", path, rawBody),
        ...language,
        ...identity,
      },
      ...(isPost ? { body: rawBody } : {}),
    });
  } catch (error) {
    console.warn(`[portal] secret drop ${isPost ? "submit" : "form"} failed: ${errMessage(error)}`);
    if (isPost)
      return json(res, 502, {
        error: "unreachable",
        message: "couldn't reach the credential service, try again in a moment",
      });
    return sendHtml(
      res,
      502,
      connectPage({
        lang: htmlLang(req.headers["accept-language"]),
        title: dropT("Service unavailable"),
        body: dropT("Try the link again in a moment."),
      }),
    );
  }
  const bodyText = await r.text();
  const ct = r.headers.get("content-type") ?? (isPost ? "application/json" : "text/html; charset=utf-8");
  const csp = r.headers.get("content-security-policy");
  const coop = r.headers.get("cross-origin-opener-policy");
  res.writeHead(r.status, {
    "content-type": ct,
    "cache-control": "no-store",
    ...(csp ? { "content-security-policy": csp } : {}),
    ...(coop ? { "cross-origin-opener-policy": coop } : {}),
  });
  return void res.end(bodyText);
}

async function handleSelfConnect(
  req: IncomingMessage,
  res: ServerResponse,
  o: { provider: string; session: SessionClaims; returnTo?: string },
): Promise<void> {
  const lang = htmlLang(req.headers["accept-language"]);
  const t = translatorFor(req.headers["accept-language"]);
  const redirectUri = `${PUBLIC_URL}/v1/connectors/oauth/${encodeURIComponent(o.provider)}/callback`;
  const qs = new URLSearchParams({
    principalId: o.session.sub,
    redirectUri,
    ...(o.returnTo ? { returnTo: o.returnTo } : {}),
  });
  const path = withSourceAuthNonce(
    `/v1/connectors/oauth/${encodeURIComponent(o.provider)}/start?${qs.toString()}`,
    CORE_SIGNING_SECRET,
  );
  try {
    const r = await fetch(`${CORE}${path}`, {
      headers: {
        ...signedHeaders(CORE_SIGNING_SECRET, "GET", path),
        ...portalIdentityHeaders(o.session.sub, o.session.t),
      },
    });
    const data = (await r.json().catch(() => ({}))) as { authorizeUrl?: string; message?: string };
    if (!r.ok) console.warn(`[portal] self-connect start returned HTTP ${r.status}: ${data.message ?? "no message"}`);
    if (data.authorizeUrl) {
      res.writeHead(302, { location: data.authorizeUrl, "cache-control": "no-store" });
      return void res.end();
    }
    return sendHtml(
      res,
      200,
      connectErrorHtml(t, lang, data.message ?? t("We couldn't start the connection. This app may not be configured.")),
    );
  } catch (error) {
    console.warn(`[portal] self-connect start failed: ${errMessage(error)}`);
    return sendHtml(
      res,
      502,
      connectErrorHtml(t, lang, t("We couldn't reach the connection service. Please try again in a moment.")),
    );
  }
}

async function coreImpersonate(
  action: "start" | "stop",
  admin: string,
  target: string,
  tenant?: string,
): Promise<{ ok: boolean; status: number; displayName?: string; message?: string }> {
  const path = withSourceAuthNonce(`/v1/admin/impersonate${action === "stop" ? "/stop" : ""}`, CORE_SIGNING_SECRET);
  const body = JSON.stringify({ target });
  const headers = {
    ...signedHeaders(CORE_SIGNING_SECRET, "POST", path, body),
    "x-admin-actor": `${admin}@${ORG}`,
    ...portalIdentityHeaders(admin, tenant),
  };
  try {
    const r = await fetch(`${CORE}${path}`, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(CORE_CALL_TIMEOUT_MS),
    });
    const j = (await r.json().catch(() => ({}))) as { displayName?: string; message?: string };
    return { ok: r.ok, status: r.status, displayName: j.displayName, message: j.message };
  } catch (e) {
    return { ok: false, status: 502, message: errMessage(e) };
  }
}

function hasAgentCapability(req: IncomingMessage): boolean {
  const value = req.headers["x-agent-capability"];
  return typeof value === "string" && value.trim().length > 0;
}

function isSourceSignedPassthrough(method: string, pathname: string): boolean {
  if (pathname === "/v1/deployment-layer") return method === "GET" || method === "PUT";
  return method === "POST" && pathname === "/v1/egress-audit";
}

function loginProviderCookie(sub: string): string[] {
  if (!trustedOidc || !trustedSignInLabel) return [];
  const issuerHash = createHash("sha256").update(trustedOidc.issuer).digest("hex");
  return [
    sub.startsWith(`oidc:${issuerHash}:`)
      ? setCookie("portal_login_provider", issuerHash, {
          path: "/",
          maxAge: 365 * 24 * 60 * 60,
          secure: SECURE_COOKIES,
        })
      : clearCookie("portal_login_provider", "/", SECURE_COOKIES),
  ];
}

function sessionCookieSet(value: string, sub: string, domainWide = true): string[] {
  const attrs = {
    path: "/",
    maxAge: SESSION_TTL_S,
    secure: SECURE_COOKIES,
    ...(COOKIE_DOMAIN && domainWide ? { domain: COOKIE_DOMAIN } : {}),
  };
  return [...sessionCookieHeaders(value, attrs, STALE_COOKIE_DOMAIN), ...loginProviderCookie(sub)];
}

function setSession(res: ServerResponse, headers: string[]): void {
  const earlier = res.getHeader("set-cookie");
  const prior = earlier ? [earlier].flat().map(String) : [];
  res.setHeader("set-cookie", [...prior, ...headers]);
}

function renewSessionCookie(req: IncomingMessage, res: ServerResponse): SessionClaims | null {
  const session = storedSession(req);
  if (!session) return null;
  if (session.appOnly) return session;
  const now = Math.floor(Date.now() / 1000);
  if (now - session.iat < SESSION_RENEW_AFTER_S) return session;
  const authenticatedAt = session.auth ?? session.iat;
  const renewed: SessionClaims = {
    ...session,
    auth: authenticatedAt,
    iat: now,
    exp: Math.min(now + SESSION_TTL_S, authenticatedAt + SESSION_MAX_TTL_S),
  };
  setSession(res, sessionCookieSet(seal(renewed, sessionKey), renewed.sub));
  return renewed;
}

export interface CoreHandoff {
  serves(method: string, pathname: string, signedInOnly?: boolean): boolean;
  handle(req: IncomingMessage, res: ServerResponse): void;
  shell(req: IncomingMessage, res: ServerResponse): Promise<void>;
}

let core: CoreHandoff | undefined;

const server = createServer((req, res) => {
  const startedAt = performance.now();
  let errorLogged = false;
  res.once("finish", () => {
    if (res.statusCode >= 500 && !errorLogged)
      console.error(
        "[portal] %d %s response (%d ms)",
        res.statusCode,
        METHODS.includes(req.method ?? "") ? req.method : "?",
        Math.round(performance.now() - startedAt),
      );
  });
  void withRequestContext("portal", req, res, () => handle(req, res)).catch((err: unknown) => {
    if (destroyIfRequestFailed(req, res, err)) return;
    errorLogged = true;
    reportBackendError(err);
    console.error("[portal] 500 %s %s: %s", req.method ?? "?", (req.url ?? "?").split("?")[0], String(err));
    if (!res.headersSent) json(res, 500, { error: "internal_error" });
    else res.end();
  });
});

function appLabelOf(host: string | undefined): string | null {
  if (!APPS_DOMAIN) return null;
  const requestHost = (host ?? "").toLowerCase().split(":")[0]!;
  const apps = APPS_DOMAIN.toLowerCase();
  if (requestHost === hostOf(PUBLIC_URL)) return null;
  if (requestHost === apps) return "";
  return requestHost.endsWith(`.${apps}`) ? requestHost.slice(0, -apps.length - 1) : null;
}

server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
  socket.on("error", () => socket.destroy());
  const res = responseOnSocket(req, socket);
  if (!res) return void socket.destroy();
  const label = appLabelOf(req.headers.host);
  if (label !== null && isDnsLabel(label) && !APPS_RESERVED_NAMES.has(label) && isWebSocketUpgrade(req))
    return relayUpgradeToAppHost(req, res, { socket, head }, CORE, clientIpOf(req));
  void withRequestContext("portal", req, res, () => handle(req, res)).catch((error: unknown) =>
    failUpgrade(socket, "portal-websocket", error),
  );
});

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const lang = htmlLang(req.headers["accept-language"]);
  const t = translatorFor(req.headers["accept-language"]);
  const method = req.method ?? "GET";
  const rawTarget = req.url ?? "/";
  const url = URL.parse(rawTarget, "http://portal.local");
  if (!url) return json(res, 400, { error: "bad_request", message: "malformed request target" });
  const pathname = url.pathname;

  res.setHeader("strict-transport-security", "max-age=63072000; includeSubDomains");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "DENY");

  if (req.headers["service-worker"] !== undefined || req.headers["sec-fetch-dest"] === "serviceworker") {
    return json(res, 403, { error: "forbidden" });
  }

  const appLabel = appLabelOf(req.headers.host);
  if (appLabel !== null) {
    if (!isDnsLabel(appLabel) || APPS_RESERVED_NAMES.has(appLabel)) return json(res, 404, { error: "not_found" });
    if (await appHandoff.redeem(req, res, url)) return;
    return proxyToAppHost(req, res, CORE, clientIpOf(req));
  }

  const crossOrigin = prepareCors(req, res, pathname, API_ALLOWED_ORIGINS.origins);
  if (crossOrigin && method === "OPTIONS") return answerPreflight(res);

  if (method === "GET" && pathname === "/ios")
    return sendHtml(
      res,
      200,
      iosLinkHtml(t, lang, ORIGIN, IOS_INSTALL_URL),
      `${PAGE_CSP}; script-src '${DESKTOP_LAUNCH_SCRIPT_HASH}'`,
    );

  const brokerPath = brokerRouteFor(method, pathname);
  const reauthentication =
    (method === "GET" &&
      ["/auth/login", "/auth/callback", "/auth/trusted/login", "/auth/trusted/callback"].includes(pathname)) ||
    (method === "POST" && pathname === "/auth/logout") ||
    brokerPath !== null;
  const appOnlySession = currentSession(req);
  if (appOnlySession?.appOnly && !reauthentication) {
    if (method === "GET" && wantsHtml(req)) return sendHtml(res, 403, appOnlyDeniedHtml(t, lang, appOnlySession.sub));
    return json(res, 403, { error: "app_only_session", message: "this sign-in only permits access to shared apps" });
  }

  const surfaceViewer = currentSession(req);
  void surfaceConfigs.refresh(surfaceViewer?.t, surfaceViewer?.sub);

  if (method === "GET" && pathname === CARD_SCENE_PATH) return serveCardScene(res);

  if (method === "GET" && (pathname === "/healthz" || pathname === "/readyz"))
    return proxyToUpstream(req, res, { baseUrl: CORE, path: pathname, search: "" }, ["accept"]);

  if (method === "GET" && (pathname === "/favicon.ico" || pathname === "/favicon.svg")) {
    return serveFavicon(
      res,
      {
        svg: process.env.PORTAL_FAVICON_SVG,
        emoji: process.env.PORTAL_FAVICON_EMOJI ?? "\u{1F3F4}\u{200D}\u2620\uFE0F",
      },
      "max-age=86400",
    );
  }

  if ((method === "GET" || method === "HEAD") && pathname === "/.well-known/apple-app-site-association") {
    const association = jsonObjectOf(process.env.PORTAL_APPLE_APP_SITE_ASSOCIATION);
    if (association && "value" in association) return json(res, 200, association.value);
  }

  if (pathname === "/auth/host" && method === "GET") return appHandoff.start(req, res, url);
  if (pathname === "/auth/login" && method === "GET") return authLogin(req, res, url);
  if (pathname === "/auth/callback" && method === "GET") return authCallback(req, res, url);
  if (pathname === "/auth/tenant" && method === "POST") return tenantChoice.choose(req, res);
  if (pathname === "/auth/tenant" && method === "GET") return tenantChoice.search(req, res, url);
  if (pathname.startsWith("/auth/trusted/") && method === "GET") return trustedAuth(req, res, url);
  if (pathname === "/auth/desktop" || pathname === "/auth/desktop/redeem") return desktopLogin(req, res, url);
  if (pathname === "/auth/invite") return inviteLogin(req, res);
  if (pathname === "/auth/admin-login") return adminLogin(req, res);
  if (pathname === "/auth/signed-out" && method === "GET") {
    if (currentSession(req))
      return sendHtml(
        res,
        409,
        connectPage({
          lang,
          title: t("Still signed in"),
          body: t("Use Sign out from the account menu to end this session."),
          action: `<a class="btn primary" href="/">${escapeHtml(t("Back to the portal"))}</a>`,
          icon: LOCK_ICON,
        }),
      );
    return sendHtml(
      res,
      200,
      connectPage({
        lang,
        title: t("Signed out"),
        body: t("You have signed out of this portal."),
        action: `<a class="btn primary" href="/auth/login">${escapeHtml(t("Sign in"))}</a>`,
        icon: LOCK_ICON,
      }),
    );
  }
  if (pathname === "/auth/logout" && method === "POST") {
    if (!sameOriginRequest(req)) return json(res, 403, { error: "forbidden" });
    if (AUTH_BROKER_UPSTREAM && url.searchParams.get("everywhere") === "1") {
      const session = currentSession(req);
      if (!session) return json(res, 401, { error: "sign in" });
      if (!PORTAL_IDENTITY_SECRET) return json(res, 503, { error: "not_configured" });
      const path = withSourceAuthNonce("/v1/auth/broker/sessions/revoke", CORE_SIGNING_SECRET);
      const body = JSON.stringify({ email: session.sub });
      try {
        const response = await fetch(`${CORE}${path}`, {
          method: "POST",
          headers: {
            ...signedHeaders(CORE_SIGNING_SECRET, "POST", path, body),
            ...portalIdentityHeaders(session.sub, session.t),
          },
          body,
          signal: AbortSignal.timeout(4_000),
        });
        if (!response.ok) return json(res, 503, { error: "revocation_failed" });
      } catch (error) {
        console.warn(`[portal] session revocation failed: ${errMessage(error)}`);
        return json(res, 503, { error: "revocation_failed" });
      }
    }
    const signedOutSession = currentSession(req);
    const leaving = openImpersonation(readCookie(req.headers.cookie, "portal_impersonate"), impersonateKey, Date.now());
    if (signedOutSession && leaving && leaving.actor === signedOutSession.sub) {
      const stopped = await coreImpersonate("stop", signedOutSession.sub, leaving.target, signedOutSession.t);
      if (!stopped.ok)
        console.error(
          `[portal] impersonation stop was not recorded by core: ${stopped.status} ${stopped.message ?? ""} actor=${signedOutSession.sub} target=${leaving.target}`,
        );
    }
    if (signedOutSession) reportAuth(req, "sign_out", signedOutSession.sub);
    const trustedSignOut = Boolean(trustedSubjectPrefix && signedOutSession?.sub.startsWith(trustedSubjectPrefix));
    const redirectTo = signedOutSession && (!AUTH_BROKER_UPSTREAM || trustedSignOut) ? "/auth/signed-out" : "/";
    setSession(res, [
      ...(signedOutSession ? loginProviderCookie(signedOutSession.sub) : []),
      ...signedOutCookies(SECURE_COOKIES, COOKIE_DOMAIN, STALE_COOKIE_DOMAIN),
      clearCookie("portal_oidc_tmp", "/auth", SECURE_COOKIES),
      clearCookie(LOGOUT_HINT_COOKIE, "/auth", SECURE_COOKIES),
      ...(AUTH_BROKER_UPSTREAM ? [clearCookie("qm_idp_session", AUTH_BROKER_PREFIX, true)] : []),
      ...(LOCAL_AUTH_BYPASS && isLoopbackAddress(req.socket.remoteAddress)
        ? [setCookie(LOCAL_LOGOUT_COOKIE, "1", { path: "/", maxAge: SESSION_TTL_S, secure: SECURE_COOKIES })]
        : []),
    ]);
    const providerLogout = providerLogoutUrl(logoutHint(req));
    if (wantsHtml(req)) {
      res.writeHead(303, { location: providerLogout ?? redirectTo, "cache-control": "no-store" });
      return void res.end();
    }
    return json(res, 200, { ok: true, redirectTo, ...(providerLogout ? { endSession: providerLogout } : {}) });
  }

  if (brokerPath) {
    if (method !== "GET" && !sameOriginRequest(req))
      return json(res, 403, { error: "forbidden", message: "cross-origin request refused" });
    return proxyToUpstream(
      req,
      res,
      { baseUrl: AUTH_BROKER_UPSTREAM, path: brokerPath, search: url.search, forwardCookies: true },
      FORWARD_BROKER_HEADERS,
      {
        "x-qm-client-ip": clientIpOf(req),
        cookie: (req.headers.cookie ?? "")
          .split(";")
          .map((part) => part.trim())
          .filter((part) => /^qm_idp_session=[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/.test(part))
          .join("; "),
      },
    );
  }

  const cookieSession = renewSessionCookie(req, res);
  let session = cookieSession ?? currentSession(req);
  if (session && !cookieSession) setSession(res, sessionCookieSet(seal(session, sessionKey), session.sub));
  let staleSession: SessionClaims | null = null;
  if (session && (!pathname.startsWith("/auth/") || pathname.startsWith("/auth/impersonate"))) {
    const canonical = await canonicalPrincipal(session.sub, session.t);
    if (canonical instanceof IdentityRejected) {
      console.warn(`[portal] core no longer recognises this session; signing it out: ${canonical.message}`);
      for (const cookie of signedOutCookies(SECURE_COOKIES, COOKIE_DOMAIN, STALE_COOKIE_DOMAIN))
        res.appendHeader("set-cookie", cookie);
      req.headers.cookie = withoutCookies(req.headers.cookie, new Set(["portal_session", "portal_impersonate"]));
      session = null;
    } else if (!canonical) return identityUnavailable(req, res);
    else {
      if (session.name && !canonical.stored && !canonical.stale)
        signedInNames.backfill(session.sub, session.name, session.t);
      const known = {
        ...session,
        sub: canonical.id,
        ...(!session.name && canonical.name ? { name: canonical.name } : {}),
      };
      if (canonical.stale) staleSession = known;
      session = canonical.stale ? null : known;
    }
  }

  if (pathname === "/auth/impersonate" && method === "POST") {
    if (!session) return staleSession ? identityUnavailable(req, res) : json(res, 401, { error: "sign in" });
    if (!sameOriginRequest(req)) return json(res, 403, { error: "forbidden", message: "cross-origin request refused" });
    if (!(await isOrgAdmin(session.sub, session.t)))
      return json(res, 403, { error: "forbidden", message: "admin access required" });
    const target = (url.searchParams.get("target") ?? "").trim();
    if (!target) return json(res, 400, { error: "bad_request", message: "target required" });
    const targetCanonical = await canonicalPrincipal(target, session.t);
    if (
      target === session.sub ||
      (targetCanonical && !(targetCanonical instanceof IdentityRejected) && targetCanonical.id === session.sub)
    )
      return json(res, 400, { error: "bad_request", message: "cannot impersonate yourself" });
    const result = await coreImpersonate("start", session.sub, target, session.t);
    if (!result.ok) {
      const status = result.status === 403 || result.status === 400 ? result.status : 502;
      return json(res, status, {
        error: "impersonate_failed",
        message: result.message ?? "core refused impersonation",
      });
    }
    const now = Math.floor(Date.now() / 1000);
    const imp: ImpersonationClaims = {
      k: "impersonate",
      actor: session.sub,
      target,
      org: session.org,
      iat: now,
      exp: now + IMPERSONATE_TTL_S,
    };
    setSession(res, [
      setCookie("portal_impersonate", seal(imp, impersonateKey), {
        path: "/",
        maxAge: IMPERSONATE_TTL_S,
        secure: SECURE_COOKIES,
      }),
    ]);
    return json(res, 200, { ok: true, target, displayName: result.displayName ?? target });
  }

  if (pathname === "/auth/impersonate/stop" && method === "POST") {
    if (!sameOriginRequest(req)) return json(res, 403, { error: "forbidden", message: "cross-origin request refused" });
    const imp = openImpersonation(readCookie(req.headers.cookie, "portal_impersonate"), impersonateKey, Date.now());
    setSession(res, [clearCookie("portal_impersonate", "/", SECURE_COOKIES)]);
    const actor = session ?? staleSession;
    if (actor && imp && imp.actor === actor.sub) await coreImpersonate("stop", actor.sub, imp.target, actor.t);
    if (wantsHtml(req)) {
      res.writeHead(303, { location: "/", "cache-control": "no-store" });
      return void res.end();
    }
    return json(res, 200, { ok: true });
  }

  const rawPath = rawTarget.split("?")[0] ?? "";
  if (/%2f|%5c|%2e%2e|\\|\x00/i.test(rawPath) || rawPath.includes("//") || pathname.includes("/..")) {
    return json(res, 400, { error: "bad_request", message: "illegal path" });
  }

  const passthrough = matchPublicPassthrough(method, pathname);
  if (passthrough) {
    return proxyToUpstream(
      req,
      res,
      { baseUrl: CORE, path: pathname, search: passthrough.forwardSearch ? url.search : "" },
      passthrough.headers,
    );
  }

  const consentBounce = (): void => {
    if (staleSession) return identityUnavailable(req, res);
    res.writeHead(302, { location: `/auth/login?returnTo=${encodeURIComponent(`${pathname}${url.search}`)}` });
    return void res.end();
  };
  if (await connectorCallback(req, res, url, session, consentBounce)) return;
  const redeem = /^\/connect\/redeem\/([^/]+)$/.exec(pathname);
  if (method === "GET" && redeem) {
    if (!session) return consentBounce();
    return handleConsentRedeem(req, res, {
      link: redeem[1]!,
      corePath: `/v1/connectors/oauth/consent/redeem/${redeem[1]}${url.search}`,
      session,
    });
  }
  const selfConnect = /^\/connect\/([^/]+)\/self-connect$/.exec(pathname);
  if (method === "GET" && selfConnect) {
    if (!session) return consentBounce();
    const returnTo = url.searchParams.get("returnTo");
    return handleSelfConnect(req, res, {
      provider: decodeURIComponent(selfConnect[1] ?? ""),
      session,
      ...(returnTo ? { returnTo: sanitizeReturnTo(returnTo, PUBLIC_URL, APPS_DOMAIN) } : {}),
    });
  }

  const dropForm = /^\/drop\/([^/]+)\/form$/.exec(pathname);
  if (method === "GET" && dropForm) {
    if (!session) return consentBounce();
    return handleSecretDrop(req, res, {
      method,
      drop: dropForm[1]!,
      corePath: `/v1/keychain/drops/${dropForm[1]}/form${url.search}`,
      session,
    });
  }
  const dropSubmit = /^\/drop\/([^/]+)$/.exec(pathname);
  if (method === "POST" && dropSubmit) {
    if (staleSession) return identityUnavailable(req, res);
    if (!session)
      return json(res, 401, {
        error: "sign in",
        message: "your session expired, re-open the link, sign in, and paste again",
      });
    if (!sameOriginRequest(req)) return json(res, 403, { error: "forbidden", message: "cross-origin request refused" });
    return handleSecretDrop(req, res, {
      method,
      drop: dropSubmit[1]!,
      corePath: `/v1/keychain/drops/${dropSubmit[1]}${url.search}`,
      session,
    });
  }

  if (method === "POST" && pathname === "/v1/deployment/live-session") {
    return proxyToUpstream(req, res, { baseUrl: CORE, path: pathname, search: url.search }, [
      ...FORWARD_DEPLOYMENT_LAYER_HEADERS,
      "authorization",
    ]);
  }

  if (isAppGitRoute(method, pathname)) {
    return proxyToUpstream(req, res, { baseUrl: CORE, path: pathname, search: url.search }, FORWARD_APP_GIT_HEADERS);
  }

  if (isSourceSignedPassthrough(method, pathname)) {
    return proxyToUpstream(
      req,
      res,
      { baseUrl: CORE, path: pathname, search: url.search },
      FORWARD_DEPLOYMENT_LAYER_HEADERS,
    );
  }

  if (pathname.startsWith("/v1/") && hasAgentCapability(req)) {
    return proxyToUpstream(req, res, { baseUrl: CORE, path: pathname, search: url.search }, FORWARD_AGENT_API_HEADERS);
  }

  if (pathname === "/v1" || pathname.startsWith("/v1/")) return json(res, 404, { error: "not_found" });

  const seg = pathname.split("/")[1] ?? "";
  if (seg === "web-ui") {
    const stripped = pathname.slice("/web-ui".length) || "/";
    res.writeHead(308, { location: `${stripped}${url.search}`, "cache-control": "no-store" });
    return void res.end();
  }
  const isAppPath = seg === "d";

  if (core && method === "GET") {
    if (/^\/share\/external\/[a-f0-9-]{36}(?:\/files\/[a-f0-9-]{36})?$/.test(pathname) && core.serves(method, pathname))
      return core.handle(withoutInternalHeaders(req), res);
    if (/^\/assets\/[a-zA-Z0-9_.-]+$/.test(pathname)) return core.shell(withoutInternalHeaders(req), res);
  }

  if (personalTokenOf(req.headers.authorization) !== null && core?.serves(method, pathname, true))
    return core.handle(withoutInternalHeaders(req), res);
  if (!isAppPath) session ??= staleSession;
  if (!session) {
    if (staleSession) return identityUnavailable(req, res);
    if (method === "GET" && wantsHtml(req)) {
      const returnTo = encodeURIComponent(`${pathname}${url.search}`);
      res.writeHead(302, { location: `/auth/login?returnTo=${returnTo}` });
      return void res.end();
    } else {
      return json(res, 401, { error: "sign in", loginUrl: "/auth/login" });
    }
  }

  if (method !== "GET" && method !== "HEAD" && !crossOrigin && !sameOriginRequest(req)) {
    return json(res, 403, { error: "forbidden", message: "cross-origin request refused" });
  }

  if (isAppPath) {
    const rest = pathname.slice("/d/".length);
    const slash = rest.indexOf("/");
    const id = decodeURIComponent(slash === -1 ? rest : rest.slice(0, slash));
    const subPath = slash === -1 ? "/" : rest.slice(slash);
    if (!id) return json(res, 404, { error: "not_found" });
    return proxyToApp(req, res, {
      coreBase: CORE,
      id,
      subPath,
      search: url.search,
      principal: session.sub,
      signingSecret: CORE_SIGNING_SECRET,
      ...(PORTAL_IDENTITY_SECRET ? { identitySecret: PORTAL_IDENTITY_SECRET } : {}),
      ...(session.t ? { tenant: session.t } : {}),
    });
  }

  const download = method === "GET" && pathname === DESKTOP_DOWNLOAD_PATH;
  if (download && SESSION_SECRET && (await companyInstall.download(res, session, url, SESSION_SECRET))) return;

  const carried = storedSession(req);
  const named = carried && !carried.name && session.name ? { ...carried, name: session.name } : null;
  const handedOver = carried ? named : session;
  if (handedOver) {
    const others = (req.headers.cookie ?? "").split(";").map((part) => part.trim());
    req.headers.cookie = [
      ...others.filter((part) => part && !part.startsWith("portal_session=")),
      `portal_session=${encodeURIComponent(seal(handedOver, sessionKey))}`,
    ].join("; ");
  }
  if (core?.serves(method, pathname)) return core.handle(withoutInternalHeaders(req), res);
  return core ? core.shell(withoutInternalHeaders(req), res) : json(res, 404, { error: "not_found" });
}

function withoutInternalHeaders(req: IncomingMessage): IncomingMessage {
  for (const header of INTERNAL_HEADERS) delete req.headers[header];
  return req;
}

async function desktopLogin(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const t = translatorFor(req.headers["accept-language"]);
  const lang = htmlLang(req.headers["accept-language"]);
  res.setHeader("cache-control", "no-store");
  if (!SESSION_SECRET || SESSION_SECRET.trim().length < 32 || !CORE_SIGNING_SECRET) {
    return json(res, 503, { error: "not_configured" });
  }
  if (url.pathname.endsWith("/redeem")) {
    if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
    if ((req.headers.origin !== undefined || req.headers["sec-fetch-site"] !== undefined) && !sameOriginRequest(req))
      return json(res, 403, { error: "forbidden" });
    let body: URLSearchParams;
    try {
      body = new URLSearchParams(await readBody(req, 12288));
    } catch (error) {
      if (error instanceof PayloadTooLargeError) return json(res, 413, { error: "payload_too_large" });
      throw error;
    }
    const install = body.get("install");
    const claims =
      install === null
        ? openDesktopLogin(
            body.get("code") ?? "",
            body.get("verifier") ?? "",
            body.get("state") ?? "",
            SESSION_SECRET,
            ORIGIN,
            ORG,
            SESSION_MAX_TTL_S,
          )
        : await openDesktopInstall(install, SESSION_SECRET, ORIGIN, ORG, SESSION_MAX_TTL_S);
    if (!claims) return json(res, 400, { error: "invalid_desktop_login" });
    try {
      if (
        !(await claimOnce(
          coreClaimStore(CORE, CORE_SIGNING_SECRET, "portal"),
          `${install === null ? "desktop-login" : "desktop-install"}:${claims.jti}`,
          claims.expiresAtMs,
        ))
      ) {
        return json(res, 400, { error: "desktop_login_already_used" });
      }
    } catch (error) {
      if (error instanceof ClaimStoreUnavailableError) return json(res, 503, { error: "temporarily_unavailable" });
      throw error;
    }
    reportAuth(req, "sign_in", claims.session.sub, "desktop");
    setSession(res, [
      ...sessionCookieSet(seal(claims.session, sessionKey), claims.session.sub),
      clearCookie("portal_impersonate", "/", SECURE_COOKIES),
    ]);
    return json(res, 200, { ok: true });
  }
  res.setHeader("cross-origin-opener-policy", "same-origin");
  if (req.method !== "GET" && req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
  if (
    !isTopLevelNavigation(req) ||
    (req.method === "POST" && (req.headers["sec-fetch-site"] !== "same-origin" || !sameOriginRequest(req)))
  )
    return json(res, 403, { error: "forbidden" });
  const challenge = url.searchParams.get("challenge") ?? "";
  const state = url.searchParams.get("state") ?? "";
  if (!desktopChallenge(challenge) || !desktopChallenge(state))
    return json(res, 400, { error: "invalid_desktop_request" });
  const signedIn = currentSession(req);
  if (!signedIn) {
    res.writeHead(303, {
      location: `/auth/login?returnTo=${encodeURIComponent(`${url.pathname}${url.search}`)}`,
      "cache-control": "no-store",
    });
    return void res.end();
  }
  const existing = await companyInstall.companySession(res, signedIn, url);
  if (!existing) return;
  if (req.method === "POST") {
    let confirm: string;
    try {
      confirm = new URLSearchParams(await readBody(req, 8192)).get("confirm") ?? "";
    } catch (error) {
      if (error instanceof PayloadTooLargeError) return json(res, 413, { error: "payload_too_large" });
      throw error;
    }
    const confirmStatus = openDesktopConfirm(confirm, existing, SESSION_SECRET, ORIGIN, challenge, state);
    if (confirmStatus === "expired")
      return sendHtml(
        res,
        410,
        cardPage({
          lang,
          title: t("Sign-in expired"),
          heading: t("Sign-in request expired"),
          icon: LOCK_ICON,
          warn: true,
          msg: t("This sign-in request has expired. Start sign-in again from the QM app."),
          actions: "",
          help: "",
        }),
      );
    if (confirmStatus === "invalid") return json(res, 403, { error: "forbidden" });
  }
  const renewed = renewSessionCookie(req, res);
  const session = renewed ? { ...renewed, t: existing.t } : existing;
  if (
    req.method === "GET" &&
    !freshSignInFor(
      readCookie(req.headers.cookie, "portal_fresh_sign_in"),
      session,
      tmpKey,
      `${url.pathname}${url.search}`,
    )
  ) {
    const confirm = mintDesktopConfirm(session, SESSION_SECRET, ORIGIN, challenge, state, DESKTOP_CONFIRM_TTL_S);
    return sendHtml(
      res,
      200,
      cardPage({
        lang,
        title: t("Open QM"),
        heading: t("Sign in to the QM app"),
        icon: LOCK_ICON,
        msg: t("Continue as {name}.", { name: session.sub }),
        actions: `<form method="post" action="${escapeHtml(`${url.pathname}${url.search}`)}"><input type="hidden" name="confirm" value="${escapeHtml(confirm)}"><button class="btn primary" type="submit">${escapeHtml(t("Open QM"))}</button></form>`,
        help: t("Only continue if you just started sign-in in the QM app on this device."),
      }),
    );
  }
  setSession(res, [clearCookie("portal_fresh_sign_in", "/auth/desktop", SECURE_COOKIES)]);
  const callback = new URL("qm-desktop://auth/callback");
  callback.searchParams.set("code", mintDesktopLogin(session, SESSION_SECRET, ORIGIN, challenge, state));
  callback.searchParams.set("state", state);
  return sendHtml(
    res,
    200,
    cardPage({
      lang,
      title: t("Ready to open QM"),
      heading: t("Opening QM…"),
      icon: LOCK_ICON,
      msg: t("If QM doesn’t open automatically, use the button below."),
      actions: `<a id="desktop-launch" class="btn primary" href="${escapeHtml(callback.href)}">${escapeHtml(t("Open QM"))}</a><script>${DESKTOP_LAUNCH_SCRIPT}</script>`,
      help: t("This link expires in two minutes and works only for the app that requested it."),
    }),
    `${PAGE_CSP}; script-src '${DESKTOP_LAUNCH_SCRIPT_HASH}'`,
  );
}

async function inviteLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const t = translatorFor(req.headers["accept-language"]);
  const lang = htmlLang(req.headers["accept-language"]);
  if (!SESSION_SECRET || !CORE_SIGNING_SECRET) return json(res, 503, { error: "not_configured" });
  if (req.method === "GET")
    return sendHtml(
      res,
      200,
      cardPage({
        lang,
        title: t("Accept invitation"),
        heading: t("You're invited"),
        icon: LOCK_ICON,
        msg: "",
        extra: `<p id="invite-status" data-sign-in-as="${escapeHtml(t("Sign in as {email}"))}" data-invalid="${escapeHtml(t("This invitation is missing or invalid. Ask your administrator for a new one."))}"></p><noscript>${escapeHtml(t("JavaScript is required to open this invitation."))}</noscript>`,
        actions: `<form method="post" action="/auth/invite"><input id="invite-token" name="token" type="hidden"><button id="invite-confirm" class="btn primary" type="submit" disabled>${escapeHtml(t("Accept invitation"))}</button></form><script>${INVITE_LOGIN_SCRIPT}</script>`,
        help: "",
      }),
      `${PAGE_CSP}; script-src '${INVITE_LOGIN_SCRIPT_HASH}'`,
    );
  if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
  if (!sameOriginRequest(req)) return json(res, 403, { error: "forbidden" });
  let token: string;
  try {
    token = new URLSearchParams(await readBody(req, 8192)).get("token") ?? "";
  } catch (error) {
    if (error instanceof PayloadTooLargeError) return json(res, 413, { error: "payload_too_large" });
    throw error;
  }
  if (!token || token.length > 4096)
    return sendHtml(res, 400, signInErrorHtml(t, lang, t("This invitation is invalid.")));
  const path = withSourceAuthNonce("/v1/auth/invitations/redeem", CORE_SIGNING_SECRET);
  const body = JSON.stringify({ token });
  try {
    const r = await fetch(`${CORE}${path}`, {
      method: "POST",
      headers: signedHeaders(CORE_SIGNING_SECRET, "POST", path, body),
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok)
      return sendHtml(
        res,
        r.status >= 500 ? 503 : 400,
        signInErrorHtml(
          t,
          lang,
          r.status >= 500
            ? t("Sign-in is temporarily unavailable. Please try again.")
            : t("This invitation is expired, revoked, or already used. Ask your administrator for a new one."),
        ),
      );
    const data = (await r.json()) as { email: string; tenant?: unknown };
    if (typeof data.tenant !== "string" || !isTenantId(data.tenant))
      return sendHtml(res, 503, signInErrorHtml(t, lang, t("Sign-in is temporarily unavailable. Please try again.")));
    startLinkSession(req, res, data.email, data.tenant);
    res.writeHead(303, { location: "/", "cache-control": "no-store" });
    res.end();
  } catch (error) {
    console.warn(`[portal] invitation redeem failed: ${errMessage(error)}`);
    return sendHtml(res, 503, signInErrorHtml(t, lang, t("Sign-in is temporarily unavailable. Please try again.")));
  }
}

async function adminLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const lang = htmlLang(req.headers["accept-language"]);
  const t = translatorFor(req.headers["accept-language"]);
  if (!SESSION_SECRET || SESSION_SECRET.trim().length < 32 || !CORE_SIGNING_SECRET) {
    return json(res, 503, { error: "not_configured" });
  }
  if (req.method === "GET") {
    return sendHtml(
      res,
      200,
      cardPage({
        lang,
        title: t("Admin sign-in"),
        heading: t("Sign in as an administrator"),
        msg: t("Only continue if you generated this link for your own admin account."),
        icon: LOCK_ICON,
        extra: `<p id="admin-email" data-invalid="${escapeHtml(t("This link is missing or invalid. Generate a new link with qm admin-login."))}"></p><noscript>${escapeHtml(t("JavaScript is required to open this sign-in link."))}</noscript>`,
        actions: `<form method="post" action="/auth/admin-login"><input id="admin-token" name="token" type="hidden"><button id="admin-confirm" class="btn primary" style="width:100%" type="submit" disabled>${escapeHtml(t("Sign in"))}</button></form><script>${ADMIN_LOGIN_SCRIPT}</script>`,
        help: t("This link expires after five minutes and can be used once. Generate another with qm admin-login."),
      }),
      `${PAGE_CSP}; script-src '${ADMIN_LOGIN_SCRIPT_HASH}'`,
    );
  }
  if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
  if (!sameOriginRequest(req)) return json(res, 403, { error: "forbidden" });
  let token: string;
  try {
    token = new URLSearchParams(await readBody(req, 8192)).get("token") ?? "";
  } catch (error) {
    if (error instanceof PayloadTooLargeError) return json(res, 413, { error: "payload_too_large" });
    throw error;
  }
  const claims = openAdminLogin(token, SESSION_SECRET, ORIGIN);
  const fail = () =>
    sendHtml(
      res,
      400,
      signInErrorHtml(
        t,
        lang,
        t("This admin link is invalid, expired, or already used. Generate a new link with qm admin-login."),
      ),
    );
  if (!claims) return fail();
  let lookup;
  try {
    lookup = await coreEmailTenants(CORE, CORE_SIGNING_SECRET, claims.email);
  } catch (error) {
    console.warn(`[portal] admin-login tenant lookup failed: ${errMessage(error)}`);
    return sendHtml(res, 503, signInErrorHtml(t, lang, t("Admin access could not be checked. Please try again.")));
  }
  const tenant = lookup.tenants.length === 1 ? lookup.tenants[0]!.id : undefined;
  if (lookup.shared && !tenant)
    return sendHtml(res, 403, signInErrorHtml(t, lang, t("This account does not have admin access.")));
  const role = await adminProbeAttempt(claims.email, tenant);
  if (role === null)
    return sendHtml(res, 503, signInErrorHtml(t, lang, t("Admin access could not be checked. Please try again.")));
  if (role === "none")
    return sendHtml(res, 403, signInErrorHtml(t, lang, t("This account does not have admin access.")));
  try {
    const claimsStore = coreClaimStore(CORE, CORE_SIGNING_SECRET, "portal");
    if (!(await claimOnce(claimsStore, `admin-login:${claims.jti}`, claims.expiresAtMs))) return fail();
  } catch (error) {
    if (error instanceof ClaimStoreUnavailableError) {
      return sendHtml(res, 503, signInErrorHtml(t, lang, t("Sign-in is temporarily unavailable. Please try again.")));
    }
    throw error;
  }
  startLinkSession(req, res, claims.email, tenant);
  res.writeHead(303, { location: "/settings/history", "cache-control": "no-store" });
  res.end();
}

async function trustedAuth(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  if (!trustedEntry) return json(res, 404, { error: "not_found" });
  if (url.pathname === "/auth/trusted/login") return trustedLogin(req, res, url, trustedEntry);
  if (url.pathname !== "/auth/trusted/callback") return json(res, 404, { error: "not_found" });
  const lang = htmlLang(req.headers["accept-language"]);
  const t = translatorFor(req.headers["accept-language"]);
  setSession(res, [
    clearCookie("portal_trusted_tmp", "/auth/trusted", SECURE_COOKIES),
    clearCookie(LOGOUT_HINT_COOKIE, "/auth", SECURE_COOKIES),
  ]);
  try {
    const identity = await trustedEntry.finish(readCookie(req.headers.cookie, "portal_trusted_tmp"), url);
    if (trustedAdminEnabled) {
      await provisionTrustedAdmin(
        {
          core: CORE,
          signingSecret: CORE_SIGNING_SECRET!,
          identitySecret: PORTAL_IDENTITY_SECRET!,
          org: ORG,
          issuer: trustedOidc!.issuer,
        },
        identity.subject,
      );
      adminCache.delete(identity.sub);
    }
    const company = companyInstall.requestedCompany(identity.returnTo);
    await tenantChoice.settleTrusted(req, res, company === undefined ? identity : { ...identity, company });
  } catch (error) {
    console.warn(`[portal] trusted sign-in failed: ${errMessage(error)}`);
    sendHtml(
      res,
      400,
      signInErrorHtml(
        t,
        lang,
        t("Trusted sign-in failed. Please start again from your provider."),
        "/auth/trusted/login",
        Boolean(trustedSignInLabel),
      ),
    );
  }
}

async function trustedLogin(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  entry: NonNullable<typeof trustedEntry>,
): Promise<void> {
  const pending = openTmp(readCookie(req.headers.cookie, "portal_oidc_tmp"), tmpKey, Date.now())?.returnTo;
  const returnTo = sanitizeReturnTo(
    url.searchParams.get("returnTo") ?? pending ?? null,
    PUBLIC_URL,
    APPS_DOMAIN,
    APPS_RESERVED_NAMES,
  );
  const existing = currentSession(req);
  const signedIn = existing && !existing.appOnly && existing.sub.startsWith(trustedSubjectPrefix!);
  if (signedIn) {
    res.writeHead(302, { location: returnTo, "cache-control": "no-store" });
    return void res.end();
  }
  const login = entry.start(returnTo);
  setSession(res, [
    setCookie("portal_trusted_tmp", login.cookie, { path: "/auth/trusted", maxAge: login.ttl, secure: SECURE_COOKIES }),
  ]);
  res.writeHead(302, { location: login.location, "cache-control": "no-store" });
  res.end();
}

const tenantChoice = createTenantChoice({
  core: CORE,
  signingSecret: CORE_SIGNING_SECRET,
  key: tmpKey,
  ttlS: TENANT_CHOICE_TTL_S,
  secureCookies: SECURE_COOKIES,
  lockIcon: LOCK_ICON,
  sameOrigin: sameOriginRequest,
  pin: (returnTo) => appHandoff.pin(returnTo),
  cardPage,
  signInErrorHtml,
  noWorkspaceHtml,
  noCompanyHtml,
  ...(companyTenant ? { companyTenant } : {}),
  sendHtml: (res, status, html, scriptHash) =>
    sendHtml(res, status, html, scriptHash ? `${PAGE_CSP}; script-src '${scriptHash}'` : PAGE_CSP),
  finishSignIn,
  finishTrustedSignIn,
  ...(trustedAssertions
    ? {
        selfServe: async (who: { subject: string; email: string | null }, org: ExternalOrg) => {
          const tenant = await selfServeWorkspace(
            {
              core: CORE,
              signingSecret: CORE_SIGNING_SECRET!,
              identitySecret: PORTAL_IDENTITY_SECRET!,
              org: ORG,
              issuer: trustedOidc!.issuer,
            },
            who,
            org,
          );
          adminCache.delete(trustedPrincipal(trustedOidc!.issuer, who.subject));
          return tenant;
        },
      }
    : {}),
});

function startLinkSession(req: IncomingMessage, res: ServerResponse, email: string, tenant?: string): void {
  reportAuth(req, "sign_in", email);
  setSession(res, rememberLogoutHint(null));
  setAuthenticatedSession(res, email, "", false, tenant);
}

function setAuthenticatedSession(
  res: ServerResponse,
  sub: string,
  name = "",
  appOnly = false,
  tenant?: string,
  appHost?: string,
): void {
  const key = appHost ? appSessionKey(SESSION_SECRET ?? DEV_SECRET, appHost) : sessionKey;
  const now = Math.floor(Date.now() / 1000);
  const session: SessionClaims = {
    k: "session",
    sub,
    org: ORG,
    auth: now,
    iat: now,
    exp: now + SESSION_TTL_S,
    ...(name ? { name } : {}),
    ...(appOnly ? { appOnly: true } : {}),
    ...(tenant ? { t: tenant } : {}),
  };
  setSession(res, [
    ...sessionCookieSet(seal(session, key), session.sub, !appHost),
    clearCookie("portal_trusted_tmp", "/auth/trusted", SECURE_COOKIES),
    clearCookie("portal_oidc_tmp", "/auth", SECURE_COOKIES),
    clearCookie("portal_tenant_choice", "/auth", SECURE_COOKIES),
    clearCookie("portal_impersonate", "/", SECURE_COOKIES),
  ]);
}

async function authLogin(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const returnTo = sanitizeReturnTo(url.searchParams.get("returnTo"), PUBLIC_URL, APPS_DOMAIN, APPS_RESERVED_NAMES);
  if (
    trustedOidc &&
    url.searchParams.get("provider") !== "primary" &&
    (companyInstall.requestedCompany(returnTo) !== undefined ||
      (trustedSignInLabel &&
        readCookie(req.headers.cookie, "portal_login_provider") ===
          createHash("sha256").update(trustedOidc.issuer).digest("hex")))
  ) {
    res.writeHead(302, {
      location: `/auth/trusted/login?returnTo=${encodeURIComponent(returnTo)}`,
      "cache-control": "no-store",
    });
    return void res.end();
  }
  const localSession = localDevSession(req, Date.now(), true);
  if (localSession) {
    reportAuth(req, "sign_in", localSession.sub, "local-bypass");
    setSession(res, [
      ...sessionCookieSet(seal(localSession, sessionKey), localSession.sub),
      clearCookie("portal_oidc_tmp", "/auth", SECURE_COOKIES),
      ...(AUTH_BROKER_UPSTREAM ? [clearCookie("qm_idp_session", AUTH_BROKER_PREFIX, true)] : []),
      clearCookie(LOCAL_LOGOUT_COOKIE, "/", SECURE_COOKIES),
    ]);
    res.writeHead(302, { location: returnTo, "cache-control": "no-store" });
    return void res.end();
  }
  const state = randomToken();
  const nonce = randomToken();
  const { verifier, challenge } = pkcePair();
  const now = Math.floor(Date.now() / 1000);
  const tmp: TmpClaims = { k: "tmp", state, nonce, pkceVerifier: verifier, returnTo, iat: now, exp: now + TMP_TTL_S };
  const prompt = url.searchParams.get("prompt") === "login" ? "login" : undefined;
  let location: string;
  try {
    location = await authorizeLocation(OIDC, { state, nonce, challenge, ...(prompt ? { prompt } : {}) });
  } catch (e) {
    console.warn(`[portal] sign-in could not start: ${errChain(e)}`);
    const t = translatorFor(req.headers["accept-language"]);
    return sendHtml(res, 502, signInErrorHtml(t, htmlLang(req.headers["accept-language"]), t("sign-in failed")));
  }
  setSession(res, [
    setCookie("portal_oidc_tmp", seal(tmp, tmpKey), { path: "/auth", maxAge: TMP_TTL_S, secure: SECURE_COOKIES }),
  ]);
  res.writeHead(302, { location, "cache-control": "no-store" });
  res.end();
}

async function authCallback(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const lang = htmlLang(req.headers["accept-language"]);
  const t = translatorFor(req.headers["accept-language"]);
  const fail = (detail: string): void => {
    setSession(res, [clearCookie("portal_oidc_tmp", "/auth", SECURE_COOKIES)]);
    if (!hasTranslation(detail)) console.warn(`[portal] sign-in failed: ${detail}`);
    sendHtml(res, 400, signInErrorHtml(t, lang, t(hasTranslation(detail) ? detail : "sign-in failed")));
  };

  if (url.searchParams.get("error")) return fail("the identity provider refused the sign-in");
  const code = url.searchParams.get("code") ?? "";
  const stateParam = url.searchParams.get("state") ?? "";

  const tmp = openTmp(readCookie(req.headers.cookie, "portal_oidc_tmp"), tmpKey, Date.now());
  if (!tmp) return fail("sign-in session expired, please try again");
  if (!code || !stateParam || !safeEqual(stateParam, tmp.state)) return fail("invalid sign-in state");
  if (!consumeState(tmp.state)) return fail("sign-in already used, please try again");

  let signIn: VerifiedSignIn;
  let tenants: SignInTenant[] = [];
  let attempted = "";
  let signInIdToken: string | null;
  try {
    const { accessToken, idToken, proof } = await exchangeCode(OIDC, { code, codeVerifier: tmp.pkceVerifier });
    signInIdToken = idToken;
    const claims = await verifyIdToken(OIDC, idToken, tmp.nonce);
    if (typeof claims.sub === "string") attempted = claims.sub;
    if (OIDC.expectedTeamId) {
      const team = claims["https://slack.com/team_id"];
      if (team !== OIDC.expectedTeamId) throw new Error("workspace not permitted");
    }
    const info = issuerUserinfo(OIDC, claims, await fetchUserinfo(OIDC, accessToken, fetch, proof));
    if (typeof info.email === "string") attempted = info.email;
    const infoSub = typeof info.sub === "string" ? info.sub : "";
    if (!infoSub) throw new Error("userinfo missing sub");
    if (typeof claims.sub === "string" && claims.sub !== infoSub) throw new Error("subject mismatch");
    const rawName = info.name ?? claims.name;
    signIn = {
      sub: infoSub,
      name: typeof rawName === "string" ? rawName.trim().slice(0, 200) : "",
      claims,
      userinfo: info,
      freshAuth: typeof claims.auth_time === "number" && claims.auth_time >= tmp.iat,
    };
    const email = verifiedEmail(info);
    if (email) tenants = (await coreEmailTenants(CORE, CORE_SIGNING_SECRET, email)).tenants;
  } catch (e) {
    const reason = errMessage(e, "sign-in failed");
    reportAuth(req, "sign_in_denied", attempted, reason);
    return fail(reason);
  }
  if (companyInstall.requestedCompany(tmp.returnTo)) return sendHtml(res, 403, noCompanyHtml(t, lang, false));
  setSession(res, rememberLogoutHint(signInIdToken));
  return tenantChoice.settle(
    res,
    { signIn },
    tmp.returnTo,
    tenants,
    await appHandoff.pin(tmp.returnTo),
    req,
    verifiedEmail(signIn.userinfo),
  );
}

async function finishTrustedSignIn(
  res: ServerResponse,
  who: TrustedSignIn,
  returnTo: string,
  tenant?: string,
): Promise<void> {
  await signedInNames.record(who.sub, who.name, tenant);
  reportAuth(res.req, "sign_in", who.sub);
  setAuthenticatedSession(res, who.sub, who.name, false, tenant);
  const location = sanitizeReturnTo(returnTo, PUBLIC_URL, APPS_DOMAIN, APPS_RESERVED_NAMES);
  if (who.freshAuth) setSession(res, [freshSignInCookie(location, who.sub, tenant)]);
  res.writeHead(302, { location, "cache-control": "no-store" });
  res.end();
}

function freshSignInCookie(location: string, sub: string, tenant: string | undefined): string {
  return setCookie(
    "portal_fresh_sign_in",
    sealFreshSignIn(location, { sub, ...(tenant ? { t: tenant } : {}) }, tmpKey, TMP_TTL_S),
    {
      path: "/auth/desktop",
      maxAge: TMP_TTL_S,
      secure: SECURE_COOKIES,
    },
  );
}

async function finishSignIn(
  res: ServerResponse,
  { sub, name, claims, userinfo, freshAuth }: VerifiedSignIn,
  returnTo: string,
  tenant: string | undefined,
): Promise<void> {
  let principal: { sub: string; appOnly?: true };
  try {
    principal = await resolvePrincipal(PRINCIPAL_RULE, { sub, claims, userinfo }, (email) =>
      coreEmailAdmission(CORE, CORE_SIGNING_SECRET, email, "portal", portalIdentityHeaders(email, tenant)),
    );
  } catch (e) {
    setSession(res, [
      clearCookie("portal_oidc_tmp", "/auth", SECURE_COOKIES),
      clearCookie("portal_tenant_choice", "/auth", SECURE_COOKIES),
      clearCookie(LOGOUT_HINT_COOKIE, "/auth", SECURE_COOKIES),
    ]);
    if (e instanceof AdmissionRefusedError && tenant === undefined) {
      const email = verifiedEmail(userinfo);
      const shared = email
        ? (await coreEmailTenants(CORE, CORE_SIGNING_SECRET, email).catch(() => null))?.shared
        : false;
      if (shared) return sendHtml(res, 403, noWorkspaceHtml(email));
    }
    const reason = errMessage(e, "sign-in failed");
    reportAuth(res.req, "sign_in_denied", verifiedEmail(userinfo) ?? sub, reason);
    const accepted = res.req.headers["accept-language"];
    const t = translatorFor(accepted);
    if (!hasTranslation(reason)) console.warn(`[portal] sign-in failed: ${reason}`);
    return sendHtml(
      res,
      400,
      signInErrorHtml(t, htmlLang(accepted), t(hasTranslation(reason) ? reason : "sign-in failed")),
    );
  }
  if (!principal.appOnly) await signedInNames.record(principal.sub, name, tenant);
  reportAuth(res.req, "sign_in", principal.sub);
  setAuthenticatedSession(res, principal.sub, name, principal.appOnly, tenant);
  const location = sanitizeReturnTo(returnTo, PUBLIC_URL, APPS_DOMAIN, APPS_RESERVED_NAMES);
  if (freshAuth && !principal.appOnly) setSession(res, [freshSignInCookie(location, principal.sub, tenant)]);
  res.writeHead(302, {
    location,
    "cache-control": "no-store",
  });
  res.end();
}

export function bootChecks(): void {
  const problems: string[] = [...API_ALLOWED_ORIGINS.problems];
  for (const origin of API_ALLOWED_ORIGINS.origins) {
    const host = hostOf(origin);
    if (IS_PROD && !origin.startsWith("https://")) {
      problems.push(`PORTAL_API_ALLOWED_ORIGINS entry "${origin}" must use https in production`);
    }
    if (APPS_DOMAIN && hostIsWithinDomain(host, APPS_DOMAIN)) {
      problems.push(
        `PORTAL_API_ALLOWED_ORIGINS entry "${origin}" is under the apps domain (${APPS_DOMAIN}), which serves user-deployed apps`,
      );
    }
    if (origin === ORIGIN) problems.push(`PORTAL_API_ALLOWED_ORIGINS must not list the portal's own origin`);
  }
  if (!AUTH_BROKER_UPSTREAM && originOf(OIDC.authEndpoint) && originOf(OIDC.authEndpoint) === originOf(PUBLIC_URL)) {
    problems.push(
      "OIDC_AUTH_ENDPOINT is on the portal's own origin but AUTH_BROKER_UPSTREAM is unset — every sign-in would redirect from /auth/login back into the portal forever; wire AUTH_BROKER_UPSTREAM to the auth service or point OIDC_AUTH_ENDPOINT at a real identity provider",
    );
  }
  const association = jsonObjectOf(process.env.PORTAL_APPLE_APP_SITE_ASSOCIATION);
  if (association && "problem" in association) {
    console.error(
      `[portal] PORTAL_APPLE_APP_SITE_ASSOCIATION is not a JSON object, so /.well-known/apple-app-site-association stays closed: ${association.problem}`,
    );
  }
  if (LOCAL_AUTH_BYPASS_REQUESTED && IS_PROD) {
    problems.push("PORTAL_LOCAL_AUTH_BYPASS may not be enabled in production");
  }
  if (LOCAL_AUTH_BYPASS_REQUESTED && !isLoopbackUrl(PUBLIC_URL)) {
    problems.push("PORTAL_LOCAL_AUTH_BYPASS requires a localhost, 127.0.0.1, or ::1 PUBLIC_WEB_URL");
  }

  if (COOKIE_DOMAIN && !hostIsWithinDomain(hostOf(PUBLIC_URL), COOKIE_DOMAIN)) {
    problems.push(`PORTAL_COOKIE_DOMAIN (${COOKIE_DOMAIN}) must cover PUBLIC_WEB_URL's host`);
  }
  if (APPS_DOMAIN && COOKIE_DOMAIN && !hostIsWithinDomain(APPS_DOMAIN, COOKIE_DOMAIN)) {
    problems.push(`PORTAL_COOKIE_DOMAIN (${COOKIE_DOMAIN}) must cover PORTAL_APPS_DOMAIN (${APPS_DOMAIN})`);
  }
  if (PRINCIPAL_RULE.claim !== "sub" && PRINCIPAL_RULE.claim !== "email") {
    problems.push(`OIDC_PRINCIPAL_CLAIM must be "sub" or "email" (got "${PRINCIPAL_RULE.claim}")`);
  }
  if (
    !Number.isFinite(SESSION_TTL_S) ||
    SESSION_TTL_S <= 0 ||
    !Number.isFinite(SESSION_MAX_TTL_S) ||
    SESSION_MAX_TTL_S < SESSION_TTL_S
  ) {
    problems.push("PORTAL_SESSION_MAX_TTL_S must be a finite number at least as large as PORTAL_SESSION_TTL_S");
  }
  if ((PRINCIPAL_RULE.allowedEmailDomain || PRINCIPAL_RULE.allowedEmails?.length) && PRINCIPAL_RULE.claim !== "email") {
    problems.push("OIDC_ALLOWED_EMAIL_DOMAIN and OIDC_ALLOWED_EMAILS require OIDC_PRINCIPAL_CLAIM=email");
  }
  if (IS_PROD) {
    if (isMissingOrPlaceholder(SESSION_SECRET))
      problems.push("PORTAL_SESSION_SECRET is required and may not be a placeholder in production");
    if (isMissingOrPlaceholder(CORE_SIGNING_SECRET))
      problems.push("CORE_SIGNING_SECRET is required and may not be a placeholder in production");
    if (isMissingOrPlaceholder(OIDC.clientId))
      problems.push("OIDC_CLIENT_ID is required and may not be a placeholder in production");
    if (isMissingOrPlaceholder(OIDC.clientSecret))
      problems.push("OIDC_CLIENT_SECRET is required and may not be a placeholder in production");
    if (
      PRINCIPAL_RULE.allowedEmailDomain &&
      (isMissingOrPlaceholder(PRINCIPAL_RULE.allowedEmailDomain) ||
        !validEmailDomain(PRINCIPAL_RULE.allowedEmailDomain))
    ) {
      problems.push("OIDC_ALLOWED_EMAIL_DOMAIN must be a valid, non-placeholder email domain when set");
    }
    if (
      PRINCIPAL_RULE.allowedEmails?.some(
        (email) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || isMissingOrPlaceholder(email),
      )
    ) {
      problems.push("OIDC_ALLOWED_EMAILS must be a comma-separated list of valid, non-placeholder email addresses");
    }
    if (
      !PRINCIPAL_RULE.allowedEmailDomain &&
      !PRINCIPAL_RULE.allowedEmails?.length &&
      isMissingOrPlaceholder(OIDC.expectedTeamId)
    ) {
      problems.push(
        "production requires OIDC_ALLOWED_EMAILS, OIDC_ALLOWED_EMAIL_DOMAIN, or PORTAL_EXPECTED_TEAM_ID as an identity-provider trust boundary",
      );
    }
    if (OIDC.expectedTeamId !== undefined && isMissingOrPlaceholder(OIDC.expectedTeamId)) {
      problems.push("PORTAL_EXPECTED_TEAM_ID is optional, but may not be a placeholder when configured");
    }
    if (!isSlackIssuer(OIDC.issuer)) {
      const unresolved = (
        [
          ["OIDC_AUTH_ENDPOINT", OIDC.authEndpoint],
          ["OIDC_TOKEN_ENDPOINT", OIDC.tokenEndpoint],
          ["OIDC_USERINFO_ENDPOINT", OIDC.userinfoEndpoint],
          ["OIDC_JWKS_URI", OIDC.jwksUri],
        ] as const
      )
        .filter(([, value]) => isSlackIssuer(value))
        .map(([name]) => name);
      if (unresolved.length || !OIDC_JWKS_CONFIGURED) {
        problems.push(
          `${OIDC.issuer} left ${unresolved.join(", ") || "OIDC_JWKS_URI"} at the Slack default — its discovery document did not resolve, ` +
            "and sending people to another provider's endpoints is worse than not starting. Fix discovery or set them explicitly.",
        );
      }
    }
    if (SESSION_SECRET && CORE_SIGNING_SECRET && SESSION_SECRET === CORE_SIGNING_SECRET) {
      problems.push("PORTAL_SESSION_SECRET must differ from CORE_SIGNING_SECRET");
    }
    if (!isSecureOrLoopbackUrl(PUBLIC_URL))
      problems.push("PUBLIC_WEB_URL must be https in production unless it is a loopback address");
    if (!isSecureOrLoopbackUrl(OIDC.authEndpoint)) {
      problems.push(
        `OIDC_AUTH_ENDPOINT must be https unless it is a loopback address, since the browser is sent there: ${OIDC.authEndpoint}`,
      );
    }
    const brokerOrigin =
      AUTH_BROKER_UPSTREAM && isPrivateNetworkUrl(AUTH_BROKER_UPSTREAM) ? originOf(AUTH_BROKER_UPSTREAM) : "";
    const serverEndpoints = [OIDC.tokenEndpoint, OIDC.userinfoEndpoint, OIDC.jwksUri];
    for (const ep of OIDC.parEndpoint ? [...serverEndpoints, OIDC.parEndpoint] : serverEndpoints) {
      if (!ep.startsWith("https://") && !(brokerOrigin && originOf(ep) === brokerOrigin)) {
        problems.push(`OIDC endpoint must be https unless it is the built-in broker on the private network: ${ep}`);
      }
    }
    if (AUTH_BROKER_UPSTREAM) {
      if (!isPrivateNetworkUrl(AUTH_BROKER_UPSTREAM)) {
        problems.push(
          "AUTH_BROKER_UPSTREAM must address a private-network host, since the broker is never exposed directly",
        );
      }
      if (OIDC.issuer !== `${PUBLIC_URL}${AUTH_BROKER_PREFIX}`) {
        problems.push(`OIDC_ISSUER must be ${PUBLIC_URL}${AUTH_BROKER_PREFIX} when the built-in broker is wired`);
      }
      if (OIDC.authEndpoint !== `${PUBLIC_URL}${AUTH_BROKER_PREFIX}/authorize`) {
        problems.push(
          `OIDC_AUTH_ENDPOINT must be ${PUBLIC_URL}${AUTH_BROKER_PREFIX}/authorize when the built-in broker is wired`,
        );
      }
    }
  }
  if (problems.length) {
    for (const p of problems) console.error(`[portal] FATAL: ${p}`);
    throw new Error(`portal refusing to start: ${problems.length} misconfiguration(s)`);
  }
}

function validEmailDomain(value: string): boolean {
  if (value.length > 253 || !value.includes(".")) return false;
  return value
    .split(".")
    .every(
      (label) => label.length > 0 && label.length <= 63 && /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label),
    );
}

export async function startServer(options: { port: number; host?: string; core?: CoreHandoff }): Promise<void> {
  await applyOidcDiscovery();
  bootChecks();
  core = options.core;
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  logUnansweredCloses(server, "portal");
  if (process.env.AUTH_EMBEDDED === "1") {
    if (AUTH_BROKER_UPSTREAM !== "http://127.0.0.1:8099") {
      throw new Error("Embedded auth requires the loopback broker upstream");
    }
    const auth = await import("../../auth/src/index.ts");
    const broker = await auth.startServer({
      port: 8099,
      host: "127.0.0.1",
      ...(trustedSignInLabel ? { trustedSignInLabel } : {}),
    });
    server.once("close", () => broker.close());
    server.once("error", () => broker.close());
  }
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, () => {
      server.off("error", reject);
      resolve();
      console.log(`[portal] public front door on http://localhost:${options.port} (org ${ORG})`);
      if (!SESSION_SECRET)
        console.warn("[portal] PORTAL_SESSION_SECRET unset, using an INSECURE dev key (dev/test only)");
      if (!SECURE_COOKIES) console.warn("[portal] PUBLIC_WEB_URL is not https, cookies are NOT Secure (dev/test only)");
      if (LOCAL_AUTH_BYPASS)
        console.warn(
          `[portal] PORTAL_LOCAL_AUTH_BYPASS=1 -- using ${LOCAL_AUTH_PRINCIPAL} as the local session principal (dev/test only)`,
        );
    });
  });
}

export { handle, server };
