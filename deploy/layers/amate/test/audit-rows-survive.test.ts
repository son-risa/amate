import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { bare, isWrapper, propertyNameOf, stringOf, visit } from "../program.ts";
import {
  callsIn,
  namedCalls,
  resolveFunction,
  treeBase,
  treesOf,
  type FunctionWithBody,
  type Trees,
} from "./audit-path.ts";
import { REPO } from "./route-tables.ts";
import * as auditModule from "../../../../src/audit/audit-log.ts";

type Rows = { actions: [string, number][]; dynamic: number };

const RECORDED = new Map<string, Rows>([
  [
    "src/api/app-helpers.ts",
    {
      actions: [["skill_review", 1]],
      dynamic: 0,
    },
  ],
  [
    "src/api/app-messaging.ts",
    {
      actions: [
        ["cron_create", 1],
        ["cron_delete", 1],
        ["cron_note", 1],
        ["cron_retarget", 1],
        ["cron_update", 1],
        ["principal.deactivate", 1],
        ["principal.reactivate", 1],
        ["reach_now", 1],
        ["webhook_create", 1],
      ],
      dynamic: 2,
    },
  ],
  [
    "src/api/app-published-apps.ts",
    {
      actions: [
        ["environment_attach", 1],
        ["environment_create", 1],
      ],
      dynamic: 2,
    },
  ],
  [
    "src/api/app-sessions.ts",
    {
      actions: [
        ["file.upload", 1],
        ["grant", 1],
        ["revoke", 1],
        ["session.delete", 1],
        ["session.discard", 1],
        ["session.fork", 1],
        ["session.spawn", 1],
        ["skill_promote", 1],
        ["soul_update", 1],
      ],
      dynamic: 1,
    },
  ],
  [
    "src/api/app-skills.ts",
    {
      actions: [
        ["skill_archive", 1],
        ["skill_create", 1],
        ["skill_restore", 1],
        ["skill_update", 1],
      ],
      dynamic: 0,
    },
  ],
  [
    "src/api/app-turn.ts",
    {
      actions: [
        ["run_abort", 2],
        ["run_steer", 1],
        ["run_withdraw", 1],
      ],
      dynamic: 1,
    },
  ],
  ["src/api/credential-broker.ts", { actions: [["credential.broker.denied", 2]], dynamic: 0 }],
  [
    "src/api/git-http-broker.ts",
    {
      actions: [
        ["credential.git.denied", 2],
        ["credential.git.error", 1],
        ["credential.git.use", 1],
      ],
      dynamic: 0,
    },
  ],
  ["src/api/mail-broker.ts", { actions: [["mail.broker", 4]], dynamic: 0 }],
  ["src/api/routes/apps.ts", { actions: [], dynamic: 2 }],
  ["src/api/routes/credentials.ts", { actions: [], dynamic: 1 }],
  ["src/api/routes/search.ts", { actions: [["search.query", 1]], dynamic: 0 }],
  ["src/api/routes/shared.ts", { actions: [], dynamic: 1 }],
  [
    "src/core/orchestrator.ts",
    {
      actions: [
        ["security_posture.steer_block", 1],
        ["security_posture.steer_failed_open", 1],
        ["skills.materialize", 1],
        ["turn", 1],
        ["turn.resume", 1],
      ],
      dynamic: 1,
    },
  ],
  [
    "src/core/orchestrator/approvals.ts",
    {
      actions: [
        ["command_approval.deny", 2],
        ["security_posture.tool_result_release", 1],
      ],
      dynamic: 0,
    },
  ],
  [
    "src/core/orchestrator/sandboxes.ts",
    {
      actions: [
        ["sandbox.scoped.provision_ready", 1],
        ["sandbox.scratch.provision_failed", 1],
        ["sandbox.scratch.provision_ready", 1],
        ["sandbox.scratch.provision_started", 1],
        ["sandbox.scratch.release_failed", 1],
        ["sandbox.scratch.released", 1],
      ],
      dynamic: 0,
    },
  ],
  [
    "src/core/orchestrator/security-screen.ts",
    {
      actions: [
        ["security_posture.flag_allowed_by_grant", 1],
        ["security_posture.flagged", 3],
        ["security_posture.input_failed_open", 1],
        ["security_posture.tool_result_failed_open", 1],
        ["security_posture.tool_result_quarantine", 1],
        ["security_posture.tool_result_release", 1],
        ["security_screen.classify", 1],
        ["sharing.cross_context_read", 1],
        ["sharing.skill_screen_blocked", 1],
      ],
      dynamic: 0,
    },
  ],
  ["src/core/orchestrator/turn-replay.ts", { actions: [["turn.already_answered", 1]], dynamic: 0 }],
  [
    "src/deploy/deploy-service.ts",
    {
      actions: [
        ["deploy", 1],
        ["deploy_always_on", 1],
        ["deploy_connectors", 2],
        ["deploy_display_name", 1],
        ["deploy_git_push", 1],
        ["deploy_git_push_failed", 1],
        ["deploy_rename", 2],
        ["deploy_restore", 1],
        ["deploy_rollback", 1],
        ["deploy_share", 1],
        ["deploy_thumbnail", 1],
        ["deploy_transfer", 1],
        ["deploy_unshare", 1],
        ["deploy_version", 1],
      ],
      dynamic: 1,
    },
  ],
  ["src/deploy/live-edits.ts", { actions: [["deploy_version", 2]], dynamic: 0 }],
  ["src/resolution/turn-context.ts", { actions: [["sharing.cross_context_read", 2]], dynamic: 0 }],
  ["src/skills/skill-store.ts", { actions: [["skill.signature_mismatch", 1]], dynamic: 0 }],
  ["src/skills/turn-skills.ts", { actions: [["skills.use", 1]], dynamic: 0 }],
  ["src/surfaces/surface-tools.ts", { actions: [["surface.policy.set", 1]], dynamic: 0 }],
  ["src/tools/primitives.ts", { actions: [["keychain.materialize", 1]], dynamic: 0 }],
  ["src/triggers/keychain-ask.ts", { actions: [["keychain.ask.expire", 1]], dynamic: 0 }],
  [
    "src/wiring.ts",
    {
      actions: [
        ["deployment_layer.updated", 1],
        ["skill.signature_mismatch", 1],
      ],
      dynamic: 0,
    },
  ],
]);

