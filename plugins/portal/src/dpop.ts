import { createHash, randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { DPOP_ALG } from "./oidc-discovery.ts";

export type ProofFetch = (fetchImpl: typeof fetch, accessToken?: string) => typeof fetch;

export async function proofOfPossession(): Promise<ProofFetch> {
  const { publicKey, privateKey } = await generateKeyPair(DPOP_ALG);
  const jwk = await exportJWK(publicKey);
  return (fetchImpl, accessToken) => async (input, init) => {
    const target = new Request(input, init);
    const { origin, pathname } = new URL(target.url);
    const ath = accessToken ? { ath: createHash("sha256").update(accessToken).digest("base64url") } : {};
    const send = async (nonce?: string): Promise<Response> => {
      const proof = await new SignJWT({
        htm: target.method,
        htu: origin + pathname,
        ...ath,
        ...(nonce ? { nonce } : {}),
      })
        .setProtectedHeader({ alg: DPOP_ALG, typ: "dpop+jwt", jwk })
        .setIssuedAt()
        .setJti(randomUUID())
        .sign(privateKey);
      return fetchImpl(input, { ...init, headers: { ...Object.fromEntries(target.headers), dpop: proof } });
    };
    const r = await send();
    const nonce = r.headers.get("dpop-nonce");
    return nonce && (await wantsNonce(r)) ? send(nonce) : r;
  };
}

async function wantsNonce(r: Response): Promise<boolean> {
  if (r.ok) return false;
  return `${r.headers.get("www-authenticate")} ${await r.clone().text()}`.includes("use_dpop_nonce");
}
