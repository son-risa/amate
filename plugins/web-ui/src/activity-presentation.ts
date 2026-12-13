import { t } from "./i18n.ts";
import {
  rowArgs,
  rowTool,
  toolBody,
  toolCategory,
  toolRowKind,
  type TimelineItem,
  type ToolRowModel,
} from "./timeline.ts";
import type { WorkBlock } from "./core-bridge.ts";

export type ActivityCategory = "read" | "search" | "execute" | "other";

function compactPath(path: string): string {
  const parts = path.replace(/\/$/, "").split("/");
  return parts.at(-1) === "SKILL.md" ? parts.slice(-2).join("/") : parts.at(-1) || path;
}

function shellWords(command: string): string[] | null {
  if (command.includes("\n")) return null;
  const pattern = /\s*(?:'([^']*)'|"([^"$`\\]*)"|([^\s'"\\;&|<>`$()]+))/gy;
  const words: string[] = [];
  while (pattern.lastIndex < command.length) {
    if (!command.slice(pattern.lastIndex).trim()) break;
    const match = pattern.exec(command);
    if (!match) return null;
    if (pattern.lastIndex < command.length && !/\s/.test(command[pattern.lastIndex]!)) return null;
    words.push(match[1] ?? match[2] ?? match[3]!);
  }
  return words;
}

export function activityDescription(row: Pick<ToolRowModel, "call" | "result">): {
  category: ActivityCategory;
  target: string;
} {
  const call = toolBody(row.call);
  const result = toolBody(row.result);
  const tool = toolCategory(rowTool(row), rowArgs(row));
  if (tool === "read") return { category: "read", target: compactPath(call.path ?? result.path ?? "") };
  if (tool === "skill") {
    const name = call.name ?? result.name ?? "";
    const path = call.path ?? result.path ?? "SKILL.md";
    return { category: "read", target: path === "SKILL.md" ? name : `${name}/${compactPath(path)}` };
  }
  if (tool !== "execute") return { category: "other", target: "" };
  const command = call.command ?? "";
  const words = shellWords(command);
  if (words?.[0] === "cat" && words.length === 2 && !words[1]!.startsWith("-")) {
    return { category: "read", target: compactPath(words[1]!) };
  }
  if (
    words?.[0] === "sed" &&
    words.length === 4 &&
    words[1] === "-n" &&
    /^\d+(?:,\d+)?p$/.test(words[2]!) &&
    !words[3]!.startsWith("-")
  ) {
    return { category: "read", target: compactPath(words[3]!) };
  }
  if (words?.[0] === "rg" && words[1] === "--files" && words.length <= 3 && !words[2]?.startsWith("-")) {
    return { category: "search", target: `files${words[2] ? ` in ${compactPath(words[2])}` : ""}` };
  }
  if (words && ["rg", "grep"].includes(words[0]!)) {
    const args = words.slice(1);
    const flags = new Set([
      "-n",
      "--line-number",
      "-i",
      "--ignore-case",
      "-l",
      "--files-with-matches",
      "-F",
      "--fixed-strings",
      "-w",
      "--word-regexp",
      "--hidden",
    ]);
    while (args.length && flags.has(args[0]!)) args.shift();
    if (args.length >= 1 && args.length <= 2 && !args.some((arg) => arg.startsWith("-"))) {
      return { category: "search", target: `${args[0]}${args[1] ? ` in ${compactPath(args[1])}` : ""}` };
    }
  }
  return { category: "execute", target: command.split("\n")[0] ?? "" };
}

export function activityLabel(row: ToolRowModel, status: WorkBlock["status"]): string | null {
  const call = toolBody(row.call);
  const result = toolBody(row.result);
  const { category, target } = activityDescription(row);
  const state = toolRowKind(row, status);
  if (state === "approval") return null;
  const exit =
    state === "ok" &&
    toolCategory(rowTool(row), rowArgs(row)) === "execute" &&
    typeof result.code === "number" &&
    result.code !== 0
      ? t(" · exit {code}", { code: result.code })
      : "";
  const purpose = typeof call.purpose === "string" ? call.purpose.trim() : "";
  if (purpose) {
    if (state === "failed") return t("{purpose} · Failed", { purpose });
    if (state === "attempted") return t("{purpose} · Unconfirmed", { purpose });
    return purpose + exit;
  }
  if (category === "other") return null;
  if (state === "ok" && (category === "read" || category === "execute") && target) return target + exit;
  const label = toolActivityLabel(category, target);
  if (state === "failed") return t("{purpose} · Failed", { purpose: label });
  if (state === "attempted") return t("{purpose} · Unconfirmed", { purpose: label });
  return label + exit;
}

function toolActivityLabel(category: "read" | "search" | "execute", target: string): string {
  if (category === "read") return t("Reading {target}", { target: target || t("file") });
  if (category === "search") return t("Searching for {target}", { target: target || t("file") });
  return t("Running {target}", { target: target || t("command") });
}