const AT_BASE = "upstream writes every row here, so the count must equal the count at the upstream base";
const SQL_AT_BASE =
  "upstream writes these rows as SQL INSERT INTO audit_log, so the count must equal the count at the upstream base";
const UNRECORDED = new Map<string, { why: string; rows?: [string, number][] }>([
  [
    "src/admin/postgres-audit-log.ts",
    { why: "the audit log store itself; its SQL is the sink every other row goes through" },
  ],
  ["src/api/action-approval.ts", { why: AT_BASE }],
  ["src/api/app-participants.ts", { why: AT_BASE }],
  ["src/api/connector-broker.ts", { why: AT_BASE }],
  ["src/api/routes/admin/sessions.ts", { why: AT_BASE }],
  ["src/api/routes/auth-broker.ts", { why: AT_BASE }],
  [
    "src/api/routes/egress-audit.ts",
    { why: "egress decisions go to the egress audit sink, not the audit log", rows: [["", 1]] },
  ],
  ["src/audit/audit-log.ts", { why: "recordAuditInBinding itself; its rows are counted where it is called" }],
  ["src/api/slack-core-client.ts", { why: AT_BASE }],
  ["src/connectors/gmail-watch.ts", { why: AT_BASE }],
  ["src/core/approval-requester.ts", { why: AT_BASE }],
  ["src/core/orchestrator/admit.ts", { why: AT_BASE }],
  ["src/core/orchestrator/credential-catalog.ts", { why: AT_BASE }],
  ["src/credentials/keychain-approval.ts", { why: AT_BASE }],
  ["src/decisions/hooks.ts", { why: AT_BASE }],
  ["src/decisions/steer.ts", { why: AT_BASE }],
  [
    "src/deployment/deployment-layer-store.ts",
    {
      why: "upstream calls the auditPersisted hook here; the row itself is the recordOnce wiring.ts injects, which RECORDED counts there",
    },
  ],
  [
    "src/egress-authz-main.ts",
    { why: "egress decisions go to the egress audit sink, not the audit log", rows: [["", 2]] },
  ],
  ["src/files/postgres-file-artifact-store.ts", { why: SQL_AT_BASE }],
  ["src/identity/user-store.ts", { why: SQL_AT_BASE }],
  ["src/loops/loop-store.ts", { why: SQL_AT_BASE }],
  ["src/mcp/mcp-tool-service.ts", { why: AT_BASE }],
  ["src/personas/persona-handover.ts", { why: AT_BASE }],
  [
    "src/resolution/context-files.ts",
    {
      why: "upstream calls the onRead and onCarriedRead hooks here; the row itself is turn-context.ts's recordRead, which RECORDED counts there where it is called by name, not where it is handed over as onCarriedRead",
    },
  ],
]);

