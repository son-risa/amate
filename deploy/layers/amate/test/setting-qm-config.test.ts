import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CliError } from "../../../../cli/src/log.ts";
import { loadConfigAt, parseConfigJson } from "../../../../cli/src/config.ts";
import { renderScaffold } from "../../../../cli/src/provider-scaffold.ts";

type Raw = Record<string, unknown>;

const docker: Raw = {
  contract: 1,
  orgId: "acme",
  publicUrl: "http://localhost:8080",
  target: "docker",
  services: ["core"],
};
const aws: Raw = {
  ...docker,
  target: "aws",
  publicUrl: "https://agent.acme.example",
  env: { core: { AWS_DEPLOY_IMAGE: "acme-sandbox" } },
  aws: {
    accountId: "123456789012",
    region: "us-west-2",
    cluster: "acme",
    deployRoleArn: "arn:aws:iam::123456789012:role/deploy",
    secretsPrefix: "acme/",
    imageLabel: "release",
    networking: { cloudMapNamespace: "acme.internal" },
    services: { core: { ecrRepository: "core", ecsService: "acme-core", cpu: 512, memory: 1024 } },
  },
};
const render = parseConfigJson(
  renderScaffold.renderConfig("acme", "anthropic", "resend", { repo: "https://github.com/acme/qm", branch: "main" }),
) as Raw & { render: Raw };
render.render.workspaceId = "tea-acme";
const screen: Raw = {
  ...docker,
  securityScreen: {
    mode: "observe",
    classifier: "proxy",
    provider: "acme-screen",
    endpoint: "https://screen.example.test/v1",
  },
  secretEnv: { core: { SECURITY_SCREEN_PROXY_TOKEN: "EXAMPLE_SCREEN_TOKEN" } },
};
const DIGEST = `ubuntu@sha256:${"a".repeat(64)}`;

const withPaths = (base: Raw, values: Record<string, unknown>): Raw => {
  const raw = structuredClone(base);
  for (const [path, value] of Object.entries(values)) {
    const keys = path.split(".");
    let node = raw;
    for (const key of keys.slice(0, -1)) node = (node[key] ??= {}) as Raw;
    node[keys.at(-1)!] = value;
  }
  return raw;
};

