import { query } from "@anthropic-ai/claude-agent-sdk";
import { execFileSync } from "node:child_process";
import {
  openSync,
  closeSync,
  writeSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync,
  existsSync,
  statSync,
  mkdtempSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { readsOnly } from "./review-guard.ts";
import { contentKey } from "./review-key.ts";

const LAYER = dirname(fileURLToPath(import.meta.url));
const REPO = join(LAYER, "..", "..", "..");
const LOCK = join(process.env.TMPDIR ?? "/tmp", "amate-review-runner.lock");
const RECORDS = process.env.AMATE_REVIEW_RECORDS ?? join(REPO, ".generated", "reviews");
const NAMING_GRACE_MS = 60_000;
const STATE = process.env.RATCHET_STATE_DIR ?? join(process.env.HOME ?? "", ".local", "state", "peer-review");

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
}

function budget(changedLines: number): { deadlineMs: number; maxTurns: number } {
  if (changedLines < 200) return { deadlineMs: 15 * 60_000, maxTurns: 24 };
  if (changedLines < 2000) return { deadlineMs: 30 * 60_000, maxTurns: 40 };
  return { deadlineMs: 45 * 60_000, maxTurns: 60 };
}

interface Held {
  head: string;
  pid: number;
  at: string;
}

function readHeld(): Held | undefined {
  try {
    const text = readFileSync(LOCK, "utf8");
    if (text.trim() === "") return undefined;
    return JSON.parse(text) as Held;
  } catch {
    return undefined;
  }
}

function takeLock(head: string): number | undefined {
  try {
    const fd = openSync(LOCK, "wx");
    writeSync(fd, JSON.stringify({ head, pid: process.pid, at: new Date().toISOString() }));
    return fd;
  } catch {
    return undefined;
  }
}

function reapStaleLock(): void {
  if (!existsSync(LOCK)) return;
  const held = readHeld();
  if (held === undefined) {
    if (Date.now() - statSync(LOCK).mtimeMs > NAMING_GRACE_MS) rmSync(LOCK, { force: true });
    return;
  }
  try {
    process.kill(held.pid, 0);
  } catch {
    rmSync(LOCK, { force: true });
  }
}

function forgetCopiesGoneFromDisk(): void {
  execFileSync("git", ["worktree", "prune"], { cwd: REPO, stdio: "ignore" });
}

export function openThrowawayCopy(at: string): string {
  forgetCopiesGoneFromDisk();
  const copy = mkdtempSync(join(tmpdir(), "amate-review-"));
  git("worktree", "add", "--detach", "--quiet", copy, at);
  symlinkSync(join(REPO, "node_modules"), join(copy, "node_modules"), "dir");
  return copy;
}

export function closeThrowawayCopy(copy: string): void {
  try {
    unlinkSync(join(copy, "node_modules"));
    execFileSync("git", ["worktree", "remove", "--force", copy], { cwd: REPO, stdio: "ignore" });
  } catch {
    rmSync(copy, { recursive: true, force: true });
  }
  forgetCopiesGoneFromDisk();
}

