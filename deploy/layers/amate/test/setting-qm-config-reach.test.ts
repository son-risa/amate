import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deploymentStateKey, deployLocksTable } from "../../../../cli/src/aws-lease.ts";
import { awsTargetGroupName } from "../../../../cli/src/backends/aws-routing-checks.ts";
import { renderTaskDefinition } from "../../../../cli/src/backends/aws.ts";
import { createRenderBackend } from "../../../../cli/src/backends/render.ts";
import { runChecks } from "../../../../cli/src/commands/check.ts";
import { loadConfigAt, parseConfigJson, type QmConfig } from "../../../../cli/src/config.ts";
import { renderScaffold } from "../../../../cli/src/provider-scaffold.ts";
import { computedSecrets } from "../../../../cli/src/secrets.ts";
import { terraformVars } from "../../../../cli/src/terraform.ts";
import { captureOutputAsync } from "../../../../cli/test/console-capture.ts";

type Raw = Record<string, unknown>;

const docker: Raw = {
  contract: 1,
  orgId: "acme",
  publicUrl: "http://localhost:8080",
  target: "docker",
  services: ["core"],
};
const core = { ecrRepository: "qm-core", ecsService: "acme-core", cpu: 512, memory: 1024 };
const linear = { ecrRepository: "qm-linear", ecsService: "acme-linear", cpu: 256, memory: 512, architecture: "arm64" };
const awsBlock = {
  accountId: "123456789012",
  region: "us-west-2",
  cluster: "acme",
  deployRoleArn: "arn:aws:iam::123456789012:role/deploy",
  secretsPrefix: "acme/",
  imageLabel: "release",
  networking: { cloudMapNamespace: "acme.internal" },
  services: { core, linear },
};
const aws: Raw = {
  ...docker,
  target: "aws",
  publicUrl: "https://agent.acme.example",
  env: { core: { AWS_DEPLOY_IMAGE: "acme-sandbox" } },
  plugins: [{ name: "linear", image: "ghcr.io/acme/linear:1" }],
  aws: awsBlock,
};

function deployment(t: TestContext): (raw: Raw) => { config: QmConfig; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "qm-config-reach-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (raw) => {
    const file = join(dir, "qm.config.jsonc");
    writeFileSync(file, JSON.stringify(raw));
    return { config: loadConfigAt(file).config, dir };
  };
}

const terraformServices = (config: QmConfig): Record<string, Raw> =>
  JSON.parse(terraformVars(config).match(/^services\s*= (\{[\s\S]*?^\})/m)![1]!);

test("the services, networking and deploymentState of the aws block reach Terraform, the task definitions, the target group and the deploy lease, and an unset optional field takes its default", (t) => {
  const load = deployment(t);
  const reached = (changes: Raw, linearChanges: Raw) => {
    const services = { core, linear: { ...linear, ...linearChanges } };
    const { config } = load({ ...aws, aws: { ...awsBlock, ...changes, services } });
    const task = renderTaskDefinition(config, "linear", `repo@sha256:${"a".repeat(64)}`);
    const environment = task.containerDefinitions[0]!.environment as Array<{ name: string; value: string }>;
    const terraform = terraformServices(config).linear!;
    return {
      coreUrl: environment.find(({ name }) => name === "CORE_API_URL")?.value,
      ecr: terraform.ecr_repository,
      ecs: [terraform.ecs_service, task.family],
      size: [terraform.cpu, terraform.memory, task.cpu, task.memory],
      publicPaths: terraform.public_paths,
      assumeRoleArns: terraform.assume_role_arns,
      targetGroup: awsTargetGroupName(config, "linear"),
      locksTable: deployLocksTable(config.aws!),
      leaseKey: deploymentStateKey(config.aws!, "deploy"),
    };
  };
  assert.deepEqual(reached({}, {}), {
    coreUrl: "http://core.acme.internal:8080",
    ecr: "qm-linear",
    ecs: ["acme-linear", "acme-linear"],
    size: [256, 512, "256", "512"],
    publicPaths: undefined,
    assumeRoleArns: undefined,
    targetGroup: "acme-line-cd178d",
    locksTable: "acme-deploy-locks",
    leaseKey: "deploy",
  });
  const role = "arn:aws:iam::111122223333:role/model-gateway";
  assert.deepEqual(
    reached(
      {
        networking: { cloudMapNamespace: "beta.internal" },
        deploymentState: { table: "shared-locks", namespace: "acme" },
      },
      {
        ecrRepository: "other-repository",
        ecsService: "other-service",
        cpu: 1024,
        memory: 2048,
        publicPaths: ["/linear/*"],
        assumeRoleArns: [role],
        targetGroup: "other-target",
      },
    ),
    {
      coreUrl: "http://core.beta.internal:8080",
      ecr: "other-repository",
      ecs: ["other-service", "other-service"],
      size: [1024, 2048, "1024", "2048"],
      publicPaths: ["/linear/*"],
      assumeRoleArns: [role],
      targetGroup: "other-target",
      locksTable: "shared-locks",
      leaseKey: "acme/deploy",
    },
  );
});