const WRITES = [
  String.raw`\b(?:auditLog|audit|sink)[?!.]*\.record(?:Once)?!?\(`,
  String.raw`(?<!function )\brecordAudit(?:InBinding|ManyInBinding)?\(`,
  String.raw`(?<!\w)(?:\w+\.)*audit(?:\?\.)?\(\{`,
  String.raw`(?i:insert\s+into\s+audit_log)\b`,
];
const MANY_CALL = "recordAuditManyInBinding(";
const SINK_NAME = /^(?:auditLog|audit|sink)$/;
const ACTION = /action:\s*(?:"([^"]+)"|([A-Z][A-Z0-9_]*)\b)/;
const NAMED_ACTIONS = new Map(
  Object.entries(auditModule).flatMap(([name, value]) => (typeof value === "string" ? [[name, value] as const] : [])),
);

type Action = { action?: string; pending?: string; wrap?: readonly [string, string] };
type Site = Action & { file: string; at: number };
type Into = { file: string; calls: ts.CallExpression[] };
type Counts = Map<string, Map<string, number>>;

function actionIn(argument: string): string | undefined {
  const literal = ACTION.exec(argument);
  return literal?.[1] ?? NAMED_ACTIONS.get(literal?.[2] ?? "");
}

function sinkAliases(sf: ts.SourceFile): string[] {
  const names: string[] = [];
  visit(sf, (node) => {
    let held: ts.Node | undefined;
    if (ts.isVariableDeclaration(node) && node.initializer) held = bare(node.initializer);
    if (ts.isBindingElement(node)) held = node.propertyName;
    if (held && ts.isPropertyAccessExpression(held)) held = held.name;
    const name = (node as { name?: ts.Node }).name;
    if (held && ts.isIdentifier(held) && SINK_NAME.test(held.text) && name && ts.isIdentifier(name))
      if (!SINK_NAME.test(name.text)) names.push(name.text);
  });
  return names;
}

function vocabulary(sf: ts.SourceFile): RegExp {
  const aliases = sinkAliases(sf);
  const aliased = aliases.length ? [String.raw`(?<![\w.])(?:${aliases.join("|")})[?!.]*\.record(?:Once)?!?\(`] : [];
  return new RegExp([...WRITES, ...aliased].join("|"), "g");
}

const openOf = (call: ts.CallExpression): number => call.arguments.pos - 1;

function valueOf(argument: ts.Expression | undefined): Action {
  if (argument === undefined) return {};
  const node = bare(argument);
  const text = stringOf(node);
  if (text !== undefined) return { action: text };
  if (ts.isIdentifier(node)) {
    const named = NAMED_ACTIONS.get(node.text);
    return named === undefined ? { pending: node.text } : { action: named };
  }
  if (ts.isTemplateExpression(node) && node.templateSpans.length === 1) {
    const span = node.templateSpans[0]!;
    const inner = valueOf(span.expression);
    if (inner.action !== undefined) return { action: node.head.text + inner.action + span.literal.text };
    if (inner.pending !== undefined) return { pending: inner.pending, wrap: [node.head.text, span.literal.text] };
  }
  if (ts.isObjectLiteralExpression(node)) return actionOf([node]);
  return {};
}