async function main(): Promise<number> {
  const base = process.argv[2] ?? "origin/main";
  const head = git("rev-parse", "HEAD");
  const shortHead = head.slice(0, 8);

  reapStaleLock();
  const fd = takeLock(shortHead);
  if (fd === undefined) {
    const held = readHeld();
    process.stderr.write(
      held === undefined
        ? `審査中の体が在ります（いま起動した所で、まだ名乗っていません）。立てません\n`
        : `審査中の体が在ります（head ${held.head}、pid ${held.pid}）。立てません\n`,
    );
    return 3;
  }

  const abort = new AbortController();
  let deadline: NodeJS.Timeout | undefined;
  let copy: string | undefined;
  try {
    const merge = git("merge-base", base, head);
    const stat = git("diff", "--shortstat", `${merge}..${head}`);
    const files = git("diff", "--name-only", `${merge}..${head}`).split("\n").filter(Boolean);
    const changed = Number(/(\d+) insertion/.exec(stat)?.[1] ?? 0) + Number(/(\d+) deletion/.exec(stat)?.[1] ?? 0);
    const { deadlineMs, maxTurns } = budget(changed);

    process.stderr.write(
      `head ${shortHead} ／ ${files.length} file ／ ${changed} 行 ／ 締切 ${deadlineMs / 60000} 分 ／ ${maxTurns} ターン\n`,
    );

    let cutShort = false;
    copy = openThrowawayCopy(head);

    deadline = setTimeout(() => {
      cutShort = true;
      abort.abort();
    }, deadlineMs);
    const denied: string[] = [];
    const started = Date.now();

    const q = query({
      prompt: [
        readFileSync(join(LAYER, "review-prompt.md"), "utf8"),
        `\n## 対象\n\n枝の head は \`${shortHead}\`、base は \`${base}\`（merge-base \`${merge.slice(0, 8)}\`）。`,
        `差分は ${files.length} file、${stat}。`,
        `\n触る file:\n${files.map((f) => `- ${f}`).join("\n")}`,
        `\n差分は \`git diff ${merge.slice(0, 8)}..${shortHead}\` で読めます。`,
      ].join("\n"),
      options: {
        cwd: copy,
        maxTurns,
        abortController: abort,
        allowedTools: ["Read", "Grep", "Glob", "Bash"],
        permissionMode: "bypassPermissions",
        settingSources: ["project"],
        hooks: {
          PreToolUse: [
            {
              matcher: "Bash",
              hooks: [
                async (input) => {
                  const command = String((input as { tool_input?: { command?: string } }).tool_input?.command ?? "");
                  if (readsOnly(command)) return {};
                  denied.push(command.slice(0, 120));
                  return {
                    hookSpecificOutput: {
                      hookEventName: "PreToolUse",
                      permissionDecision: "deny",
                      permissionDecisionReason: "査読者は読む手だけを使います。この命令は読むだけだと示せません",
                    },
                  };
                },
              ],
            },
          ],
        },
      },
    });

    let report = "";
    let turns = 0;
    let cost = 0;
    try {
      for await (const message of q) {
        if (message.type === "result") {
          report = String((message as { result?: string }).result ?? "");
          turns = Number((message as { num_turns?: number }).num_turns ?? 0);
          cost = Number((message as { total_cost_usd?: number }).total_cost_usd ?? 0);
        }
      }
    } finally {
      q.close?.();
    }

    mkdirSync(RECORDS, { recursive: true });
    const record = join(RECORDS, `${shortHead}.md`);
    writeFileSync(
      record,
      [
        `# 目隠しの査読 — \`${shortHead}\``,
        ``,
        `base \`${base}\` ／ ${files.length} file ／ ${stat}`,
        `経過 ${Math.round((Date.now() - started) / 1000)} 秒 ／ ${turns} ターン ／ $${cost.toFixed(3)}`,
        cutShort
          ? `\n**この読みは締切（${deadlineMs / 60000} 分）で切れています。下の本文は途中までです。**`
          : `締切には当たっていません（${deadlineMs / 60000} 分の枠）。`,
        denied.length
          ? `\n書き換えを拒んだ命令 ${denied.length} 件:\n${denied.map((d) => `- \`${d}\``).join("\n")}`
          : ``,
        ``,
        `---`,
        ``,
        report || "（本文が空です。ターン上限で止まった可能性があります）",
        ``,
      ].join("\n"),
    );

    const key = contentKey(REPO);
    let filed: string | undefined;
    if (key !== undefined && report) {
      const seen = join(STATE, "review");
      mkdirSync(seen, { recursive: true });
      filed = join(seen, `${key}.json`);
      const prior = existsSync(filed)
        ? (JSON.parse(readFileSync(filed, "utf8")) as Record<string, unknown>)
        : undefined;
      const mine = {
        by: "amate-review-runner",
        at: new Date().toISOString(),
        session: process.env.CLAUDE_SESSION_ID ?? "unknown",
        launched_by: process.env.AMATE_REVIEW_LAUNCH ?? "hand",
        partial: cutShort,
        note: cutShort
          ? `目隠しの査読。締切（${deadlineMs / 60000} 分）で切れたので、差分を全部読んだとは言えない。内容の判定者として数えないこと。${files.length} file / ${changed} 行 / ${turns} ターン。本文は ${record}。`
          : `目隠しの査読。${files.length} file / ${changed} 行 / ${turns} ターン、締切内に終わったので差分は全部読んでいる。走らせた門と走らせていない門は本文の末尾に列挙してある。本文は ${record}。書き換えを拒んだ命令 ${denied.length} 件。`,
      };
      if (prior) {
        const notes = Array.isArray(prior["notes"]) ? (prior["notes"] as unknown[]) : [];
        writeFileSync(filed, JSON.stringify({ ...prior, notes: [...notes, mine] }));
      } else {
        writeFileSync(filed, JSON.stringify({ sha: head, key, ...mine }));
      }
    }

    process.stderr.write(
      `記録: ${record}（${turns} ターン、$${cost.toFixed(3)}、拒否 ${denied.length} 件）\n` +
        (filed === undefined ? `門の記録: 書けませんでした（鍵が取れないか本文が空）\n` : `門の記録: ${filed}\n`),
    );
    return report ? 0 : 1;
  } finally {
    if (deadline) clearTimeout(deadline);
    if (copy !== undefined) closeThrowawayCopy(copy);
    closeSync(fd);
    rmSync(LOCK, { force: true });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main());
}
