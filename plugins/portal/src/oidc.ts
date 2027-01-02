import type { EmailAdmission } from "../../chassis/src/external-members.ts";
import { postAsClient, type AssertionSigner } from "../../chassis/src/client-assertion.ts";
import { proofOfPossession, type ProofFetch } from "./dpop.ts";
import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, customFetch, jwtVerify, type JWTPayload } from "jose";

type FetchLike = typeof fetch;

export interface OidcConfig {
  authEndpoint: string;
  parEndpoint?: string;
  dpop?: boolean;
  tokenEndpoint: string;
  userinfoEndpoint: string;
  clientId: string;
  clientSecret: string;
  assertion?: AssertionSigner | undefined;
  scopes: string;
  redirectUri: string;
  issuer: string;
  jwksUri: string;
  expectedTeamId?: string;
  prompt?: string;
  hostedDomain?: string;
}

const GOOGLE_ISSUER = "https://accounts.google.com";
const MICROSOFT_HOST = "login.microsoftonline.com";
const VERIFIED_FLAGS: readonly unknown[] = [true, "true", 1, "1"];

function isMicrosoftIssuer(issuer: string): boolean {
  try {
    return new URL(issuer).hostname === MICROSOFT_HOST;
  } catch {
    return false;
  }
}

export function issuerUserinfo(
  cfg: Pick<OidcConfig, "issuer">,
  claims: Record<string, unknown>,
  userinfo: Record<string, unknown>,
): Record<string, unknown> {
  if (!isMicrosoftIssuer(cfg.issuer) || userinfo.email_verified !== undefined) return userinfo;
  const email = typeof userinfo.email === "string" ? userinfo.email.trim().toLowerCase() : undefined;
  const claimed = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : undefined;
  return { ...userinfo, email_verified: VERIFIED_FLAGS.includes(claims.xms_edov) && !!email && email === claimed };
}

export function hostedDomainHint(issuer: string, allowedEmailDomain: string | undefined): string | undefined {
  return issuer === GOOGLE_ISSUER && allowedEmailDomain ? allowedEmailDomain : undefined;
}

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: pkceChallenge(verifier) };
}

interface AuthorizeArgs {
  state: string;
  nonce: string;
  challenge: string;
  prompt?: "login";
}

