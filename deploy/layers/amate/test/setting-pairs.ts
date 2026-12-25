import assert from "node:assert/strict";

type SettingRow = [env: string, path: string, unset: unknown, set: string | Record<string, string>, used: unknown];

export function assertSettingRows(load: (env: Record<string, string>) => unknown, rows: SettingRow[]): void {
  const at = (env: Record<string, string>, path: string): unknown =>
    path
      .split(".")
      .reduce<unknown>((value, key) => (value as Record<string, unknown> | null | undefined)?.[key], load(env));
  assert.deepEqual(
    Object.fromEntries(
      rows.map(([env, path, , set]) => [
        `${env} ${path}`,
        [at({}, path), at(typeof set === "string" ? { [env]: set } : set, path)],
      ]),
    ),
    Object.fromEntries(rows.map(([env, path, unset, , used]) => [`${env} ${path}`, [unset, used]])),
  );
}
