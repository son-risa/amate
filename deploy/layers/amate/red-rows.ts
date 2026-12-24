import type { TestEvent } from "node:test/reporters";

export type RedRow = { file: string; name: string; message: string; assertion: boolean };

export default async function* redRows(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const stderr = new Map<string, string>();
  for await (const event of events) {
    if (event.type === "test:stderr")
      stderr.set(event.data.file, (stderr.get(event.data.file) ?? "") + event.data.message);
    if (event.type !== "test:fail") continue;
    const error = event.data.details.error as Error & { failureType?: string; cause?: unknown };
    if (error.failureType === "subtestsFailed") continue;
    const cause = error.cause instanceof Error ? (error.cause as NodeJS.ErrnoException) : undefined;
    const row: RedRow = {
      file: event.data.file ?? "",
      name: event.data.name,
      message: String(cause?.message ?? stderr.get(event.data.name) ?? error.message),
      assertion: cause?.code === "ERR_ASSERTION",
    };
    yield `${JSON.stringify(row)}\n`;
  }
}

export function parseRedRows(text: string): RedRow[] {
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as RedRow);
}