export function activityGroupSummary(
  items: TimelineItem[],
  status: WorkBlock["status"],
): {
  label: string;
  category: ActivityCategory;
  attention: boolean;
} {
  const categories = new Set<ActivityCategory>();
  let failed = 0;
  let approvals = 0;
  let attempted = 0;
  for (const item of items) {
    if (item.kind !== "tool") continue;
    const state = toolRowKind(item.row, status);
    if (state === "failed") failed++;
    if (item.row.pending) approvals++;
    if (state === "attempted") attempted++;
    categories.add(activityDescription(item.row).category);
  }
  const phrases = [];
  if (categories.has("read")) phrases.push(t("Reading files"));
  if (categories.has("search")) phrases.push(t("Searching files"));
  if (categories.has("execute")) phrases.push(t("Running commands"));
  if (categories.has("other")) phrases.push(t("Using tools"));
  const base = phrases.map((phrase, i) => (i ? phrase.toLowerCase() : phrase)).join(t(", ")) || t("Thinking");
  const notes = [
    failed ? t("{count} failed", { count: failed }) : "",
    approvals ? t("Approval needed") : "",
    attempted ? t("{count} unconfirmed", { count: attempted }) : "",
  ].filter(Boolean);
  return {
    label: [base, ...notes].join(" · "),
    category:
      (["search", "read", "execute"] as ActivityCategory[]).find((category) => categories.has(category)) ?? "other",
    attention: failed > 0 || approvals > 0,
  };
}

export function thinkingLabel(live: boolean): string {
  return live ? t("Thinking") : t("Thought");
}

export function thinkingPresentation(text: string, live: boolean): { title: string; body: string } {
  const trimmed = text.trim();
  const heading = /^(?:#{1,6} +([^\n]+)|\*\*([^\n]+?)\*\*|__([^\n]+?)__)(?:\r?\n|$)/.exec(trimmed);
  if (!heading) return { title: thinkingLabel(live), body: trimmed };
  const title = (heading[1] ?? heading[2] ?? heading[3]!).replace(/ +#+$/, "").trim();
  return { title, body: trimmed.slice(heading[0].length).trim() };
}

export function sessionPresentation(
  row: ToolRowModel,
  status: WorkBlock["status"],
): { label: string; target: string; preview: string } | null {
  const call = toolBody(row.call) as ReturnType<typeof toolBody> & { text?: string };
  const result = toolBody(row.result);
  if (toolCategory(rowTool(row), rowArgs(row)) !== "session") return null;
  const action = call.interrupt === true ? "interrupt" : (call.action ?? result.action ?? "");
  const state = toolRowKind(row, status);
  const phases: Record<string, string> = { approval: row.pending ? "needed" : "requested", ok: "running" };
  const label = sessionActionLabel(action, phases[state] ?? state);
  if (!label) return null;
  const target = result.title || call.name || call.target || result.sessionId || sessionTargetLabel(action);
  const preview = ["write", "send_message", "followup_task"].includes(action)
    ? (call.text ?? call.task ?? "").replace(/\s+/g, " ").trim()
    : "";
  return { label, target, preview };
}

function sessionTargetLabel(action: string): string {
  if (action === "open") return t("subagent");
  if (action === "new" || action === "fork") return t("session");
  if (action === "list") return t("sessions");
  return t("subagents");
}

function sessionActionLabel(action: string, state: string): string | null {
  const labels: Record<string, () => Record<string, string>> = {
    open: () => ({
      running: t("Creating"),
      failed: t("Failed to create"),
      attempted: t("Tried to create"),
      needed: t("Approval needed to create"),
      requested: t("Approval requested to create"),
    }),
    write: () => ({
      running: t("Sending message to"),
      failed: t("Failed to send message to"),
      attempted: t("Tried to send message to"),
      needed: t("Approval needed to send message to"),
      requested: t("Approval requested to send message to"),
    }),
    followup_task: () => ({
      running: t("Continuing"),
      failed: t("Failed to continue"),
      attempted: t("Tried to continue"),
      needed: t("Approval needed to continue"),
      requested: t("Approval requested to continue"),
    }),
    read: () => ({
      running: t("Reading updates from"),
      failed: t("Failed to read updates from"),
      attempted: t("Tried to read updates from"),
      needed: t("Approval needed to read updates from"),
      requested: t("Approval requested to read updates from"),
    }),
    wait: () => ({
      running: t("Waiting on"),
      failed: t("Failed to wait"),
      attempted: t("Tried to wait"),
      needed: t("Approval needed to wait"),
      requested: t("Approval requested to wait"),
    }),
    interrupt: () => ({
      running: t("Interrupting"),
      failed: t("Failed to interrupt"),
      attempted: t("Tried to interrupt"),
      needed: t("Approval needed to interrupt"),
      requested: t("Approval requested to interrupt"),
    }),
    close: () => ({
      running: t("Closing"),
      failed: t("Failed to close"),
      attempted: t("Tried to close"),
      needed: t("Approval needed to close"),
      requested: t("Approval requested to close"),
    }),
    list: () => ({
      running: t("Listing"),
      failed: t("Failed to list"),
      attempted: t("Tried to list"),
      needed: t("Approval needed to list"),
      requested: t("Approval requested to list"),
    }),
    new: () => ({
      running: t("Starting"),
      failed: t("Failed to start"),
      attempted: t("Tried to start"),
      needed: t("Approval needed to start"),
      requested: t("Approval requested to start"),
    }),
    fork: () => ({
      running: t("Forking into"),
      failed: t("Failed to fork into"),
      attempted: t("Tried to fork into"),
      needed: t("Approval needed to fork into"),
      requested: t("Approval requested to fork into"),
    }),
  };
  const table = labels[action === "send_message" ? "write" : action];
  return table ? (table()[state] ?? null) : null;
}

export function activityGroups(items: TimelineItem[]): TimelineItem[][] {
  const groups: TimelineItem[][] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (item.kind === "text" || !last || last[0]?.kind === "text") groups.push([item]);
    else last.push(item);
  }
  return groups;
}
