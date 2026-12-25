import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { REPO, tsSources } from "./route-tables.ts";

const SRC = join(REPO, "src");
const SERVICE = "mcp/mcp-tool-service.ts";

export type McpReport = {
  callSites: { file: string; args: string }[];
  callsWithoutScopeAndRun: string[];
  holders: string[];
  callsThroughDeps: string[];
  recordsInCall: string[];
  recordBindsScope: boolean;
  recordBindsRun: boolean;
  registrationPaths: string[];
  registrationsOutsideAdmin: string[];
};

function closingParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      i += 1;
      while (i < text.length && text[i] !== c) i += text[i] === "\\" ? 2 : 1;
      continue;
    }
    if ("([{".includes(c!)) depth += 1;
    else if (")]}".includes(c!)) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  assert.fail(`unbalanced brackets after offset ${open}`);
}

function bodyOf(text: string, signature: RegExp): string {
  const m = signature.exec(text);
  assert.ok(m, `${signature} not found`);
  const open = text.indexOf("{", m.index + m[0].length);
  return text.slice(open + 1, closingParen(text, open));
}

export function judgeMcp(sources: Map<string, string>): McpReport {
  const callSites: { file: string; args: string }[] = [];
  const holders: string[] = [];
  const callsThroughDeps: string[] = [];
  const registrationPaths: string[] = [];
  for (const [file, text] of sources) {
    for (const m of text.matchAll(/\bmcp\.call\(/g)) {
      const open = m.index! + m[0].length - 1;
      callSites.push({ file, args: text.slice(open + 1, closingParen(text, open)) });
    }
    if (/\bmcpToolService\s*\??\.\s*call\s*\(/.test(text)) callsThroughDeps.push(file);
    for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"[^"]*mcp-tool-service\.ts"/g)) {
      if (m[1]!.split(",").some((s) => /^createMcpToolService\b/.test(s.trim()))) holders.push(file);
    }
    if (file.startsWith("api/routes/")) {
      for (const m of text.matchAll(/path:\s*"([^"]*mcp[^"]*)"/g)) registrationPaths.push(m[1]!);
    }
  }
  const service = sources.get(SERVICE) ?? "";
  const call = service ? bodyOf(service, /\basync\s+call\s*\(/) : "";
  const record = service ? bodyOf(service, /\bfunction\s+record\s*\(/) : "";
  callSites.sort((a, b) => a.file.localeCompare(b.file));
  holders.sort();
  callsThroughDeps.sort();
  return {
    callSites,
    callsWithoutScopeAndRun: callSites
      .filter((c) => !/\bscopeId\b/.test(c.args) || !/\brunId\b/.test(c.args))
      .map((c) => c.file),
    holders,
    callsThroughDeps,
    recordsInCall: [...call.matchAll(/\brecord\(([^;]*)\)/g)].map((m) => m[1]!),
    recordBindsScope: /scopeLabel:\s*caller\?\.scopeId/.test(record),
    recordBindsRun: /caller\?\.runId/.test(record),
    registrationPaths,
    registrationsOutsideAdmin: registrationPaths.filter((p) => !p.startsWith("/v1/admin/")),
  };
}

test("an MCP tool is called through one door, and the caller hands over its scope and its run", () => {
  const report = judgeMcp(tsSources(SRC));
  assert.deepEqual(
    report.callSites.map((c) => c.file),
    ["tools/primitives.ts"],
    "the MCP service is called from exactly one place; a second caller, or a renamed door, is a failing test before it is a way around the audit",
  );
  assert.deepEqual(report.callsWithoutScopeAndRun, []);
  assert.deepEqual(
    report.holders,
    ["wiring.ts"],
    "only wiring.ts creates the MCP service; anyone else creating one could call it under another name",
  );
  assert.deepEqual(
    report.callsThroughDeps,
    [],
    "the service is also handed around as deps.mcpToolService, for toolDefs and probe; a call through that handle would bypass the one door",
  );
});

test("the MCP service records the call whether it succeeds or fails, with the caller's scope and run", () => {
  const report = judgeMcp(tsSources(SRC));
  const outcomes = report.recordsInCall.join("\n");
  assert.ok(
    report.recordsInCall.some((args) => /"ok"/.test(args)) &&
      report.recordsInCall.some((args) => /`error: /.test(args)),
    `call() records both the success and the failure:\n${outcomes}`,
  );
  for (const args of report.recordsInCall)
    assert.match(args, /\bcaller\s*$/, `record(...) inside call() ends with the caller: ${args}`);
  assert.ok(report.recordBindsScope, "record() writes scopeLabel from caller.scopeId");
  assert.ok(report.recordBindsRun, "record() writes the caller's runId into the row");
});

test("MCP servers are registered only through admin routes", () => {
  const report = judgeMcp(tsSources(SRC));
  assert.ok(
    report.registrationPaths.length >= 3,
    `expected the admin mcp-servers routes, found ${report.registrationPaths.length}`,
  );
  assert.deepEqual(report.registrationsOutsideAdmin, []);
});

test("a caller that drops the run, a second door, or a registration outside admin is caught", () => {
  const sources = new Map<string, string>([
    [
      SERVICE,
      'function record(a, r, s, p, caller) { audit.record({ scopeLabel: caller?.scopeId ?? SYSTEM, detail: caller?.runId }); }\nasync call(name, args, principalId, caller) { try { record("call", r, "ok", principalId, caller); } catch (e) { record("call", r, "error", principalId); } }',
    ],
    [
      "tools/primitives.ts",
      'import type { McpToolService } from "../mcp/mcp-tool-service.ts";\nreturn deps.mcp.call(name, args, deps.createdBy, { ...(scopeId ? { scopeId } : {}) });',
    ],
    ["wiring.ts", 'import { createMcpToolService } from "./mcp/mcp-tool-service.ts";'],
    [
      "slack/bridge.ts",
      'import { createMcpToolService } from "../mcp/mcp-tool-service.ts";\nawait mcp.call(name, {}, "bot", { scopeId, runId });',
    ],
    ["api/routes/surface.ts", '{ method: "POST", path: "/v1/mcp-servers", auth: "either", handle: putServer },'],
    ["api/routes/admin/mcp-servers.ts", "const text = await ctx.deps.mcpToolService?.call(name, args, ctx.actor.id);"],
    [
      "resolution/turn-context.ts",
      'import { connectorTool, type McpToolDescriptor } from "../mcp/mcp-tool-service.ts";',
    ],
  ]);
  const report = judgeMcp(sources);
  assert.deepEqual(
    report.callSites.map((c) => c.file),
    ["slack/bridge.ts", "tools/primitives.ts"],
  );
  assert.deepEqual(report.callsWithoutScopeAndRun, ["tools/primitives.ts"]);
  assert.deepEqual(report.holders, ["slack/bridge.ts", "wiring.ts"]);
  assert.equal(report.recordsInCall.length, 2);
  assert.doesNotMatch(report.recordsInCall[1]!, /caller\s*$/);
  assert.deepEqual(report.registrationsOutsideAdmin, ["/v1/mcp-servers"]);
  assert.deepEqual(report.callsThroughDeps, ["api/routes/admin/mcp-servers.ts"]);
});
