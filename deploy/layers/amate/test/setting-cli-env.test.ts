import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { githubTrustSubject } from "../../../../cli/src/backends/aws-github-trust.ts";
import { awsDoctor } from "../../../../cli/src/backends/aws.ts";
import type { QmConfig } from "../../../../cli/src/config.ts";
import { deploymentDir } from "../../../../cli/src/state.ts";
import { setEnv, tempDir } from "../../../../cli/test/fly-fixture.ts";

const ACCOUNT = "123456789012";
const ROLE = `arn:aws:iam::${ACCOUNT}:role/acme-deploy`;
const config: QmConfig = {
  contract: 1,
  orgId: "acme",
  publicUrl: "https://agent.acme.example",
  target: "aws",
  services: ["core"],
  plugins: [],
  skills: [],
  env: {},
  imageOverrides: {},
  aws: {
    accountId: ACCOUNT,
    region: "us-west-2",
    cluster: "acme-qm",
    deployRoleArn: ROLE,
    secretsPrefix: "acme/qm/",
    imageLabel: "release",
    networking: { cloudMapNamespace: "acme.internal" },
    services: { core: { ecrRepository: "acme-core", ecsService: "acme-core", cpu: 2048, memory: 4096 } },
  },
};

function fakeAws(path: string, account: string, caller = ""): string {
  const trust = {
    Effect: "Allow",
    Action: "sts:AssumeRoleWithWebIdentity",
    Principal: { Federated: `arn:aws:iam::${ACCOUNT}:oidc-provider/token.actions.githubusercontent.com` },
    Condition: {
      StringEquals: {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub": "repo:acme/qm:ref:refs/heads/main",
      },
    },
  };
  const role = JSON.stringify({ Role: { Arn: ROLE, AssumeRolePolicyDocument: { Statement: [trust] } } });
  writeFileSync(
    path,
    `#!/bin/sh
case "$*" in
  *"get-caller-identity --query Account"*) echo ${account} ;;
  *get-caller-identity*) echo '${JSON.stringify({ Arn: caller })}' ;;
  *"iam get-role"*) echo '${role}' ;;
  *) echo "not faked" >&2; exit 1 ;;
esac
`,
  );
  chmodSync(path, 0o755);
  return path;
}

const doctorFailure = async (dir: string): Promise<string> => {
  try {
    await awsDoctor(config, dir);
    return "";
  } catch (error) {
    return (error as Error).message;
  }
};

test("the CLI keeps its deployment state under XDG_CONFIG_HOME, or under ~/.config when it is unset", (t) => {
  setEnv(t, "XDG_CONFIG_HOME", "/srv/config");
  assert.equal(deploymentDir("acme"), "/srv/config/qm/deployments/acme");
  delete process.env.XDG_CONFIG_HOME;
  assert.equal(deploymentDir("acme"), join(homedir(), ".config/qm/deployments/acme"));
});

test("the CLI calls the AWS program named by AWS_BIN, or aws on the PATH when it is unset", async (t) => {
  const dir = tempDir(t);
  fakeAws(join(dir, "aws"), "111111111111");
  setEnv(t, "AWS_BIN", fakeAws(join(dir, "other-aws"), "222222222222"));
  setEnv(t, "PATH", `${dir}:${process.env.PATH}`);
  assert.match(await doctorFailure(dir), /authenticated to AWS account 222222222222/);
  delete process.env.AWS_BIN;
  assert.match(await doctorFailure(dir), /authenticated to AWS account 111111111111/);
});

test("the deploy role's expected GitHub repository is GITHUB_REPOSITORY, or the one in terraform.tfvars when it is unset", (t) => {
  const dir = tempDir(t);
  mkdirSync(join(dir, "infra"));
  writeFileSync(join(dir, "infra", "terraform.tfvars"), 'github_repository = "acme/vendored"\n');
  setEnv(t, "GITHUB_REPOSITORY", "acme/from-env");
  assert.equal(githubTrustSubject(dir), "repo:acme/from-env:ref:refs/heads/main");
  delete process.env.GITHUB_REPOSITORY;
  assert.equal(githubTrustSubject(dir), "repo:acme/vendored:ref:refs/heads/main");
});

test("qm doctor on AWS requires the caller to be the deploy role only when GITHUB_ACTIONS is true", async (t) => {
  const dir = tempDir(t);
  const wrongCaller = /workflow is not actually running as the configured deploy role/;
  const asCaller = (role: string): string =>
    fakeAws(join(dir, "aws-fake"), ACCOUNT, `arn:aws:sts::${ACCOUNT}:assumed-role/${role}/run`);
  setEnv(t, "AWS_BIN", asCaller("someone-else"));
  setEnv(t, "GITHUB_REPOSITORY", "acme/qm");
  setEnv(t, "GITHUB_ACTIONS", "true");
  assert.match(await doctorFailure(dir), wrongCaller);
  asCaller("acme-deploy");
  assert.doesNotMatch(await doctorFailure(dir), /deploy role/);
  asCaller("someone-else");
  delete process.env.GITHUB_ACTIONS;
  assert.doesNotMatch(await doctorFailure(dir), /deploy role/);
});
