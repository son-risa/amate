import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../../../../src/config.ts";
import { deploySettings } from "../../../../src/deploy/deploy-settings.ts";
import { assertSettingRows } from "./setting-pairs.ts";

test("the AWS app-publishing settings hold what their environment variables say, and the region falls back from the publishing one to AWS_REGION, AWS_DEFAULT_REGION and us-west-2", () => {
  const role = "arn:aws:iam::123456789012:role/apps";
  const connectors = ["arn:aws:lambda:us-east-2:123456789012:a", "arn:aws:lambda:us-east-2:123456789012:b"];
  assertSettingRows(loadConfig, [
    ["AWS_DEPLOY_DATA_BUCKET", "awsDeploy.dataBucket", undefined, "acme-app-data", "acme-app-data"],
    ["AWS_DEPLOY_DATA_PREFIX", "awsDeploy.dataPrefix", undefined, "apps/", "apps/"],
    ["AWS_DEPLOY_DATA_ROLE_ARN", "awsDeploy.dataRoleArn", undefined, role, role],
    [
      "AWS_DEPLOY_EGRESS_CONNECTORS",
      "awsDeploy.egressConnectorArns",
      undefined,
      ` ${connectors[0]} ,, ${connectors[1]}`,
      connectors,
    ],
    ["AWS_DEPLOY_EXEC_ROLE_ARN", "awsDeploy.executionRoleArn", undefined, role, role],
    ["AWS_DEPLOY_IMAGE", "awsDeploy.imageIdentifier", "qm-microvm-sandbox", " acme-image ", "acme-image"],
    ["AWS_DEPLOY_IMAGE_VERSION", "awsDeploy.imageVersion", undefined, "7", "7"],
    ["AWS_DEPLOY_PROFILE", "awsDeploy.profile", undefined, "acme-apps", "acme-apps"],
    ["AWS_DEFAULT_REGION", "awsDeploy.region", "us-west-2", "eu-west-1", "eu-west-1"],
    ["AWS_DEFAULT_REGION", "awsSandbox.region", "us-west-2", "eu-west-1", "eu-west-1"],
    [
      "AWS_REGION",
      "awsDeploy.region",
      "us-west-2",
      { AWS_REGION: "us-east-2", AWS_DEFAULT_REGION: "eu-west-1" },
      "us-east-2",
    ],
    [
      "AWS_REGION",
      "awsSandbox.region",
      "us-west-2",
      { AWS_REGION: "us-east-2", AWS_DEFAULT_REGION: "eu-west-1" },
      "us-east-2",
    ],
    [
      "AWS_DEPLOY_REGION",
      "awsDeploy.region",
      "us-west-2",
      { AWS_DEPLOY_REGION: "ap-northeast-1", AWS_REGION: "us-east-2" },
      "ap-northeast-1",
    ],
  ]);
});

test("the Fly and Porter app-publishing settings hold what their environment variables say and are absent when unset", () => {
  const uri = "http://169.254.170.2/v4/abc";
  assertSettingRows(loadConfig, [
    ["ECS_CONTAINER_METADATA_URI_V4", "flyDeploy.metadataUri", undefined, uri, uri],
    ["FLY_REGION", "flyDeploy.region", undefined, "nrt", "nrt"],
    ["PORTER_SANDBOX_NAME_PREFIX", "porterDeploy.namePrefix", undefined, " acme ", "acme"],
    ["PORTER_SANDBOX_NAME_PREFIX", "porterSandbox.namePrefix", undefined, " acme ", "acme"],
  ]);
});

const RENDER = {
  DEPLOY_PROVIDER: "render",
  RENDER_WORKSPACE_ID: "tea-acme",
  RENDER_DEPLOY_REPO: "https://github.com/acme/qm",
  RENDER_DEPLOY_BRANCH: "main",
  GIT_SHA: "a".repeat(40),
  RENDER_MINIO_SERVICE_ID: "srv-minio",
  RENDER_PROJECT_ID: "prj-acme",
  RENDER_ENVIRONMENT_ID: "evm-acme",
};

test("the Render app-publishing settings hold the source, project, environment and MinIO service their environment variables name", () => {
  const { source, projectId, environmentId, minioServiceId } = deploySettings(RENDER, undefined).renderDeploy;
  assert.deepEqual(
    { source, projectId, environmentId, minioServiceId },
    {
      source: { repo: "https://github.com/acme/qm", branch: "main", commit: "a".repeat(40) },
      projectId: "prj-acme",
      environmentId: "evm-acme",
      minioServiceId: "srv-minio",
    },
  );
});

test("publishing apps on Render is refused with the name of the setting that is missing or malformed", () => {
  const refusal = (changes: Record<string, string | undefined>): string => {
    try {
      deploySettings({ ...RENDER, ...changes }, undefined);
      return "accepted";
    } catch (error) {
      return (error as Error).message;
    }
  };
  const needsSource = "DEPLOY_PROVIDER=render requires RENDER_DEPLOY_REPO, RENDER_DEPLOY_BRANCH, and GIT_SHA";
  const together = "RENDER_DEPLOY_REPO and RENDER_DEPLOY_BRANCH must be set together";
  assert.deepEqual(
    {
      noRepo: refusal({ RENDER_DEPLOY_REPO: undefined }),
      noBranch: refusal({ RENDER_DEPLOY_BRANCH: undefined }),
      noSource: refusal({ RENDER_DEPLOY_REPO: undefined, RENDER_DEPLOY_BRANCH: undefined }),
      badRepo: refusal({ RENDER_DEPLOY_REPO: "http://example.com/acme/qm" }),
      badBranch: refusal({ RENDER_DEPLOY_BRANCH: "a..b" }),
      noMinio: refusal({ RENDER_MINIO_SERVICE_ID: undefined }),
      badMinio: refusal({ RENDER_MINIO_SERVICE_ID: "minio" }),
      noProject: refusal({ RENDER_PROJECT_ID: undefined }),
      badProject: refusal({ RENDER_PROJECT_ID: "acme" }),
      noEnvironment: refusal({ RENDER_ENVIRONMENT_ID: undefined }),
      badEnvironment: refusal({ RENDER_ENVIRONMENT_ID: "acme" }),
    },
    {
      noRepo: together,
      noBranch: together,
      noSource: needsSource,
      badRepo: "RENDER_DEPLOY_REPO must be an HTTPS GitHub repository URL without credentials",
      badBranch: "RENDER_DEPLOY_BRANCH must be a valid Git branch name",
      noMinio: "DEPLOY_PROVIDER=render requires RENDER_MINIO_SERVICE_ID",
      badMinio: "DEPLOY_PROVIDER=render requires RENDER_MINIO_SERVICE_ID",
      noProject: "DEPLOY_PROVIDER=render requires RENDER_PROJECT_ID",
      badProject: "RENDER_PROJECT_ID must be a project ID (prj-...)",
      noEnvironment: "DEPLOY_PROVIDER=render requires RENDER_ENVIRONMENT_ID",
      badEnvironment: "RENDER_ENVIRONMENT_ID must be an environment ID (evm-...)",
    },
  );
});
