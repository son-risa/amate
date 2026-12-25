import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../../../../src/config.ts";
import { parseMemoryProviderConfig } from "../../../../src/memory/provider-config.ts";
import { assertSettingRows } from "./setting-pairs.ts";

test("each of 39 text settings of 10 sandbox providers is absent when unset, except the AWS region and image which have a default, and reaches its provider's settings when set", () => {
  assertSettingRows(loadConfig, [
    ["AGENT37_API_BASE_URL", "agent37Sandbox.baseUrl", undefined, "https://a37.example.com", "https://a37.example.com"],
    ["AGENT37_NAME_PREFIX", "agent37Sandbox.namePrefix", undefined, "a37-p", "a37-p"],
    ["AGENT37_TEMPLATE", "agent37Sandbox.template", undefined, "a37-t", "a37-t"],
    ["AWS_SANDBOX_EXEC_ROLE_ARN", "awsSandbox.executionRoleArn", undefined, "arn:role", "arn:role"],
    ["AWS_SANDBOX_IMAGE", "awsSandbox.imageIdentifier", "qm-microvm-sandbox", " aws-image ", "aws-image"],
    ["AWS_SANDBOX_IMAGE_VERSION", "awsSandbox.imageVersion", undefined, "7", "7"],
    [
      "AWS_SANDBOX_INGRESS_CONNECTORS",
      "awsSandbox.ingressConnectorArns",
      undefined,
      "arn:a, arn:b,",
      ["arn:a", "arn:b"],
    ],
    ["AWS_SANDBOX_PROFILE", "awsSandbox.profile", undefined, "aws-profile", "aws-profile"],
    [
      "AWS_SANDBOX_REGION",
      "awsSandbox.region",
      "us-west-2",
      { AWS_SANDBOX_REGION: "ap-northeast-1", AWS_REGION: "eu-west-1" },
      "ap-northeast-1",
    ],
    ["LOCAL_SANDBOX_IMAGE", "localSandbox.image", undefined, "local-image", "local-image"],
    ["QM_CORE_CONTAINER", "localSandbox.coreContainer", undefined, "core-1", "core-1"],
    ["DO_AGENTS_API_BASE_URL", "managedAgentsSandbox.apiBaseUrl", undefined, "https://do.test", "https://do.test"],
    ["DO_AGENTS_NAME_PREFIX", "managedAgentsSandbox.namePrefix", undefined, "do-p", "do-p"],
    ["DO_AGENTS_SIZE_SLUG", "managedAgentsSandbox.sizeSlug", undefined, "do-size", "do-size"],
    ["DO_AGENTS_SNAPSHOT_S3_BUCKET", "managedAgentsSandbox.snapshotS3Bucket", undefined, "do-homes", "do-homes"],
    ["DO_AGENTS_TEMPLATE", "managedAgentsSandbox.template", undefined, "do-t", "do-t"],
    ["E2B_NAME_PREFIX", "e2bSandbox.namePrefix", undefined, "e2b-p", "e2b-p"],
    ["E2B_PROXY", "e2bSandbox.proxy", undefined, "http://e2b-proxy:3128", "http://e2b-proxy:3128"],
    ["E2B_SNAPSHOT_S3_BUCKET", "e2bSandbox.snapshotS3Bucket", undefined, "e2b-homes", "e2b-homes"],
    ["E2B_TEMPLATE_ID", "e2bSandbox.templateId", undefined, "e2b-t", "e2b-t"],
    ["MODAL_APP_NAME", "modalSandbox.appName", undefined, "modal-app", "modal-app"],
    ["MODAL_ENVIRONMENT", "modalSandbox.environment", undefined, "modal-env", "modal-env"],
    ["MODAL_IMAGE", "modalSandbox.image", undefined, "modal-image", "modal-image"],
    ["MODAL_NAME_PREFIX", "modalSandbox.namePrefix", undefined, "modal-p", "modal-p"],
    ["MODAL_REGIONS", "modalSandbox.regions", undefined, "us-east, eu-west,", ["us-east", "eu-west"]],
    ["MODAL_SNAPSHOT_S3_BUCKET", "modalSandbox.snapshotS3Bucket", undefined, "modal-homes", "modal-homes"],
    [
      "PORTER_SANDBOX_BASE_URL",
      "porterSandbox.baseUrl",
      undefined,
      " https://porter.test/api ",
      "https://porter.test/api",
    ],
    ["PORTER_SANDBOX_HOME", "porterSandbox.homeDir", undefined, "/home/porter", "/home/porter"],
    [
      "KUBERNETES_SERVICE_HOST",
      "sandboxBackend",
      "local",
      { SANDBOX_BACKEND: "porter", PORTER_DEPLOY_API_TOKEN: "t", KUBERNETES_SERVICE_HOST: "10.0.0.1" },
      "porter",
    ],
    ["SMOLMACHINES_BASE_URL", "smolmachinesSandbox.baseUrl", undefined, "https://smol.test", "https://smol.test"],
    ["SMOLMACHINES_IMAGE", "smolmachinesSandbox.image", undefined, "smol-image", "smol-image"],
    ["SMOLMACHINES_NAME_PREFIX", "smolmachinesSandbox.namePrefix", undefined, "smol-p", "smol-p"],
    ["SMOLMACHINES_SNAPSHOT_S3_BUCKET", "smolmachinesSandbox.snapshotS3Bucket", undefined, "smol-homes", "smol-homes"],
    ["SPRITES_BASE_URL", "spritesSandbox.baseUrl", undefined, "https://sprites.test", "https://sprites.test"],
    ["SPRITES_NAME_PREFIX", "spritesSandbox.namePrefix", undefined, "sprites-p", "sprites-p"],
    ["SPRITES_SNAPSHOT_S3_BUCKET", "spritesSandbox.snapshotS3Bucket", undefined, "sprites-homes", "sprites-homes"],
    ["SUPERSERVE_BASE_URL", "superserveSandbox.baseUrl", undefined, " https://ss.test ", "https://ss.test"],
    ["SUPERSERVE_HOME_DIR", "superserveSandbox.homeDir", undefined, "/home/ss", "/home/ss"],
    ["SUPERSERVE_NAME_PREFIX", "superserveSandbox.namePrefix", undefined, "ss-p", "ss-p"],
  ]);
});

