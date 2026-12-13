import { createPrivateKey, randomUUID, sign, type KeyObject } from "node:crypto";
import { errMessage } from "./errors.ts";
import { isSlackIssuer } from "./slack-issuer.ts";

export interface ClientAssertion {
  key: KeyObject;
  kid: string;
  audience: string;
}

export type AssertionSigner = (clientId: string) => string;

const ASSERTION_TYPE = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
const ASSERTION_LIFETIME_SECONDS = 60;

export function clientAssertionFrom(env: NodeJS.ProcessEnv, audience: string | undefined): ClientAssertion | undefined {
  const pem = env.IDP_CLIENT_ASSERTION_KEY?.trim();
  const kid = env.IDP_CLIENT_ASSERTION_KID?.trim();
  const aud = audience?.trim();
  if (pem && kid && aud) {
    if (isSlackIssuer(aud)) {
      console.warn(
        `[client-assertion] OIDC_ISSUER is Slack (${aud}); private_key_jwt is for rust-idp only, naming the client with client_secret_basic only`,
      );
      return undefined;
    }
    try {
      const key = createPrivateKey(pem);
      if (key.asymmetricKeyDetails?.namedCurve === "prime256v1") return { key, kid, audience: aud };
      console.warn(
        `[client-assertion] IDP_CLIENT_ASSERTION_KEY is not a P-256 private key (${key.asymmetricKeyType} ${key.asymmetricKeyDetails?.namedCurve ?? ""}); naming the client with client_secret_basic only`,
      );
    } catch (e) {
      console.warn(
        `[client-assertion] IDP_CLIENT_ASSERTION_KEY is unreadable (${errMessage(e)}); naming the client with client_secret_basic only`,
      );
    }
    return undefined;
  }
  if (pem || kid) {
    const missing = [
      ...(pem ? [] : ["IDP_CLIENT_ASSERTION_KEY"]),
      ...(kid ? [] : ["IDP_CLIENT_ASSERTION_KID"]),
      ...(aud ? [] : ["OIDC_ISSUER"]),
    ];
    console.warn(`[client-assertion] ${missing.join(", ")} missing; naming the client with client_secret_basic only`);
  }
  return undefined;
}

export function idpAssertionSigner({ key, kid, audience }: ClientAssertion): AssertionSigner {
  const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");
  return (clientId) => {
    const iat = Math.floor(Date.now() / 1000);
    const input = `${part({ alg: "ES256", kid, typ: "JWT" })}.${part({ iss: clientId, sub: clientId, aud: audience, iat, exp: iat + ASSERTION_LIFETIME_SECONDS, jti: randomUUID() })}`;
    return `${input}.${sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
  };
}

export async function postAsClient(
  fetchImpl: typeof fetch,
  url: string | URL,
  client: { id: string; secret: string; assertion?: AssertionSigner | undefined },
  form: Record<string, string>,
  init: { headers?: Record<string, string>; signal?: AbortSignal } = {},
): Promise<Response> {
  const post = (auth: Record<string, string>, fields: Record<string, string>): Promise<Response> =>
    fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", ...init.headers, ...auth },
      body: new URLSearchParams(fields).toString(),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  if (client.assertion) {
    const r = await post(
      {},
      {
        ...form,
        client_id: client.id,
        client_assertion_type: ASSERTION_TYPE,
        client_assertion: client.assertion(client.id),
      },
    );
    const reason = r.status === 401 || r.status === 400 ? await r.clone().text() : "";
    if (!refusesClient(r.status, reason)) return r;
    console.warn(
      `[client-assertion] ${String(url)} refused the signed assertion (${r.status} ${reason}); retrying with client_secret_basic`,
    );
  }
  return post({ authorization: `Basic ${Buffer.from(`${client.id}:${client.secret}`).toString("base64")}` }, form);
}

function refusesClient(status: number, body: string): boolean {
  if (status === 401) return true;
  if (status !== 400) return false;
  try {
    return (JSON.parse(body) as { error?: unknown }).error === "invalid_client";
  } catch {
    return false;
  }
}
