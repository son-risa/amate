import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const SCRIPT = new URL("../scripts/local-sandbox-build.sh", import.meta.url).pathname;
const source = readFileSync(SCRIPT, "utf8");

function resolve(vars: Record<string, string>, name: string): string {
  const assignments = source
    .split("\n")
    .filter((line) => /^[A-Z_]+="\$\{/.test(line))
    .join("\n");
  return execFileSync("bash", ["-c", `set -u; ${assignments}; printf '%s' "$${name}"`], {
    env: { PATH: process.env.PATH ?? "", ...vars },
    encoding: "utf8",
  });
}

test("the build platform stays amd64 unless it is asked to change", () => {
  assert.equal(
    resolve({}, "PLATFORM"),
    "linux/amd64",
    "deploy targets are amd64; an arm64 image built by default would be rejected on push",
  );
});

test("the platform can be overridden for a machine that cannot run amd64 natively", () => {
  assert.equal(resolve({ LOCAL_SANDBOX_PLATFORM: "linux/arm64" }, "PLATFORM"), "linux/arm64");
});

test("the container CLI is the one the core is configured to drive", () => {
  assert.equal(resolve({}, "DOCKER"), "docker");
  assert.equal(resolve({ LOCAL_SANDBOX_DOCKER_BIN: "podman" }, "DOCKER"), "podman");
});

test("the image tag follows the same variable the core reads", () => {
  assert.equal(resolve({}, "LOCAL_TAG"), "qm-sandbox-local:latest");
  assert.equal(resolve({ LOCAL_SANDBOX_IMAGE: "custom:tag" }, "LOCAL_TAG"), "custom:tag");
});

test("Fly's remote builder is only used for the architecture it can produce", () => {
  assert.match(
    source,
    /command -v flyctl[\s\S]*?\[\[ "\$\{PLATFORM\}" == "linux\/amd64" \]\]/,
    "the remote builder emits amd64; pulling another platform from it would fail",
  );
  assert.match(source, /skipping Fly's remote builder: it produces amd64 only/);
});

test("a non-amd64 build says out loud that it cannot be deployed", () => {
  assert.match(source, /for running sandboxes on this machine only/);
  assert.match(source, /do not push this image to a registry/);
});

test("every container invocation goes through the configured CLI", () => {
  const calls = source.match(/^\s*(?:"\$\{DOCKER\}"|docker)\s+(?:build|pull|tag)\b/gm) ?? [];
  assert.ok(calls.length >= 4, `expected the build/pull/tag calls, saw ${calls.length}`);
  for (const call of calls) {
    assert.match(call, /"\$\{DOCKER\}"/, `${call.trim()} bypasses LOCAL_SANDBOX_DOCKER_BIN`);
  }
});

test("the build tells the Dockerfile which architecture to fetch binaries for", () => {
  assert.equal(resolve({}, "TARGETARCH"), "amd64");
  assert.equal(resolve({ LOCAL_SANDBOX_PLATFORM: "linux/arm64" }, "TARGETARCH"), "arm64");
  assert.match(
    source,
    /--build-arg "TARGETARCH=\$\{TARGETARCH\}"/,
    "only BuildKit fills TARGETARCH in; the classic builder leaves it empty and fly/Dockerfile exits 1",
  );
});