function actionOf(args: readonly ts.Expression[]): Action {
  const literal = actionIn(args.map((arg) => arg.getText()).join(","));
  if (literal !== undefined) return { action: literal };
  const properties = args
    .map(bare)
    .filter(ts.isObjectLiteralExpression)
    .flatMap((object) => [...object.properties]);
  for (const property of properties) {
    if (ts.isShorthandPropertyAssignment(property) && property.name.text === "action") return { pending: "action" };
    if (ts.isPropertyAssignment(property) && propertyNameOf(property.name) === "action")
      return valueOf(property.initializer);
  }
  for (const property of properties)
    if (ts.isSpreadAssignment(property)) {
      const spread = bare(property.expression);
      if (ts.isIdentifier(spread)) return { pending: spread.text };
    }
  const named = args.map(bare).filter(ts.isIdentifier).at(-1);
  return named ? { pending: named.text } : {};
}

function rowOf(element: ts.Expression): Action {
  let row: ts.ObjectLiteralExpression | undefined;
  visit(element, (node) => {
    if (!row && ts.isObjectLiteralExpression(node) && node.properties.some((p) => propertyNameOf(p.name) === "action"))
      row = node;
  });
  return actionOf([row ?? element]);
}

function manyIn(file: string, call: ts.CallExpression): Site[] {
  const rows = call.arguments[1] && bare(call.arguments[1]);
  if (!rows || !ts.isArrayLiteralExpression(rows)) return [{ file, at: openOf(call), ...actionOf(call.arguments) }];
  return rows.elements.map((element) => ({ file, at: element.pos, ...rowOf(element) }));
}

function writesIn(file: string, sf: ts.SourceFile): Site[] {
  const calls = new Map(callsIn(sf).map((call) => [openOf(call), call] as const));
  const sites: Site[] = [];
  for (const write of sf.text.matchAll(vocabulary(sf))) {
    const open = write[0].indexOf("(");
    const call = calls.get(write.index + open);
    if (open < 0) sites.push({ file, at: write.index });
    else if (call && write[0] === MANY_CALL) sites.push(...manyIn(file, call));
    else if (call)
      sites.push({
        file,
        at: openOf(call),
        ...actionOf(call.arguments),
      });
  }
  for (const call of calls.values())
    if (isFlaggedAudit(call)) sites.push({ file, at: openOf(call), action: auditModule.SECURITY_FLAGGED });
  return sites;
}

function isFlaggedAudit(call: ts.CallExpression): boolean {
  const callee = ts.isPropertyAccessExpression(call.expression) ? call.expression.name : call.expression;
  const row = call.arguments[0] && bare(call.arguments[0]);
  return (
    ts.isIdentifier(callee) &&
    callee.text === "audit" &&
    row !== undefined &&
    ts.isCallExpression(row) &&
    ts.isIdentifier(row.expression) &&
    row.expression.text === "flaggedAudit"
  );
}

function enclosing(sf: ts.SourceFile, at: number): FunctionWithBody[] {
  const chain: FunctionWithBody[] = [];
  const walk = (node: ts.Node): void => {
    if (at < node.pos || at >= node.end) return;
    const body = ts.isFunctionLike(node) ? (node as ts.FunctionLikeDeclaration).body : undefined;
    if (body && at >= body.pos && at < body.end) chain.unshift(node as FunctionWithBody);
    node.forEachChild(walk);
  };
  walk(sf);
  return chain;
}

function holderOf(fn: ts.Node): ts.Node {
  let node = fn;
  while (isWrapper(node.parent)) node = node.parent;
  return node.parent;
}

function localName(fn: FunctionWithBody): string | undefined {
  if (ts.isFunctionDeclaration(fn)) return fn.name?.text;
  const holder = holderOf(fn);
  return ts.isVariableDeclaration(holder) && ts.isIdentifier(holder.name) ? holder.name.text : undefined;
}

