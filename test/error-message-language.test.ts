import "./support/auto-fake-sprites.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createInsecureTestServer } from "../src/api/server.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import { personalScope } from "../src/types.ts";
import { liveRunBinding, liveRunStore } from "./support/live-run.ts";

const SECRET = "test-capability-secret";

async function withServer(run: (send: Send) => Promise<void>, selfLabel?: string): Promise<void> {
  const built = buildApp(
    testConfig({
      dataDir: mkdtempSync(join(tmpdir(), "error-message-language-")),
      orgId: "default-org",
      capabilitySecret: SECRET,
      seedSkills: false,
    }),
  );
  if (selfLabel) await built.config.setBranding("org:default-org", { selfLabel });
  const server = createInsecureTestServer(built.app, {
    ...testCore(built),
    capabilitySecret: SECRET,
    runs: liveRunStore(),
  });
  server.listen(0);
  try {
    const base = `http://localhost:${(server.address() as AddressInfo).port}`;
    const cap = await mintCapabilityToken(
      {
        actorId: "alice@default-org",
        scopeId: personalScope("alice@default-org"),
        audienceScopeId: personalScope("alice@default-org"),
        aud: CONTROL_PLANE_AUD,
        internalAudience: true,
        exp: Date.now() + CAPABILITY_TTL_MS,
        ...liveRunBinding("alice@default-org"),
      } as never,
      SECRET,
    );
    await run(async (method, path, body, language) => {
      const headers: Record<string, string> = { "content-type": "application/json", "x-agent-capability": cap };
      if (language) headers["accept-language"] = language;
      const init: RequestInit = { method, headers, body };
      const res = await fetch(`${base}${path}`, init);
      return { status: res.status, json: await res.json() };
    });
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

type Send = (
  method: "PUT" | "POST",
  path: string,
  body: string,
  language?: string,
) => Promise<{ status: number; json: unknown }>;

test("a refusal that carries only a code answers with a sentence in the language the request asks for", async () => {
  await withServer(async (send) => {
    const body = JSON.stringify({ modelId: "claude-sonnet-5" });
    assert.deepEqual(await send("PUT", "/v1/runtime-config", body, "ja-JP,ja;q=0.9,en;q=0.8"), {
      status: 403,
      json: { error: "authority_required", message: "この操作には本人の権限が必要です。本人に操作を頼んでください。" },
    });
    assert.deepEqual(await send("PUT", "/v1/runtime-config", body, "en-US"), {
      status: 403,
      json: {
        error: "authority_required",
        message: "This step needs a person's own authority. Ask that person to do it.",
      },
    });
    assert.deepEqual(await send("PUT", "/v1/runtime-config", body), {
      status: 403,
      json: {
        error: "authority_required",
        message: "This step needs a person's own authority. Ask that person to do it.",
      },
    });
    assert.deepEqual(await send("PUT", "/v1/runtime-config", "1", "ja"), {
      status: 400,
      json: {
        error: "bad_request",
        message: "要求の形が正しくありません。ページを読み込み直してから、もう一度お試しください。",
      },
    });
  });
});

test("a refusal whose route wrote an English message answers in Japanese when the request asks for it", async () => {
  await withServer(async (send) => {
    const english =
      "This step needs a person's own authority, and this turn carries none: it is a bot's work, it has an external audience, or it is a conversation's own task.";
    assert.deepEqual(await send("POST", "/v1/apps/app-1/connectors", JSON.stringify({ connectors: [] }), "ja"), {
      status: 403,
      json: {
        error: "authority_required",
        message:
          "この操作には本人の権限が要りますが、このターンにはありません: ボットの仕事か、外部の人がいる場か、会話自身のタスクです。",
      },
    });
    assert.deepEqual(await send("POST", "/v1/apps/app-1/connectors", JSON.stringify({ connectors: [] }), "en"), {
      status: 403,
      json: { error: "authority_required", message: english },
    });
  });
});

test("a message without a translation keeps the names the caller sent, whatever the product is called", async () => {
  await withServer(async (send) => {
    for (const language of ["en", "ja"])
      assert.deepEqual(await send("POST", "/v1/environments/attach", JSON.stringify({ name: "QM" }), language), {
        status: 404,
        json: { error: "environment_not_found", message: 'no environment named "QM"' },
      });
  }, "Acme Desk");
});
