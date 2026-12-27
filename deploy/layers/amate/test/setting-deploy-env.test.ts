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

const RENDER = { DEPLOY_PROVIDER: "render", RENDER_API_KEY: " rnd_acme ", RENDER_WORKSPACE_ID: " tea-acme " };

test("the Render app-publishing settings hold the trimmed key and workspace their environment variables name", () => {
  assert.deepEqual(deploySettings(RENDER, undefined).renderDeploy, { apiKey: "rnd_acme", workspaceId: "tea-acme" });
});

test("publishing apps on Render is refused with the name of the setting that is missing or blank", () => {
  for (const name of ["RENDER_API_KEY", "RENDER_WORKSPACE_ID"])
    for (const value of [undefined, " "])
      assert.throws(() => deploySettings({ ...RENDER, [name]: value }, undefined), {
        message: `DEPLOY_PROVIDER=render requires ${name}`,
      });
});