function memberName(fn: FunctionWithBody): string | undefined {
  if (ts.isMethodDeclaration(fn) && ts.isObjectLiteralExpression(fn.parent)) return propertyNameOf(fn.name);
  const holder = holderOf(fn);
  return ts.isPropertyAssignment(holder) && ts.isObjectLiteralExpression(holder.parent)
    ? propertyNameOf(holder.name)
    : undefined;
}

function hooked(tree: Trees, file: string, start: ts.Node, named: string | undefined): Into | undefined {
  let node = start;
  let member = named;
  for (;;) {
    const parent = node.parent;
    if (ts.isPropertyAssignment(parent) || ts.isShorthandPropertyAssignment(parent))
      member ??= propertyNameOf(parent.name);
    else if (
      !isWrapper(parent) &&
      !ts.isConditionalExpression(parent) &&
      !ts.isBinaryExpression(parent) &&
      !ts.isSpreadAssignment(parent) &&
      !ts.isObjectLiteralExpression(parent)
    )
      break;
    node = parent;
  }
  const call = node.parent;
  if (!(ts.isCallExpression(call) || ts.isNewExpression(call)) || !call.arguments?.includes(node as ts.Expression))
    return undefined;
  const callee = bare(call.expression);
  const target = ts.isIdentifier(callee) ? resolveFunction(tree, file, callee.text) : null;
  if (!target) return undefined;
  const via = target.fn;
  if (member !== undefined) return { file: target.file, calls: namedCalls(tree.get(target.file)!, member, true) };
  const param = via.parameters[call.arguments.indexOf(node as ts.Expression)];
  if (!param || !ts.isIdentifier(param.name) || !(param.questionToken || param.initializer)) return undefined;
  return { file: target.file, calls: namedCalls(via.body, param.name.text, false) };
}

function definesFunction(node: ts.Node, name: string): ts.Node | undefined {
  if (ts.isFunctionDeclaration(node)) return node.name?.text === name ? node.parent : undefined;
  if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name) || node.name.text !== name || !node.initializer)
    return undefined;
  return ts.isFunctionLike(bare(node.initializer)) ? node.parent.parent.parent : undefined;
}

function scopeOf(node: ts.Node): ts.Node {
  let scope = node.parent;
  while (!ts.isSourceFile(scope) && !(ts.isFunctionLike(scope) && (scope as ts.FunctionLikeDeclaration).body))
    scope = scope.parent;
  return scope;
}

function callersOf(
  tree: Trees,
  file: string,
  fn: FunctionWithBody,
  name: string,
): { callers: ts.CallExpression[]; mirrors: Into[] } {
  const sf = tree.get(file)!;
  const own = holderOf(fn);
  const bindings: ts.Node[] = [];
  const definitions: ts.Node[] = [];
  const escapes: { at: ts.Identifier; member: string | undefined }[] = [];
  visit(sf, (node) => {
    if (node !== fn && node !== own) {
      const defined = definesFunction(node, name);
      if (defined) definitions.push(defined);
      else if (
        (ts.isBindingElement(node) || ts.isParameter(node) || ts.isVariableDeclaration(node)) &&
        ts.isIdentifier(node.name) &&
        node.name.text === name
      )
        bindings.push(scopeOf(node));
    }
    if (!ts.isIdentifier(node) || node.text !== name) return;
    const parent = node.parent;
    if (ts.isShorthandPropertyAssignment(parent)) escapes.push({ at: node, member: name });
    else if (ts.isPropertyAssignment(parent) && parent.initializer === node)
      escapes.push({ at: node, member: propertyNameOf(parent.name) });
    else if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.arguments?.includes(node))
      escapes.push({ at: node, member: undefined });
  });
  const members = new Set(escapes.flatMap((e) => (e.member === undefined ? [] : [e.member])));
  const shadows = members.has(name) ? definitions : [...definitions, ...bindings];
  const outside = (call: ts.CallExpression) =>
    (call.pos < fn.pos || call.pos >= fn.end) &&
    !shadows.some((scope) => call.pos >= scope.pos && call.pos < scope.end);
  const callers = new Map<number, ts.CallExpression>();
  for (const call of namedCalls(sf, name, members.has(name))) if (outside(call)) callers.set(openOf(call), call);
  for (const member of members)
    if (member !== name) for (const call of namedCalls(sf, member, true)) callers.set(openOf(call), call);
  const mirrors = escapes.flatMap((e) => {
    const into = hooked(tree, file, e.at, e.member);
    return into && into.file !== file ? [into] : [];
  });
  return { callers: [...callers.values()], mirrors };
}

