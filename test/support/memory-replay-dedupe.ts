import type { ReplayDedupe } from "../../src/auth/replay-dedupe.ts";

export function memoryReplayDedupe(): ReplayDedupe {
  const held = new Map<string, number>();
  return {
    async claim(eventId, expiresAtMs) {
      if ((held.get(eventId) ?? 0) > Date.now()) return false;
      held.set(eventId, expiresAtMs);
      return true;
    },
  };
}
