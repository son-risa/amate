import { DPOP_ALG } from "./dpop.ts";

type FetchLike = typeof fetch;

export interface OidcDiscovery {
  authEndpoint?: string;
  parEndpoint?: string;
  tokenEndpoint?: string;
  userinfoEndpoint?: string;
  jwksUri?: string;
  endSessionEndpoint?: string;
  dpop?: true;
}

const endpoint = (doc: Record<string, unknown>, key: string, issuer: string): string | undefined => {
  const raw = doc[key];
  if (typeof raw !== "string" || !raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== new URL(issuer).protocol) return undefined;
  return url.toString();
};

export async function discoverOidc(
  issuer: string,
  opts: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<OidcDiscovery> {
  const base = issuer.replace(/\/$/, "");
  const url = `${base}/.well-known/openid-configuration`;
  const res = await (opts.fetchImpl ?? fetch)(url, {
    signal: AbortSignal.timeout(opts.timeoutMs ?? 5_000),
  });
  if (!res.ok) throw new Error(`discovery returned ${res.status}`);
  const doc: unknown = await res.json();
  if (typeof doc !== "object" || doc === null) throw new Error("discovery document is not an object");
  const d = doc as Record<string, unknown>;
  if (typeof d.issuer !== "string" || d.issuer.replace(/\/$/, "") !== base) {
    throw new Error(`discovery issuer ${String(d.issuer)} does not match ${issuer}`);
  }
  return {
    ...(endpoint(d, "authorization_endpoint", issuer)
      ? { authEndpoint: endpoint(d, "authorization_endpoint", issuer)! }
      : {}),
    ...(endpoint(d, "pushed_authorization_request_endpoint", issuer)
      ? { parEndpoint: endpoint(d, "pushed_authorization_request_endpoint", issuer)! }
      : {}),
    ...(endpoint(d, "token_endpoint", issuer) ? { tokenEndpoint: endpoint(d, "token_endpoint", issuer)! } : {}),
    ...(endpoint(d, "userinfo_endpoint", issuer)
      ? { userinfoEndpoint: endpoint(d, "userinfo_endpoint", issuer)! }
      : {}),
    ...(endpoint(d, "jwks_uri", issuer) ? { jwksUri: endpoint(d, "jwks_uri", issuer)! } : {}),
    ...(endpoint(d, "end_session_endpoint", issuer)
      ? { endSessionEndpoint: endpoint(d, "end_session_endpoint", issuer)! }
      : {}),
    ...(Array.isArray(d.dpop_signing_alg_values_supported) && d.dpop_signing_alg_values_supported.includes(DPOP_ALG)
      ? { dpop: true }
      : {}),
  };
}