function carried(from: Site, fn: FunctionWithBody, call: ts.CallExpression, file: string): Site {
  if (from.action !== undefined) return { file, at: openOf(call), action: from.action };
  const index =
    from.pending === undefined
      ? -1
      : fn.parameters.findIndex((p) => ts.isIdentifier(p.name) && p.name.text === from.pending);
  const value = index >= 0 ? valueOf(call.arguments[index]) : {};
  const [head, tail] = from.wrap ?? ["", ""];
  if (value.action !== undefined) return { file, at: openOf(call), action: head + value.action + tail };
  if (value.pending === undefined) return { file, at: openOf(call) };
  const [innerHead, innerTail] = value.wrap ?? ["", ""];
  return { file, at: openOf(call), pending: value.pending, wrap: [head + innerHead, innerTail + tail] };
}

function settle(tree: Trees, site: Site, wrapped: boolean): { sites: Site[]; moved: boolean } {
  const mirrored: Site[] = [];
  const mirror = (fn: FunctionWithBody, into: Into) =>
    mirrored.push(...into.calls.map((call) => carried(site, fn, call, into.file)));
  for (const fn of enclosing(tree.get(site.file)!, site.at)) {
    const local = localName(fn);
    if (local !== undefined) {
      if (wrapped) break;
      const { callers, mirrors } = callersOf(tree, site.file, fn, local);
      for (const into of mirrors) mirror(fn, into);
      if (callers.length === 0) break;
      const moved = callers.flatMap((call) => settle(tree, carried(site, fn, call, site.file), true).sites);
      return { sites: [...mirrored, ...moved], moved: true };
    }
    if (ts.isClassLike(holderOf(fn)) || ts.isPropertyDeclaration(holderOf(fn))) break;
    const member = memberName(fn);
    const into = hooked(tree, site.file, fn, ts.isMethodDeclaration(fn) ? member : undefined);
    if (into) mirror(fn, into);
    if (member !== undefined) break;
  }
  return { sites: [...mirrored, site], moved: false };
}

function treeAt(rev: string): Trees {
  const names = execFileSync("git", ["ls-tree", "-r", "--name-only", rev, "--", "src"], { cwd: REPO, encoding: "utf8" })
    .split("\n")
    .filter((name) => name.endsWith(".ts"));
  const blobs = execFileSync("git", ["cat-file", "--batch"], {
    cwd: REPO,
    input: names.map((name) => `${rev}:${name}\n`).join(""),
    maxBuffer: 1 << 30,
  });
  const texts = new Map<string, string>();
  let at = 0;
  for (const name of names) {
    const eol = blobs.indexOf(10, at);
    const size = Number(blobs.subarray(at, eol).toString("latin1").split(" ")[2]);
    texts.set(name, blobs.subarray(eol + 1, eol + 1 + size).toString("utf8"));
    at = eol + 2 + size;
  }
  return treesOf(texts);
}

function treeNow(): Trees {
  const tracked = execFileSync("git", ["ls-files", "src"], { cwd: REPO, encoding: "utf8" })
    .split("\n")
    .filter((name) => name.endsWith(".ts"));
  assert.ok(tracked.length > 0, "git ls-files found no sources under src; the walk has lost them");
  return treesOf(new Map(tracked.map((name) => [name, readFileSync(join(REPO, name), "utf8")] as const)));
}