test("the CLI refuses an AWS deployment file that leaves out the aws block or a required part of it, naming that part", (t) => {
  const load = deployment(t);
  const refusal = (raw: Raw): string => {
    try {
      load(raw);
      return "accepted";
    } catch (error) {
      return (error as Error).message.replace(/^.*?qm\.config\.jsonc: /, "");
    }
  };
  const block = (changes: Raw): Raw => ({ ...aws, aws: { ...awsBlock, ...changes } });
  const without = (field: string): Raw => block({ services: { core, linear: { ...linear, [field]: undefined } } });
  const stateMessage = '"aws.deploymentState" requires a valid DynamoDB table name and a lowercase company namespace';
  assert.deepEqual(
    {
      complete: refusal(aws),
      aws: refusal({ ...aws, aws: undefined }),
      networking: refusal(block({ networking: undefined })),
      services: refusal(block({ services: undefined })),
      enabledService: refusal(block({ services: { linear } })),
      ecrRepository: refusal(without("ecrRepository")),
      ecsService: refusal(without("ecsService")),
      cpu: refusal(without("cpu")),
      memory: refusal(without("memory")),
      table: refusal(block({ deploymentState: { namespace: "acme" } })),
      namespace: refusal(block({ deploymentState: { table: "shared-locks" } })),
    },
    {
      complete: "accepted",
      aws: 'target "aws" requires an "aws" block',
      networking: '"aws.networking" must be an object',
      services: '"aws.services" must be an object keyed by service name',
      enabledService: '"aws.services.core" is required because core is enabled',
      ecrRepository: '"aws.services.linear.ecrRepository" must be a non-empty string',
      ecsService: '"aws.services.linear.ecsService" must be a non-empty string',
      cpu: '"aws.services.linear.cpu" must be a positive integer',
      memory: '"aws.services.linear.memory" must be a positive integer',
      table: stateMessage,
      namespace: stateMessage,
    },
  );
});

test("the Render plans of qm.config.jsonc size core, the other services, Postgres and MinIO, and each unset plan takes its default", async (t) => {
  const load = deployment(t);
  const base = parseConfigJson(
    renderScaffold.renderConfig("acme", "anthropic", "resend", { repo: "https://github.com/acme/qm", branch: "main" }),
  ) as Raw & { render: Raw };
  const planned = async (plans: Raw): Promise<Record<string, string | undefined>> => {
    const {
      corePlan: _core,
      servicePlan: _service,
      postgresPlan: _postgres,
      storage: _storage,
      ...render
    } = base.render;
    const { config, dir: configDir } = load({
      ...base,
      plugins: [{ name: "reports" }],
      render: { ...render, workspaceId: "tea-acme", ...plans },
    });
    mkdirSync(join(configDir, "plugins", "reports"), { recursive: true });
    writeFileSync(join(configDir, "plugins", "reports", "Dockerfile"), "FROM scratch\n");
    const backend = createRenderBackend({
      config,
      configPath: join(configDir, "qm.config.jsonc"),
      configDir,
      sandboxDir: join(configDir, "sandbox"),
      target: config.target,
    });
    const output = (await captureOutputAsync(() => backend.up({ dryRun: true }))).join("\n");
    const plan = (name: string): string | undefined => output.match(new RegExp(`${name}: \\w+, ([^,]+),`))?.[1];
    return {
      core: plan("core"),
      reports: plan("reports"),
      minio: plan("minio"),
      postgres: output.match(/Postgres \((.+)\)/)?.[1],
    };
  };
  assert.deepEqual(await planned({}), {
    core: "2c-4g",
    reports: "0.5c-512mb",
    minio: "0.5c-512mb",
    postgres: "0.5c-1g",
  });
  assert.deepEqual(
    await planned({
      corePlan: "4c-8g",
      servicePlan: "1c-2g",
      postgresPlan: "1c-4g",
      storage: { plan: "2c-4g" },
    }),
    { core: "4c-8g", reports: "1c-2g", minio: "2c-4g", postgres: "1c-4g" },
  );
});

test("a plugin's declared secret is delivered to that plugin, required and described by its plugin unless the entry says otherwise", (t) => {
  const { config } = deployment(t)({
    ...docker,
    plugins: [
      {
        name: "linear",
        image: "ghcr.io/acme/linear:1",
        secrets: [
          { name: "LINEAR_TOKEN" },
          { name: "LINEAR_WEBHOOK_SECRET", required: false, description: "Signs Linear webhooks." },
        ],
      },
    ],
  });
  assert.deepEqual(
    computedSecrets(config)
      .filter(({ name }) => name.startsWith("LINEAR_"))
      .map(({ name, services, required, description }) => ({ name, services, required, description })),
    [
      {
        name: "LINEAR_TOKEN",
        services: ["linear"],
        required: true,
        description: "Secret used by the linear plugin.",
      },
      {
        name: "LINEAR_WEBHOOK_SECRET",
        services: ["linear"],
        required: false,
        description: "Signs Linear webhooks.",
      },
    ],
  );
});

test("qm check accepts a skills entry that is a directory and refuses one that is missing or a file", (t) => {
  const load = deployment(t);
  const problems = (skill: string): string => {
    const { config, dir } = load({ ...docker, skills: [skill] });
    mkdirSync(join(dir, "support"), { recursive: true });
    writeFileSync(join(dir, "notes.md"), "notes\n");
    try {
      runChecks(config, dir, join(dir, "sandbox"), { report: false });
      return "accepted";
    } catch (error) {
      return (error as Error).message;
    }
  };
  assert.equal(problems("./support"), "accepted");
  assert.match(problems("./missing"), /config\.skills: "\.\/missing" does not resolve to a directory/);
  assert.match(problems("./notes.md"), /config\.skills: "\.\/notes\.md" does not resolve to a directory/);
});

test("the CLI refuses SECURITY_SCREEN_BACKEND in env.core or secretEnv.core, naming securityScreen as its owner", (t) => {
  const load = deployment(t);
  const owned = /core\.SECURITY_SCREEN_BACKEND.*managed by securityScreen/;
  assert.throws(() => load({ ...docker, env: { core: { SECURITY_SCREEN_BACKEND: "model" } } }), owned);
  assert.throws(() => load({ ...docker, secretEnv: { core: { SECURITY_SCREEN_BACKEND: "SCREEN_BACKEND" } } }), owned);
});