const refusal = (raw: Raw): string | undefined => {
  const dir = mkdtempSync(join(tmpdir(), "qm-config-"));
  const file = join(dir, "qm.config.jsonc");
  try {
    writeFileSync(file, JSON.stringify(raw));
    loadConfigAt(file);
    return undefined;
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    return error.message.replace(file, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const names = (message: string | undefined, path: string): boolean => message?.includes(path) ?? false;

const URL_BADS = [
  5,
  " ",
  "not a url",
  "ftp://x",
  "https://a.example/x",
  "https://a.example/?q",
  "https://a.example/#h",
  "https://u@a.example",
  "https://:p@a.example",
  "https://a.example.",
];
const NAME_BADS = (tooLong: number, pattern: string): unknown[] => [5, "", "a".repeat(tooLong), pattern];

test("the CLI refuses a qm.config.jsonc whose field is outside its type or range, naming that field, for each of 38 fields of the deployment config and each condition of its check; accepts another valid value for it; and names no other of these fields", () => {
  const rows: [path: string, base: Raw, bads: unknown[], good: Record<string, unknown>][] = [
    ["apiUrl", docker, URL_BADS, { apiUrl: "https://api.acme.example" }],
    [
      "aws.accountId",
      aws,
      [5, "", "123"],
      { "aws.accountId": "210987654321", "aws.deployRoleArn": "arn:aws:iam::210987654321:role/deploy" },
    ],
    ["aws.alb", aws, [...NAME_BADS(33, "-x"), "internal-x"], { "aws.alb": "acme-alb" }],
    ["aws.backgroundWorkControl", aws, ["yes"], { "aws.backgroundWorkControl": true }],
    ["aws.cluster", aws, NAME_BADS(50, "Acme"), { "aws.cluster": "acme-two" }],
    ["aws.dbInstanceClass", aws, [5, "", "big"], { "aws.dbInstanceClass": "db.t4g.small" }],
    ["aws.dbRetentionMinDays", aws, ["7", 1.5, -1, 36], { "aws.dbRetentionMinDays": 35 }],
    [
      "aws.deployBranch",
      aws,
      [5, "", "a b", "refs/heads/x", "a..b", "a//b", ".a", "a.", "a.lock"],
      { "aws.deployBranch": "main" },
    ],
    ["aws.deployEnvironment", aws, [5, "", "-a"], { "aws.deployEnvironment": "production" }],
    ["aws.imageLabel", aws, NAME_BADS(129, "-x"), { "aws.imageLabel": "stable" }],
    [
      "aws.networking.cloudMapNamespace",
      aws,
      [5, "", `${"a".repeat(62)}.`.repeat(4) + "aa", "a..b", "a".repeat(64), "a_b"],
      { "aws.networking.cloudMapNamespace": "acme2.internal" },
    ],
    [
      "aws.objectStoreBucket",
      aws,
      [...NAME_BADS(64, "A_B"), "ab", "a..b", "1.2.3.4"],
      { "aws.objectStoreBucket": "acme-objects" },
    ],
    ["aws.predeployDbSnapshot", aws, ["yes"], { "aws.predeployDbSnapshot": false }],
    ["aws.rdsInstance", aws, [...NAME_BADS(64, "Bad_Name"), "a--b"], { "aws.rdsInstance": "acme-db" }],
    ["aws.region", aws, [5, "", "cn-north-1"], { "aws.region": "eu-west-1" }],
    ["aws.secretsPrefix", aws, [5, "", "a b"], { "aws.secretsPrefix": "acme2/" }],
    ["aws.sharedAlb", aws, ["yes", true], { "aws.sharedAlb": true, "aws.alb": "acme-alb" }],
    ["basePort", docker, ["9000", 1.5, 0], { basePort: 9000 }],
    ["contract", docker, ["1", 2], { contract: 1 }],
    ["modelProvider", docker, [5, "nope"], { modelProvider: "openai" }],
    ["orgId", docker, [5, "Acme"], { orgId: "acme-two" }],
    ["publicUrl", docker, URL_BADS, { publicUrl: "http://localhost:9090" }],
    ["render.appRegion", render, [5, "mars"], { "render.appRegion": "ohio" }],
    ["render.postgresDiskSizeGB", render, ["10", 1.5, 0, 7], { "render.postgresDiskSizeGB": 15 }],
    ["render.region", render, [5, "mars"], { "render.region": "frankfurt" }],
    ["render.source.branch", render, [5, "", "a..b"], { "render.source.branch": "release" }],
    [
      "render.source.repo",
      render,
      [
        5,
        "not a url",
        "http://github.com/acme/qm",
        "https://gitlab.com/acme/qm",
        "https://u!@github.com/acme/qm",
        "https://:p!@github.com/acme/qm",
        "https://github.com/acme/qm?x",
        "https://github.com/acme/qm#x",
        "https://github.com/acme",
        "https://github.com/acme/q~m",
      ],
      { "render.source.repo": "https://github.com/acme/other" },
    ],
    ["render.storage.diskSizeGB", render, ["10", 1.5, 0], { "render.storage.diskSizeGB": 20 }],
    ["render.workspaceId", render, [5, "x"], { "render.workspaceId": "usr-abc" }],
    ["sandbox.app", docker, [5, " "], { "sandbox.app": "acme-sbx" }],
    ["sandbox.backend", docker, [5, "nope"], { "sandbox.backend": "sprites" }],
    ["sandbox.baseImage", docker, [5, " ", "ubuntu"], { "sandbox.baseImage": DIGEST }],
    ["securityScreen.classifier", screen, [5, "nope"], { "securityScreen.classifier": "proxy" }],
    [
      "securityScreen.endpoint",
      screen,
      [5, "not a url", "http://x", ...URL_BADS.slice(6)],
      { "securityScreen.endpoint": "https://other.example.test" },
    ],
    ["securityScreen.mode", screen, [5, "nope"], { "securityScreen.mode": "enforce" }],
    [
      "securityScreen.provider",
      screen,
      [...NAME_BADS(64, "Bad_Name"), "surface", "origin"],
      { "securityScreen.provider": "other" },
    ],
    ["services", docker, ["core"], { services: ["core", "slack"] }],
    ["target", docker, [5, "nope"], { target: "fly" }],
  ];
  const fields = rows.map(([path]) => path);
  const cases = rows.flatMap(([path, base, bads, good]) =>
    bads.map(
      (bad) =>
        [
          `${path} = ${JSON.stringify(bad)}`,
          fields.filter((other) => other !== path && !(other in good)),
          path,
          withPaths(base, { [path]: bad }),
        ] as const,
    ),
  );
  assert.deepEqual([docker, aws, render, screen].map(refusal), [undefined, undefined, undefined, undefined]);
  assert.deepEqual(
    Object.fromEntries(rows.map(([path, base, , good]) => [path, refusal(withPaths(base, good))])),
    Object.fromEntries(rows.map(([path]) => [path, undefined])),
  );
  assert.deepEqual(
    Object.fromEntries(
      cases.map(([key, others, path, raw]) => {
        const message = refusal(raw);
        return [key, names(message, path) && !others.some((other) => names(message, other)) ? true : message];
      }),
    ),
    Object.fromEntries(cases.map(([key]) => [key, true])),
  );
});