function countsOf(tree: Trees): Counts {
  const key = (site: Site) => `${site.file}:${site.at}`;
  const writes = [...tree]
    .filter(([, sf]) => sf.text.search(vocabulary(sf)) >= 0)
    .flatMap(([file, sf]) => writesIn(file, sf));
  const written = new Set(writes.map(key));
  const rows = new Map<string, Site>();
  for (const write of writes)
    for (const site of settle(tree, write, false).sites)
      if (key(site) === key(write) || !written.has(key(site))) rows.set(`${key(write)}>${key(site)}`, site);
  const counts: Counts = new Map();
  for (const site of rows.values()) {
    const actions = counts.get(site.file) ?? new Map<string, number>();
    actions.set(site.action ?? "", (actions.get(site.action ?? "") ?? 0) + 1);
    counts.set(site.file, actions);
  }
  return counts;
}

const sorted = (rows: Map<string, number> | undefined): [string, number][] =>
  [...(rows ?? new Map<string, number>())].sort(([a], [b]) => a.localeCompare(b));

test("in each recorded file, the writes the vocabulary matches do not fall below the table's count for any action", () => {
  const counts = countsOf(treeNow());
  const missing: string[] = [];
  for (const [name, recorded] of RECORDED) {
    const found = counts.get(name);
    if (found === undefined) {
      missing.push(`${name}: the vocabulary matches no audit write in the file any more`);
      continue;
    }
    for (const [action, count] of recorded.actions) {
      const now = found.get(action) ?? 0;
      if (now < count) missing.push(`${name}: "${action}" written ${now} time(s), was ${count}`);
    }
    const dynamic = found.get("") ?? 0;
    if (dynamic < recorded.dynamic)
      missing.push(`${name}: ${recorded.dynamic - dynamic} row(s) with a computed action`);
  }
  assert.deepEqual(
    missing,
    [],
    "a recorded file now has fewer writes for an action than the table holds. The count reads only the write vocabulary: .record( and .recordOnce( on auditLog, audit, sink or a local alias of one, recordAudit(, recordAuditInBinding(, recordAuditManyInBinding( (one row per element of its array), audit({, audit(flaggedAudit( and SQL INSERT INTO audit_log. It does not see audit(row), a Pick<AuditLog> receiver, a .record?.( call or deps.auditSink, and it holds neither rows the table does not list nor rows above the table's count. A call to recordAudit( counts as a write by its name, so emptying the body of a function called recordAudit stays green. If upstream restructured the code that held the row, carry it onto the new shape; if the act it recorded no longer exists, drop its line from the table in the same commit and say so",
  );
});

test("a file whose writes the vocabulary matches is in the table or excluded with a reason", () => {
  const unlisted = [...countsOf(treeNow())]
    .filter(([name]) => !RECORDED.has(name) && !UNRECORDED.has(name))
    .map(([name, rows]) => `${name}: ${JSON.stringify(sorted(rows))}`);
  assert.deepEqual(
    unlisted,
    [],
    "the vocabulary matches writes in a file the table neither records nor excludes; a file whose writes all take a shape outside the vocabulary is not seen here. Only files git tracks are read, so a new file counts once it is added. If the fork writes any of them, add the file to RECORDED with its counts; if upstream writes all of them, add it to UNRECORDED with that reason",
  );
});

test("an excluded file writes exactly as many matched rows per action as upstream's base, or as its line fixes", () => {
  const resolved = treeBase();
  assert.ok(
    "base" in resolved,
    `the upstream base could not be resolved: ${"why" in resolved ? resolved.why : ""}. A file is excluded because upstream writes its rows, which cannot be checked without the base, so this fails rather than skipping. Fetch upstream (\`git fetch upstream main\`)`,
  );
  const now = countsOf(treeNow());
  const base = countsOf(treeAt((resolved as { base: string }).base));
  const drifted = [...UNRECORDED].flatMap(([name, { rows }]) => {
    const want = rows ?? sorted(base.get(name));
    const have = sorted(now.get(name));
    if (have.length === 0)
      return [`${name}: the vocabulary matches no audit write here at all, so the exclusion has lost its reason`];
    return JSON.stringify(have) === JSON.stringify(want)
      ? []
      : [
          `${name}: writes ${JSON.stringify(have)}, ${rows ? "the table fixes" : "upstream writes"} ${JSON.stringify(want)}`,
        ];
  });
  assert.deepEqual(
    drifted,
    [],
    "an excluded file's matched writes per action no longer equal the count at upstream's base, or the count its line fixes; only writes the vocabulary matches are compared. If the fork added a row there, the file belongs in RECORDED; if a row went missing, carry it back; if upstream moved its rows, the base comparison follows on its own",
  );
});

