import { composioUserId } from "../../src/api/routes/composio.ts";
import type { CapabilityClaims } from "../../src/auth/capability-token.ts";
import { orgId } from "../../src/config.ts";
import { signedServer, type Json } from "./signed-server.ts";
import { testTenant } from "./test-tenant.ts";

export type { Json };
export type Call = { method: string; path: string; query: URLSearchParams; key: string | null; body: Json };

const COMPOSIO = "https://backend.composio.dev/api/v3.1";

export function composioServer(respond: (call: Call) => unknown) {
  const asked: Call[] = [];
  const network = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const href = input instanceof Request ? input.url : String(input);
    if (!href.startsWith(`${COMPOSIO}/`)) return network(input, init);
    const url = new URL(href);
    const call = {
      method: init?.method ?? "GET",
      path: url.pathname.slice(new URL(COMPOSIO).pathname.length),
      query: url.searchParams,
      key: new Headers(init?.headers).get("x-api-key"),
      body: init?.body ? JSON.parse(String(init.body)) : {},
    };
    asked.push(call);
    const answer = await respond(call);
    return answer instanceof Response ? answer : Response.json(answer);
  };

  const world = signedServer("composio-entrances", {
    app: { canClaimRuns: () => false },
    server: { portalUrl: "https://qm.example", requireSignedPortalIdentity: false },
  });
  const { config, built, url, sign, send, agentTurn } = world;

  function browser(person: string | null, method: string, path: string, body?: Json, imp?: string) {
    const raw = body && JSON.stringify(body);
    const { target, headers } = sign(person, method, path, raw, imp ? { imp } : undefined);
    return send(method, target, headers, raw);
  }

  async function agent(person: string, claims: Partial<CapabilityClaims> = {}) {
    const turn = await agentTurn(person, undefined, { ownerConnections: true, ...claims });
    const headers = { "x-agent-capability": turn.token, "content-type": "application/json" };
    return {
      token: turn.token,
      sessionId: turn.sessionId,
      runId: turn.runId,
      send: (method: string, path: string, body?: Json) => send(method, path, headers, body && JSON.stringify(body)),
      finish: () => built.runs.complete(turn.runId, turn.leaseToken, { status: "ok" }),
    };
  }

  async function noKeys(person: string) {
    for (const held of await built.keychain!.listByOwner(person)) await built.keychain!.remove(person, held.id);
  }

  const saveKey = (ownerId: string, service = "composio") =>
    built.keychain!.save({ ownerId, service, envKey: "COMPOSIO_API_KEY", secret: `${service}-key-${ownerId}` });

  async function ownKey(person: string) {
    await noKeys(person);
    await saveKey(person);
  }

  const userOf = (person: string) => composioUserId(orgId(), person);
  const account = (id: string, toolkit: string, patch: Json = {}) => ({
    id,
    user_id: userOf("alice"),
    status: "ACTIVE",
    toolkit: { slug: toolkit },
    ...patch,
  });
  const methods = () => asked.map((call) => call.method);
  const outcome = (answer: { status: number; json: Json }) => [answer.status, answer.json.error];

  async function auditMark() {
    const seen = (await built.auditLog.events(testTenant)).length;
    return async (prefix: string) => {
      const now = await built.auditLog.events(testTenant);
      return now
        .slice(seen)
        .filter((event) => event.action.startsWith(prefix))
        .map((event) => `${event.action} ${event.resource}`);
    };
  }

  return {
    asked,
    built,
    config,
    secret: world.signingSecret,
    url,
    browser,
    agent,
    noKeys,
    saveKey,
    ownKey,
    userOf,
    account,
    methods,
    outcome,
    auditMark,
  };
}
