import { createHmac } from "node:crypto";
import { mintSignedPayload } from "../auth/signed-token.ts";

export function viewerIdentityKey(secret: string, appId: string): string {
  return createHmac("sha256", secret).update(`viewer:${appId}`).digest("base64url");
}

export const RENDER_DEPLOY_PRINCIPAL_PREFIX = "render-deploy:";

export function mintDeployGitAccess(
  secret: string,
  access: { deploymentId: string; permission: "read"; principalId: string; exp: number },
): Promise<string> {
  return mintSignedPayload({ ...access, version: 1 }, secret);
}
