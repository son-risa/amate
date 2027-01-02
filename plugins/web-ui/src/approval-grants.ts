import { html, type TemplateResult } from "lit";
import { api } from "./core-fetch";
import { deepLinkPath, UI_BASE } from "./deep-link";
import { formatMessageTime } from "./message-time";
import { reportHandledError } from "./browser-errors";
import { sessionTitle, type TitledSession } from "./sessions";
import { can } from "./shell-state";
import { errMessage } from "../../chassis/src/errors";
import { t } from "./i18n.ts";

interface ApprovalGrant {
  id: string;
  covers: string;
  scope: "session" | "always";
  createdAt: number;
  sessionId?: string;
}

const state = {
  grants: null as ApprovalGrant[] | null,
  chats: new Map<string, TitledSession>(),
  error: "",
  revoking: new Set<string>(),
};

export async function loadApprovalGrants(redraw: () => void): Promise<void> {
  try {
    const listed = await api<{ grants: ApprovalGrant[]; sessions: TitledSession[] }>("/api/approval-grants");
    state.chats = new Map(listed.sessions.map((session) => [session.id, session]));
    state.grants = listed.grants;
    state.error = "";
  } catch (error) {
    reportHandledError("web:approval_grants", error);
    state.error = t("Could not load your standing approvals: {problem}", { problem: errMessage(error) });
  }
  redraw();
}

async function revoke(grant: ApprovalGrant, redraw: () => void): Promise<void> {
  state.revoking.add(grant.id);
  redraw();
  try {
    await api(`/api/approval-grants/${encodeURIComponent(grant.id)}`, { method: "DELETE" });
    state.grants = (state.grants ?? []).filter((g) => g.id !== grant.id);
    state.error = "";
  } catch (error) {
    reportHandledError("web:approval_grant_revoke", error);
    state.error = t("Could not revoke that approval: {problem}", { problem: errMessage(error) });
  }
  state.revoking.delete(grant.id);
  redraw();
}

function lasts(grant: ApprovalGrant): TemplateResult {
  const since = t("since {time}", { time: formatMessageTime(grant.createdAt) });
  if (grant.scope === "always" || !grant.sessionId) return html`${t("Always, in every session")} · ${since}`;
  const session = state.chats.get(grant.sessionId);
  const title = session ? sessionTitle(session) : t("a chat");
  return html`${t("Only in")} <a href=${deepLinkPath(UI_BASE, "chats", grant.sessionId)}>${title}</a> · ${since}`;
}

function summary(grants: ApprovalGrant[]): TemplateResult | string {
  if (state.error) return html`<span class="settings-row-error">${state.error}</span>`;
  if (!state.grants) return t("Loading…");
  if (!grants.length) return t("None saved. Choose “This session” or “Always” on an approval card to add one.");
  return can("auto-pilot")
    ? t("These run without asking. Revoke one and QM asks again, unless Full autonomy is on.")
    : t("These run without asking. Revoke one and QM asks again.");
}

export function approvalGrantRows(redraw: () => void): TemplateResult {
  const grants = [...(state.grants ?? [])].sort((a, b) => b.createdAt - a.createdAt);
  return html`
    <div class="settings-row">
      <div class="settings-row-copy">
        <div class="settings-row-title">${t("Standing approvals")}</div>
        <div class="settings-row-note">${summary(grants)}</div>
      </div>
    </div>
    ${grants.map(
      (grant) => html`
        <div class="settings-row">
          <div class="settings-row-copy">
            <div class="settings-row-title" dir="auto">${grant.covers}</div>
            <div class="settings-row-note">${lasts(grant)}</div>
          </div>
          <button
            class="btn settings-row-action"
            type="button"
            ?disabled=${state.revoking.has(grant.id)}
            @click=${() => void revoke(grant, redraw)}
          >
            ${t("Revoke")}
          </button>
        </div>
      `,
    )}
  `;
}