test("the count follows the one-level same-file wrapper, the optional-argument and property hooks into an imported function, an alias and SQL", () => {
  const shapes = new Map([
    [
      "src/w/wiring.ts",
      [
        'import { createStore } from "./store.ts";',
        'import { readThing } from "./reader.ts";',
        "export function wire(deps: { auditLog: AuditLog }, t: Tenant) {",
        "  const recordRun = async <T>(id: string, action: string): Promise<void> => {",
        "    if (!id) return;",
        "    deps.auditLog.record(t, { at: 0, action, resource: id });",
        "  };",
        '  void recordRun("r", "run.abort");',
        '  void recordRun("s", "run.abort");',
        '  void recordRun("u", "run.steer");',
        "  void readThing((path) => {",
        '    void recordRun(path, "thing.read");',
        "  });",
        "  return createStore({",
        "    onDone(x: string) {",
        "      if (!x) return;",
        '      void deps.auditLog.recordOnce!(t, x, { at: 0, action: "store.done" });',
        "    },",
        "  });",
        "}",
      ].join("\n"),
    ],
    [
      "src/w/store.ts",
      "export function createStore(opts: { onDone?: (x: string) => void }) {\n  return { done: (x: string) => opts.onDone?.(x) };\n}",
    ],
    [
      "src/w/reader.ts",
      'export async function readThing(onRead?: (path: string) => void) {\n  if (Date.now()) onRead?.("p");\n}',
    ],
    [
      "src/w/alias.ts",
      'export function f(deps: { auditLog: AuditLog }, t: Tenant) {\n  const log = deps.auditLog;\n  log.record(t, { action: "alias.row" });\n}',
    ],
    ["src/w/sql.ts", 'export const q = "insert into audit_log (action) values ($1)";'],
  ]);
  assert.deepEqual(
    [...countsOf(treesOf(shapes))]
      .map(([name, rows]) => [name, sorted(rows)])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
    [
      ["src/w/alias.ts", [["alias.row", 1]]],
      ["src/w/reader.ts", [["thing.read", 1]]],
      ["src/w/sql.ts", [["", 1]]],
      ["src/w/store.ts", [["store.done", 1]]],
      [
        "src/w/wiring.ts",
        [
          ["run.abort", 2],
          ["run.steer", 1],
          ["store.done", 1],
          ["thing.read", 1],
        ],
      ],
    ],
    "the counter missed one of the shapes this tree holds: a write one level inside a named function, counted at its callers in the same file; a hook handed as an optional argument or an object property or method to a function imported from a relative path; an alias of the sink; and SQL. It does not follow a hook in a required argument, a wrapper called from another file or a second level, so this tree holds none of them. Deleting the last same-file call of a one-level wrapper can stay green, because with no caller left the gate counts the write inside the wrapper where it is written. Emptying a hook whose call lands where the target file already writes can stay green too",
  );
});

test("the table names only files that exist, so a rename is a red rather than a quiet pass", () => {
  const tracked = new Set(execFileSync("git", ["ls-files", "src"], { cwd: REPO, encoding: "utf8" }).split("\n"));
  assert.deepEqual(
    [...RECORDED.keys(), ...UNRECORDED.keys()].filter((name) => !tracked.has(name)),
    [],
    "the table names a file git does not track. A rename must move the line, not leave it pointing at nothing",
  );
});
