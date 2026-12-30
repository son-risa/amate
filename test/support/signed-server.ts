import { after, before } from "node:test";
import { randomUUID } from "node:crypto";
import { createServer } from "../../src/api/server.ts";
import {
  CAPABILITY_TTL_MS,
  CONTROL_PLANE_AUD,
  mintCapabilityToken,
  type CapabilityClaims,
} from "../../src/auth/capability-token.ts";
import type { Config } from "../../src/config.ts";
import { createSelfApiCall } from "../../src/tools/self-api.ts";
import { personalScope, type ScopeId } from "../../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./build-app.ts";
import { portalSigner } from "./browser-session.ts";
import { close, listen } from "./http-server.ts";
import { testConfig } from "./test-config.ts";

export type Json = Record<string, any>;

interface Options {
  config?: Partial<Config>;
  app?: Parameters<typeof buildApp>[1];
  server?: Partial<Parameters<typeof createServer>[1]>;
}

export function signedServer(name: string, options: Options = {}) {
  const signingSecret = `${name}-source`.repeat(3);
  const capabilitySecret = `${name}-agent`.repeat(3);
  const identitySecret = `${name}-person`.repeat(3);
  const sign = portalSigner(signingSecret, identitySecret);
  const config = testConfig({ signingSecret, capabilitySecret, ...options.config });
  const built = stopAtEnd(buildApp(config, options.app));
  const server = createServer(built.app, {
    ...testCore(built),
    signingSecret,
    capabilitySecret,
    portalIdentitySecret: identitySecret,
    requireSignedPortalIdentity: true,
    ...options.server,
  });
  let base = "";

  before(async () => {
    base = await listen(server);
  });

  after(async () => {
    await close(server);
  });

  async function send(method: string, path: string, headers: Record<string, string>, raw?: string) {
    const res = await fetch(`${base}${path}`, { method, headers, ...(raw ? { body: raw } : {}) });
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text) as Json };
  }

  function signed(
    person: string | null,
    method: string,
    path: string,
    body?: Json,
    extra: Record<string, string> = {},
  ) {
    const raw = body && JSON.stringify(body);
    const { target, headers } = sign(person, method, path, raw);
    return send(method, target, { ...headers, ...extra }, raw);
  }

  async function claimRun(runId: string, scope: ScopeId, sessionId: string, threadRef: string) {
    const run = (await built.runs.claimById(runId, "entrance-worker", 600_000))!;
    const claims: CapabilityClaims = {
      actorId: run.request.actor.id,
      scopeId: scope,
      audienceScopeId: scope,
      aud: CONTROL_PLANE_AUD,
      sessionId,
      threadRef,
      runId,
      runAttempt: run.attempts,
      runLeaseToken: run.leaseToken!,
      internalAudience: true,
      personAuthority: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
    };
    return claims;
  }

  async function agentTurn(
    person: string,
    scope: ScopeId = personalScope(person),
    claims: Partial<CapabilityClaims> = {},
  ) {
    const threadRef = `entrance:${randomUUID()}`;
    const session = await built.sessions.getOrCreateByThread(threadRef, "dm", scope);
    const actor = { id: person, type: "internal" as const };
    const conversation = { kind: "dm" as const, threadRef, audience: [actor] };
    const request = { surface: "test", actor, conversation, origin: { kind: "human" as const }, text: "run it" };
    const { run } = await built.runs.enqueue({ sessionId: threadRef, request });
    const own = await claimRun(run.id, scope, session.id, threadRef);
    const token = await mintCapabilityToken({ ...own, ...claims }, capabilitySecret);
    return { token, sessionId: session.id, runId: run.id, leaseToken: own.runLeaseToken! };
  }

  async function holder(person: string, scope?: ScopeId) {
    const turn = await agentTurn(person, scope);
    const headers = { "x-agent-capability": turn.token, "content-type": "application/json" };
    return (method: string, path: string, body?: Json) => send(method, path, headers, body && JSON.stringify(body));
  }

  async function approved(person: string, scope: ScopeId, path: string) {
    const turn = await agentTurn(person, scope);
    const requestId = randomUUID();
    const writer = { sessionId: turn.sessionId, turnId: turn.runId };
    const call = { requestId, tool: "api_action", input: { method: "POST", path, body: {} } };
    await built.sessions.append(writer, {
      kind: "ElicitationResponse",
      elicitId: requestId,
      approved: true,
      author: person,
      body: { approvalKey: `api:${requestId}`, call },
    } as never);
    await built.sessions.append(writer, {
      kind: "ToolCall",
      callId: `call-${requestId}`,
      body: { approvedRequestId: requestId },
    } as never);
    const replay = createSelfApiCall(base, turn.token, built.inProcessApi);
    const res = await replay("POST", path, {}, undefined, requestId);
    return { status: res.status, json: res.body as Json };
  }

  return {
    config,
    built,
    signingSecret,
    identitySecret,
    url: () => base,
    sign,
    send,
    signed,
    claimRun,
    agentTurn,
    holder,
    approved,
  };
}
