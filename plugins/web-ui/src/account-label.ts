import { t } from "./i18n.ts";
import type { Me } from "./shell-state.ts";

export function accountLabel(me: Pick<Me, "user" | "displayName"> | null | undefined): string {
  const name = me?.displayName?.trim() || "";
  const email = me?.user?.includes("@") ? me.user : "";
  if (name && email && name !== email) return t("{name} ({email})", { name, email });
  return name || me?.user || "";
}
