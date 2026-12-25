import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../../../../src/config.ts";

const MISSING = "missing or insecure required core secrets: ";

const named = (secret: string, env: Record<string, string>): boolean => {
  try {
    loadConfig(env);
    return false;
  } catch (error) {
    const message = (error as Error).message;
    if (!message.startsWith(MISSING)) throw error;
    return message.includes(secret);
  }
};

test("core boot names each of 11 sandbox and OAuth secrets when its sandbox backend, the e2b or Porter deploy provider or the Dropbox client id is set and the secret is missing, and names none of them when the secret is set, when nothing turns it on, or when another of these settings is on", () => {
  const porter = { PORTER_DEPLOY_PROJECT_ID: "41", PORTER_DEPLOY_CLUSTER_ID: "42" };
  const rows: [secret: string, on: Record<string, string>][] = [
    ["AGENT37_API_KEY", { SANDBOX_BACKEND: " agent37 " }],
    ["DO_AGENTS_API_TOKEN", { SANDBOX_BACKEND: " do-managed-agents " }],
    ["DROPBOX_OAUTH_CLIENT_SECRET", { DROPBOX_OAUTH_CLIENT_ID: "dropbox-client" }],
    ["E2B_API_KEY", { SANDBOX_BACKEND: " e2b " }],
    ["E2B_API_KEY", { DEPLOY_PROVIDER: " e2b " }],
    ["MODAL_TOKEN_ID", { SANDBOX_BACKEND: " modal ", MODAL_TOKEN_SECRET: "real-value" }],
    ["MODAL_TOKEN_SECRET", { SANDBOX_BACKEND: " modal ", MODAL_TOKEN_ID: "real-value" }],
    ["PORTER_DEPLOY_API_TOKEN", { SANDBOX_BACKEND: " porter ", ...porter }],
    ["PORTER_DEPLOY_API_TOKEN", { DEPLOY_PROVIDER: " porter ", ...porter }],
    [
      "RENDER_API_KEY",
      {
        SANDBOX_BACKEND: " render ",
        RENDER_WORKSPACE_ID: "workspace",
        RENDER_SANDBOX_IMAGE: `qm-agent:1@sha256:${"0".repeat(64)}`,
        WORKSPACE_STORE: "postgres",
      },
    ],
    ["SMOLMACHINES_TOKEN", { SANDBOX_BACKEND: " smolmachines " }],
    ["SPRITES_TOKEN", { SANDBOX_BACKEND: " sprites " }],
    ["SUPERSERVE_API_KEY", { SANDBOX_BACKEND: " superserve ", SUPERSERVE_TEMPLATE: "qm-agent-test" }],
  ];
  const key = (secret: string, on: Record<string, string>) => `${secret} ${Object.keys(on)[0]}`;
  assert.deepEqual(
    Object.fromEntries(
      rows.map(([secret, on]) => [
        key(secret, on),
        [
          named(secret, on),
          named(secret, { ...on, [secret]: "real-value" }),
          named(secret, {}),
          rows.filter(([other]) => other !== secret).some(([, otherOn]) => named(secret, otherOn)),
        ],
      ]),
    ),
    Object.fromEntries(rows.map(([secret, on]) => [key(secret, on), [true, false, false, false]])),
  );
});
