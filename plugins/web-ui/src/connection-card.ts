import { html, nothing, type TemplateResult } from "lit";
import { Check, Circle, CircleAlert, TriangleAlert, type IconNode } from "lucide";
import { connectorLogo } from "./connector-logo";
import { icon } from "./icons";
import type { ConnectionService } from "./connection-picker";
import { t } from "./i18n.ts";

export type ConnectionOutcome = "" | "checking" | "success" | "cancelled" | "failed" | "expired";

export interface ConnectionStanding {
  outcome: ConnectionOutcome;
  notice: string;
  checked: boolean;
  connected: boolean;
  stale: boolean;
  working: string;
  problem: string;
  connect: () => void;
  reconnect?: () => void;
  disconnect?: () => void;
  add?: () => void;
  recheck?: () => void;
}

type Status = { text: string; tone: string; mark?: IconNode };

function waiting(at: ConnectionStanding | undefined): boolean {
  return !at || at.outcome === "checking" || (!at.checked && !at.working && !at.problem);
}

const unknown: ConnectionStanding = {
  outcome: "",
  notice: "",
  checked: true,
  connected: false,
  stale: false,
  working: "",
  problem: "",
  connect: () => {},
};

function status(at: ConnectionStanding): Status {
  if (at.working) return { text: at.working, tone: "muted" };
  if (at.problem) return { text: at.problem, tone: "error", mark: CircleAlert };
  if (at.outcome === "failed") return { text: at.notice, tone: "error", mark: CircleAlert };
  if (at.connected && !at.stale) return { text: t("Connected"), tone: "success", mark: Check };
  if (at.outcome === "cancelled" || at.outcome === "expired") return { text: at.notice, tone: "muted", mark: Circle };
  if (at.stale) return { text: t("Needs new permissions"), tone: "warning", mark: TriangleAlert };
  return { text: t("Not connected"), tone: "muted", mark: Circle };
}

export function connectionActions(
  name: string | undefined,
  busy: boolean,
  reconnect?: () => void,
  disconnect?: () => void,
  add?: () => void,
): TemplateResult {
  const action = (label: string, aria: string, run: () => void, style: string) =>
    html`<button type="button" class=${style} aria-label=${aria} ?disabled=${busy} @click=${run}>${label}</button>`;
  const who = String(name);
  return html`${add ? action(t("Add account"), t("Add another {service} account", { service: who }), add, "kc-text-action") : nothing}${reconnect ? action(t("Reconnect"), t("Reconnect {service}", { service: who }), reconnect, "kc-text-action") : nothing}${
    disconnect
      ? action(t("Disconnect"), t("Disconnect {service}", { service: who }), disconnect, "kc-text-action danger")
      : nothing
  }`;
}

export function connectionCard(
  service: Pick<ConnectionService, "id" | "logoUrl"> & { name?: string },
  known?: ConnectionStanding,
): TemplateResult {
  const name = service.name ?? nothing;
  const pending = waiting(known);
  const lastSeen = `qm-connection-card:${service.id}`;
  const at = pending ? { ...unknown, connected: localStorage.getItem(lastSeen) === "connected" } : known!;
  const { text, tone, mark } = status(at);
  const busy = pending || Boolean(at.working);
  const button = (label: string, name: string, run: () => void, style = "btn") =>
    html`<button type="button" class=${style} aria-label=${name} ?disabled=${busy} @click=${run}>${label}</button>`;
  const settled = at.checked;
  let next: TemplateResult | typeof nothing = nothing;
  if (settled && at.stale && at.reconnect)
    next = button(
      t("Reconnect"),
      t("Reconnect {service}", { service: String(service.name) }),
      at.reconnect,
      "btn primary",
    );
  else if (settled && !at.connected && at.outcome === "failed")
    next = button(
      t("Try again"),
      t("Try connecting {service} again", { service: String(service.name) }),
      at.connect,
      "btn primary",
    );
  else if (settled && !at.connected)
    next = button(t("Connect"), t("Connect {service}", { service: String(service.name) }), at.connect, "btn primary");
  const looks = ["connector-widget", "connection-card"];
  if (next === nothing && !at.recheck && tone !== "error") looks.push("compact");
  if (!pending) {
    if (looks.includes("compact")) localStorage.setItem(lastSeen, "connected");
    else localStorage.removeItem(lastSeen);
  }
  if (tone === "success") looks.push("connected");
  if (tone === "success" && at.outcome === "success") looks.push("just-connected");
  if (pending) looks.push("pending");
  return html`<div
    class=${looks.join(" ")}
    data-tone=${tone}
    aria-busy=${pending ? "true" : nothing}
    role="group"
    aria-label=${name}
  >
    ${connectorLogo(service.id, service.logoUrl)}
    <span class="connector-widget-text">
      <strong>${service.name ?? "\u00a0"}</strong>
      <small class="connection-card-status" role="status">${mark ? icon(mark, 12) : nothing}${text}</small>
    </span>
    <span class="connection-card-actions"
      >${settled ? connectionActions(service.name, busy, at.outcome === "failed" && !at.stale ? at.reconnect : undefined, at.disconnect, tone === "success" ? at.add : undefined) : nothing}${at.recheck ? button(t("Check again"), t("Check {service} again", { service: String(service.name) }), at.recheck) : nothing}${next}</span
    >
  </div>`;
}
