import type { ScopeId } from "../../types.ts";
import type { Item } from "../../sessions/items.ts";
import type { MemoryService } from "../memory-service.ts";
import { captureSession, type MemorableCapture, type MemorableToolCall } from "./capture.ts";
import { memorableInject } from "./inject.ts";
import { relayRecord } from "./relay.ts";

export interface MemorableProviderDeps {
  argv: readonly string[];
  env: NodeJS.ProcessEnv;
  loadItems: (sessionId: string) => Promise<Item[]>;
  mask?: (text: string) => string;
  injectTimeoutMs: number;
  recordTimeoutMs: number;
  inject?: typeof memorableInject;
  relay?: typeof relayRecord;
}

function maskInput<T>(input: T, mask: (text: string) => string): T;
function maskInput(input: unknown, mask: (text: string) => string): unknown {
  if (Array.isArray(input)) return input.map((entry) => maskInput(entry, mask));
  if (input && typeof input === "object")
    return Object.fromEntries(Object.entries(input).map(([key, value]) => [mask(key), maskInput(value, mask)]));
  const text = String(input);
  const masked = mask(text);
  return masked === text ? input : masked;
}

function redactCapture(capture: MemorableCapture, mask: (text: string) => string): MemorableCapture {
  return {
    ...capture,
    workflows: capture.workflows.map((workflow) => ({
      ...workflow,
      prompt: mask(workflow.prompt),
      tool_calls: workflow.tool_calls.map((call): MemorableToolCall => ({
        ...call,
        input: maskInput(call.input, mask),
      })),
    })),
  };
}

export function createMemorableMemoryProvider(deps: MemorableProviderDeps): MemoryService {
  const inject = deps.inject ?? memorableInject;
  const relay = deps.relay ?? relayRecord;
  const mask = deps.mask ?? ((text: string) => text);

  return {
    async recall(scopeId: ScopeId, context) {
      const task = context?.query?.trim();
      if (!task) return [];
      const block = await inject(deps.argv, scopeId, task, deps.env, deps.injectTimeoutMs);
      return block ? [{ text: block }] : [];
    },

    async capture(scopeId: ScopeId, _facts, _at, _by, context) {
      if (context?.mode !== "automatic" || !context.sessionId) return 0;
      const capture = redactCapture(
        captureSession(context.sessionId, scopeId, await deps.loadItems(context.sessionId)),
        mask,
      );
      if (!capture.workflows.length) return 0;
      const outcome = await relay(deps.argv, capture, deps.recordTimeoutMs, deps.env);
      if (!outcome.ok) throw new Error(`memorable record refused: ${outcome.reason}`);
      return capture.workflows.length;
    },

    async query() {
      return [];
    },

    async read() {
      return "";
    },
  };
}
