import { isUuid } from "../../chassis/src/uuid.ts";
import { reportHandledError } from "./browser-errors.ts";
import { api } from "./core-fetch.ts";
import { t } from "./i18n.ts";

const labels = new Map<string, string>();
const displayNames = new Map<string, string>();
const requested = new Set<string>();
const pending = new Map<string, Promise<boolean>>();
let generation = 0;

export function resetScopeLabels(): void {
  generation += 1;
  labels.clear();
  displayNames.clear();
  requested.clear();
  pending.clear();
}

export function isOpaquePersonId(value: string): boolean {
  return value.includes(":") || isUuid(value);
}

export function personalScopeOf(ref: string | null | undefined): string | null {
  const trimmed = ref?.trim();
  if (!trimmed || trimmed.startsWith("system:") || trimmed.startsWith("pack:")) return null;
  if (trimmed.startsWith("personal:")) {
    const inner = trimmed.slice("personal:".length);
    return !inner || inner.startsWith("system:") || inner.startsWith("pack:") ? null : trimmed;
  }
  return `personal:${trimmed}`;
}

export async function loadScopeLabels(scopes: Iterable<string>): Promise<boolean> {
  const wanted = [...new Set(scopes)].filter(
    (scope) =>
      (scope.startsWith("personal:") || scope.startsWith("channel:") || scope.startsWith("team:")) &&
      !requested.has(scope),
  );
  const missing = wanted.filter((scope) => !pending.has(scope));
  if (missing.length) {
    const gen = generation;
    const query = missing.map((scope) => `scope=${encodeURIComponent(scope)}`).join("&");
    const request: Promise<boolean> = api<{ labels: Record<string, string>; names?: Record<string, string> } | null>(
      `/api/scope-labels?${query}`,
    )
      .then((found) => {
        if (gen !== generation) return false;
        if (!found?.labels) throw new Error(t("Could not load names."));
        rememberScopeLabels(found.labels, found.names);
        for (const scope of missing) requested.add(scope);
        return true;
      })
      .catch((error: unknown) => {
        reportHandledError("web:scope_labels", error);
        throw error;
      })
      .finally(() => {
        for (const scope of missing) if (pending.get(scope) === request) pending.delete(scope);
      });
    for (const scope of missing) pending.set(scope, request);
  }
  const settled = await Promise.allSettled(wanted.map((scope) => pending.get(scope)));
  const failed = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failed) throw failed.reason;
  return settled.some((result) => result.status === "fulfilled" && result.value === true);
}

export function scopePerson(scope: string): string {
  return (labels.get(scope) ?? scope).slice("personal:".length);
}

export function scopePersonName(scope: string): string | undefined {
  return displayNames.get(scope);
}

export function scopePersonLabel(scope: string): string {
  return displayNames.get(scope) ?? scopePerson(scope);
}

export function scopeName(scope: string | null): string | null {
  return ((scope?.startsWith("channel:") || scope?.startsWith("team:")) && labels.get(scope)) || null;
}

export function rememberScopeLabels(
  found: Record<string, string> | undefined,
  names?: Record<string, string> | undefined,
): void {
  for (const [scope, label] of Object.entries(found ?? {})) labels.set(scope, label);
  for (const [scope, name] of Object.entries(names ?? {})) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    displayNames.set(scope, trimmed);
    const alias = labels.get(scope);
    if (alias?.startsWith("personal:")) {
      displayNames.set(alias, trimmed);
      if (!labels.has(alias)) labels.set(alias, alias);
    }
  }
}