test("the Porter API address starts at PORTER_DEPLOY_URL, or at dashboard.porter.run when it is unset, and PORTER_SANDBOX_BASE_URL replaces the whole address", () => {
  const ids = { PORTER_DEPLOY_PROJECT_ID: "7", PORTER_DEPLOY_CLUSTER_ID: "9" };
  const baseUrl = (env: Record<string, string>) => loadConfig({ ...ids, ...env }).porterSandbox.baseUrl;
  assert.deepEqual(
    [
      baseUrl({}),
      baseUrl({ PORTER_DEPLOY_URL: "https://porter.test//" }),
      baseUrl({ PORTER_DEPLOY_URL: "https://porter.test", PORTER_SANDBOX_BASE_URL: "https://sandbox.test" }),
    ],
    [
      "https://dashboard.porter.run/api/v2/alpha/projects/7/clusters/9",
      "https://porter.test/api/v2/alpha/projects/7/clusters/9",
      "https://sandbox.test",
    ],
  );
});

test("each of 10 core text settings takes its default when unset and its value when set", () => {
  assertSettingRows(loadConfig, [
    ["DATABASE_POOL_CA_CERT", "databasePoolCaCert", undefined, "pool-ca", "pool-ca"],
    ["DATABASE_POOL_URL", "databasePoolUrl", undefined, "postgres://pool/x", "postgres://pool/x"],
    ["DEPLOY_GIT_DIR", "deployGitDir", `${loadConfig({}).dataDir}/deploy-git`, "/srv/deploy-git", "/srv/deploy-git"],
    ["GIT_SHA", "buildSha", undefined, "abc123", "abc123"],
    ["OPENROUTER_BASE_URL", "providerBaseUrls.openrouter", undefined, "https://or.test/v1", "https://or.test/v1"],
    ["PI_MODEL", "modelId", undefined, "model-a", "model-a"],
    ["PI_TITLE_MODEL", "titleModelId", undefined, "model-t", "model-t"],
    ["SECRETS_BACKEND", "secretsBackend", "env", { SECRETS_BACKEND: "aws", SECRETS_PREFIX: "qm-x-" }, "aws"],
    ["SECRETS_PREFIX", "secretsPrefix", "", " qm-x- ", "qm-x-"],
    ["SUGGESTED_ACTIVITIES_CONTEXT", "suggestedActivitiesContext", undefined, " a bakery ", "a bakery"],
  ]);
});

test("core refuses SECRETS_BACKEND aws without a SECRETS_PREFIX and a SECRETS_BACKEND it does not know", () => {
  assert.throws(() => loadConfig({ SECRETS_BACKEND: "aws" }), /requires a non-empty SECRETS_PREFIX/);
  assert.throws(() => loadConfig({ SECRETS_BACKEND: "vault" }), /SECRETS_BACKEND="vault" is not recognized/);
});

test("the memorable child process gets each of 17 listed environment settings as set, no unlisted one, core's database address when it has none of its own, and with none set only MEMORABLE_BACKEND qm", () => {
  const listed = {
    ALL_PROXY: "http://all:1",
    HOME: "/srv/home",
    HTTPS_PROXY: "http://https:1",
    HTTP_PROXY: "http://http:1",
    LANG: "ja_JP.UTF-8",
    LC_ALL: "C",
    MEMORABLE_API_KEY: "test-value",
    MEMORABLE_API_URL: "https://memorable.test",
    MEMORABLE_BACKEND: "cloud",
    MEMORABLE_DB_URL: "postgres://memorable.test/own",
    MEMORABLE_HOME: "/srv/memorable",
    NODE_EXTRA_CA_CERTS: "/srv/extra-ca",
    NO_PROXY: "localhost",
    PATH: "/srv/bin",
    SSL_CERT_DIR: "/srv/ca",
    SSL_CERT_FILE: "/srv/ca-file",
    TMPDIR: "/tmp/m",
  };
  const childEnv = (env: Record<string, string>) => {
    const provider = parseMemoryProviderConfig(
      JSON.stringify({
        providers: [{ id: "procedures", type: "memorable" }],
        routes: [{ provider: "procedures", scopes: ["personal"], capture: "automatic", manage: false }],
      }),
      env,
    )?.providers[0];
    return provider?.type === "memorable" ? provider.env : undefined;
  };
  assert.deepEqual(childEnv({ ...listed, UNLISTED_NOTE: "stays in core" }), listed);
  assert.deepEqual(childEnv({ DATABASE_URL: "postgres://core.test/amate" }), {
    MEMORABLE_BACKEND: "qm",
    MEMORABLE_DB_URL: "postgres://core.test/amate",
  });
  assert.deepEqual(childEnv({}), { MEMORABLE_BACKEND: "qm" });
});
