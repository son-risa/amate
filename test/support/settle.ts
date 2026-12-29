import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import type { Scheduler } from "../../src/cron/scheduler.ts";
import type { Core } from "../../src/wiring.ts";
import type { TurnRequest } from "../../src/types.ts";

export async function runNowSettled(scheduler: Scheduler, cronId: string): Promise<void> {
  const r = await scheduler.runNow(cronId);
  if (r.started) await r.settled;
}

export async function firstAttemptFailed(built: Core, request: TurnRequest): Promise<void> {
  built.runtime.start();
  const queued = await built.app.turn({ ...request, async: true });
  await settle(async () => (await built.runs.get(queued.runId!))?.errorAttempts === 1);
}

export const settle = async (check: () => boolean | Promise<boolean>, timeoutMs = 15_000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
      lastError = undefined;
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`condition never held within ${timeoutMs}ms`, { cause: lastError });
};

export async function settlesTo<T>(read: () => T | Promise<T>, expected: T): Promise<void> {
  await settle(async () => isDeepStrictEqual(await read(), expected)).catch(async (timedOut) => {
    assert.deepEqual(await read(), expected);
    throw timedOut;
  });
}

export async function unrefused<T>(ask: () => T | Promise<T>): Promise<T> {
  let answer: { value: T } | undefined;
  await assert.doesNotReject(async () => {
    answer = { value: await ask() };
  });
  return answer!.value;
}

export async function fireSettled(built: Core, cronId: string, start: () => Promise<{ status: number } | void>) {
  const { total } = await built.crons.listFires(cronId);
  const answer = await start();
  if (answer) assert.equal(answer.status, 200, JSON.stringify(answer));
  await settle(async () => {
    const fires = await built.crons.listFires(cronId);
    return fires.total > total && fires.runs.every((run) => run.status !== "running");
  });
}