export function buildAuthorizeUrl(cfg: OidcConfig, args: AuthorizeArgs): string {
  const u = new URL(cfg.authEndpoint);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("redirect_uri", cfg.redirectUri);
  u.searchParams.set("scope", cfg.scopes);
  u.searchParams.set("state", args.state);
  u.searchParams.set("nonce", args.nonce);
  u.searchParams.set("code_challenge", args.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  const prompt = args.prompt ?? cfg.prompt;
  if (prompt) u.searchParams.set("prompt", prompt);
  if (cfg.expectedTeamId) u.searchParams.set("team", cfg.expectedTeamId);
  if (cfg.hostedDomain) u.searchParams.set("hd", cfg.hostedDomain);
  return u.toString();
}

export async function authorizeLocation(
  cfg: OidcConfig,
  args: AuthorizeArgs,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const direct = buildAuthorizeUrl(cfg, args);
  if (!cfg.parEndpoint) return direct;
  const r = await postAsClient(
    fetchImpl,
    cfg.parEndpoint,
    { id: cfg.clientId, secret: cfg.clientSecret, assertion: cfg.assertion },
    Object.fromEntries(new URL(direct).searchParams),
    { headers: { accept: "application/json" } },
  );
  const json = await readJson(r, "pushed authorization endpoint");
  const answer = answerOf(r, json);
  if (!r.ok) throw new Error(`pushed authorization failed: ${answer}`);
  const requestUri = json.request_uri;
  if (typeof requestUri !== "string" || !requestUri) {
    throw new Error(`pushed authorization returned no request_uri: ${answer}`);
  }
  const u = new URL(cfg.authEndpoint);
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("request_uri", requestUri);
  return u.toString();
}

export interface TokenResponse {
  accessToken: string;
  idToken: string | null;
  proof?: ProofFetch;
}

export async function exchangeCode(
  cfg: OidcConfig,
  args: { code: string; codeVerifier: string },
  fetchImpl: FetchLike = fetch,
): Promise<TokenResponse> {
  const proof = cfg.dpop ? await proofOfPossession() : undefined;
  const r = await postAsClient(
    proof ? proof(fetchImpl) : fetchImpl,
    cfg.tokenEndpoint,
    { id: cfg.clientId, secret: cfg.clientSecret, assertion: cfg.assertion },
    {
      grant_type: "authorization_code",
      code: args.code,
      redirect_uri: cfg.redirectUri,
      code_verifier: args.codeVerifier,
    },
    { headers: { accept: "application/json" } },
  );
  const json = await readJson(r, "token endpoint");
  if (!r.ok) throw new Error(`token exchange failed: ${answerOf(r, json)}`);
  if (json.ok === false) throw new Error(`token exchange failed: ${String(json.error ?? "ok:false")}`);
  const accessToken = json.access_token;
  if (typeof accessToken !== "string" || !accessToken) throw new Error("token response missing access_token");
  const bound = proof && String(json.token_type).toLowerCase() === "dpop";
  return {
    accessToken,
    idToken: typeof json.id_token === "string" ? json.id_token : null,
    ...(bound ? { proof } : {}),
  };
}

export async function fetchUserinfo(
  cfg: OidcConfig,
  accessToken: string,
  fetchImpl: FetchLike = fetch,
  proof?: ProofFetch,
): Promise<Record<string, unknown>> {
  const r = await (proof ? proof(fetchImpl, accessToken) : fetchImpl)(cfg.userinfoEndpoint, {
    headers: { authorization: `${proof ? "DPoP" : "Bearer"} ${accessToken}`, accept: "application/json" },
  });
  const json = await readJson(r, "userinfo");
  if (!r.ok) throw new Error(`userinfo failed: ${answerOf(r, json)}`);
  if (json.ok === false) throw new Error(`userinfo failed: ${String(json.error ?? "ok:false")}`);
  return json;
}

const remoteKeySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export async function verifyIdToken(
  cfg: OidcConfig,
  idToken: string | null,
  nonce: string,
  fetchImpl: FetchLike = fetch,
): Promise<Record<string, unknown>> {
  if (!idToken) throw new Error("token response missing id_token");
  const keySet =
    fetchImpl === fetch
      ? (remoteKeySets.get(cfg.jwksUri) ??
        (() => {
          const created = createRemoteJWKSet(new URL(cfg.jwksUri));
          remoteKeySets.set(cfg.jwksUri, created);
          return created;
        })())
      : createRemoteJWKSet(new URL(cfg.jwksUri), { [customFetch]: fetchImpl });
  const { payload } = await jwtVerify(idToken, keySet, {
    issuer: cfg.issuer,
    audience: cfg.clientId,
    algorithms: ["RS256", "ES256", "EdDSA"],
    requiredClaims: ["sub", "iat", "exp", "nonce"],
    clockTolerance: 5,
  });
  if (payload.nonce !== nonce) throw new Error("nonce mismatch");
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (
    (audiences.length > 1 && typeof payload.azp !== "string") ||
    (payload.azp !== undefined && payload.azp !== cfg.clientId)
  ) {
    throw new Error("authorized party mismatch");
  }
  return payload as JWTPayload & Record<string, unknown>;
}

export class AdmissionRefusedError extends Error {}

export interface PrincipalRule {
  claim: "sub" | "email";
  allowedEmailDomain?: string;
  allowedEmails?: readonly string[];
  requireCoreAdmission?: boolean;
}

type PrincipalArgs = { sub: string; claims: Record<string, unknown>; userinfo: Record<string, unknown> };

function envRefusal(rule: PrincipalRule, email: string, args: PrincipalArgs): string | null {
  if (
    rule.allowedEmails?.length &&
    !rule.allowedEmails.map((allowed) => allowed.trim().toLowerCase()).includes(email)
  ) {
    return "account is not on the permitted email list";
  }
  if (rule.allowedEmailDomain) {
    const domain = rule.allowedEmailDomain.toLowerCase();
    if (!email.endsWith(`@${domain}`)) return "account is outside the permitted domain";
    const hd = args.userinfo.hd ?? args.claims.hd;
    if (typeof hd === "string" && hd.toLowerCase() !== domain) return "account is outside the permitted domain";
  }
  return null;
}

export async function resolvePrincipal(
  rule: PrincipalRule,
  args: PrincipalArgs,
  invited: (email: string) => Promise<EmailAdmission> = async () => ({ allowed: false }),
): Promise<{ sub: string; appOnly?: true }> {
  if (rule.claim === "sub" && !rule.requireCoreAdmission) return { sub: args.sub };
  const rawEmail = args.userinfo.email;
  if (typeof rawEmail !== "string" || !rawEmail.includes("@")) throw new Error("identity provider returned no email");
  const verified = args.userinfo.email_verified;
  if (verified !== true && verified !== "true") throw new Error("email is not verified by the identity provider");
  const email = rawEmail.trim().toLowerCase();
  const refusal = envRefusal(rule, email, args);
  if (refusal || rule.requireCoreAdmission) {
    const admission = await invited(email);
    if (!admission.allowed) {
      if (refusal) throw new Error(refusal);
      throw new AdmissionRefusedError("account is not permitted");
    }
    return {
      sub: admission.appOnly || rule.claim === "email" ? email : args.sub,
      ...(admission.appOnly ? { appOnly: true } : {}),
    };
  }
  return { sub: email };
}

function answerOf(r: Response, json: Record<string, unknown>): string {
  return [`HTTP ${r.status}`, json.error, json.error_description, r.headers.get("www-authenticate")]
    .filter(Boolean)
    .join(" ");
}

async function readJson(r: Response, what: string): Promise<Record<string, unknown>> {
  const text = await r.text();
  try {
    const parsed = text ? (JSON.parse(text) as unknown) : {};
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    throw new Error(`${what} returned non-JSON (HTTP ${r.status})`);
  }
}
