import { html, nothing, type TemplateResult } from "lit";
import { api } from "./core-fetch";
import { errMessage } from "../../chassis/src/errors";
import { can } from "./shell-state";
import { t } from "./i18n.ts";

interface PersonaSlackStatus {
  status: "unconnected" | "pending_install" | "connected";
  appId?: string;
  botUserId?: string;
  teamId?: string;
  teamName?: string;
  oauthAuthorizeUrl?: string;
  hasOrgConfigToken: boolean;
  publicUrlConfigured: boolean;
  manifestCreateUrl: string;
  slackIconWarning?: string;
}

interface PersonaSlackUiState {
  personaId: string;
  loading: boolean;
  busy: boolean;
  status: PersonaSlackStatus | null;
  showSetup: boolean;
  showManual: boolean;
  error: string;
  notice: string | TemplateResult;
}

let state: PersonaSlackUiState | null = null;
let loadSeq = 0;

export function resetPersonaSlack(): void {
  loadSeq++;
  state = null;
}

export async function loadPersonaSlack(personaId: string, redraw: () => void): Promise<void> {
  const seq = ++loadSeq;
  state = {
    personaId,
    loading: true,
    busy: false,
    status: null,
    showSetup: false,
    showManual: false,
    error: "",
    notice: "",
  };
  redraw();
  try {
    const status = await api<PersonaSlackStatus>(`/api/personas/${encodeURIComponent(personaId)}/slack`);
    if (seq !== loadSeq || !state || state.personaId !== personaId) return;
    state.status = status;
    state.loading = false;
  } catch (e) {
    if (seq !== loadSeq || !state || state.personaId !== personaId) return;
    state.loading = false;
    state.error = errMessage(e, t("Couldn't load Slack app status."));
  }
  redraw();
}

export function personaSlackSection(
  personaId: string,
  redraw: () => void,
  iconNotice: (done: string, warning?: string) => string | TemplateResult,
): TemplateResult | typeof nothing {
  if (!state || state.personaId !== personaId) return nothing;
  const current = state;
  const isOrgAdmin = can("admin") || can("owner");

  const runCreate = async (body: Record<string, unknown> = {}) => {
    current.busy = true;
    current.error = "";
    current.notice = "";
    redraw();
    try {
      const next = await api<PersonaSlackStatus>(`/api/personas/${encodeURIComponent(personaId)}/slack/create`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      current.status = next;
      current.showSetup = false;
      current.notice = iconNotice(
        t("Slack app created. Click Install in Slack to finish connecting."),
        next.slackIconWarning,
      );
      if (next.oauthAuthorizeUrl) window.open(next.oauthAuthorizeUrl, "_blank", "noopener");
    } catch (e) {
      current.error = errMessage(e, t("Couldn't create Slack app."));
    }
    current.busy = false;
    redraw();
  };

  const onAddClick = () => {
    if (current.status?.hasOrgConfigToken && current.status.publicUrlConfigured) {
      void runCreate();
    } else {
      current.showSetup = !current.showSetup;
      current.error = "";
      redraw();
    }
  };

  const submitConfigToken = async (e: SubmitEvent) => {
    e.preventDefault();
    if (current.busy) return;
    const form = e.currentTarget as HTMLFormElement;
    const raw = ((form.elements.namedItem("token") as HTMLInputElement | null)?.value ?? "").trim();
    const saveOrg = Boolean((form.elements.namedItem("saveOrg") as HTMLInputElement | null)?.checked);
    if (!raw) {
      current.error = t("Paste a Slack App Configuration refresh token (xoxe-1-…) or access token (xoxe.xoxp-…).");
      redraw();
      return;
    }
    const tokenBody = raw.startsWith("xoxe.") ? { accessToken: raw } : { refreshToken: raw };
    const createBody = raw.startsWith("xoxe.") ? { configToken: raw } : { refreshToken: raw };
    current.busy = true;
    current.error = "";
    redraw();
    try {
      if (isOrgAdmin && saveOrg) {
        await api("/api/admin/slack-config-token", { method: "PUT", body: JSON.stringify(tokenBody) });
        await runCreate({});
      } else {
        await runCreate(createBody);
      }
    } catch (err) {
      current.error = errMessage(err, t("Couldn't save config token."));
      current.busy = false;
      redraw();
    }
  };

  const submitManual = async (e: SubmitEvent) => {
    e.preventDefault();
    if (current.busy) return;
    const form = e.currentTarget as HTMLFormElement;
    const botToken = ((form.elements.namedItem("botToken") as HTMLInputElement | null)?.value ?? "").trim();
    const signingSecret = ((form.elements.namedItem("signingSecret") as HTMLInputElement | null)?.value ?? "").trim();
    current.busy = true;
    current.error = "";
    redraw();
    try {
      current.status = await api<PersonaSlackStatus>(`/api/personas/${encodeURIComponent(personaId)}/slack`, {
        method: "PUT",
        body: JSON.stringify({ botToken, signingSecret }),
      });
      current.showSetup = false;
      current.showManual = false;
      current.notice = t("Slack app connected.");
    } catch (err) {
      current.error = errMessage(err, t("Couldn't connect Slack app."));
    }
    current.busy = false;
    redraw();
  };

  const disconnect = async (deleteRemote: boolean) => {
    if (current.busy) return;
    const prompt = deleteRemote
      ? t("Disconnect and delete this Slack app from Slack?")
      : t("Disconnect this Slack app from the bot?");
    if (!window.confirm(prompt)) return;
    current.busy = true;
    current.error = "";
    current.notice = "";
    redraw();
    try {
      current.status = await api<PersonaSlackStatus>(`/api/personas/${encodeURIComponent(personaId)}/slack`, {
        method: "DELETE",
        body: JSON.stringify({ deleteRemote }),
      });
      current.notice = t("Slack app disconnected.");
    } catch (err) {
      current.error = errMessage(err, t("Couldn't disconnect Slack app."));
    }
    current.busy = false;
    redraw();
  };

  const status = current.status;

  const bodyTpl = (): TemplateResult => {
    if (current.loading) return html`<div class="hint">${t("Loading…")}</div>`;
    if (status?.status === "connected") {
      return html`<div class="persona-slack-connected">
        <div class="hint">
          ${status.teamName ? t("Connected to {team}", { team: status.teamName }) : t("Connected")}${
            status.appId ? ` · ${t("App {id}", { id: status.appId })}` : ""
          }
        </div>
        <div class="actions">
          <button class="btn small" type="button" ?disabled=${current.busy} @click=${() => void disconnect(false)}>
            ${t("Disconnect")}
          </button>
          ${
            status.hasOrgConfigToken && status.appId
              ? html`<button
                  class="btn small"
                  type="button"
                  ?disabled=${current.busy}
                  @click=${() => void disconnect(true)}
                >
                  ${t("Disconnect & delete in Slack")}
                </button>`
              : nothing
          }
        </div>
      </div>`;
    }
    if (status?.status === "pending_install") {
      return html`<div class="persona-slack-pending">
        <div class="hint">
          ${t("App created ({id}). Finish installing it in Slack:", { id: status.appId ?? t("pending") })}
        </div>
        <div class="actions">
          ${
            status.oauthAuthorizeUrl
              ? html`<a
                  class="btn primary small"
                  href=${status.oauthAuthorizeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  >${t("Install in Slack")}</a
                >`
              : nothing
          }
          <button class="btn small" type="button" ?disabled=${current.busy} @click=${() => void disconnect(false)}>
            ${t("Cancel")}
          </button>
        </div>
      </div>`;
    }
    if (!current.showSetup || !status)
      return html`<div class="hint">${t("Give this bot its own Slack bot user and @handle.")}</div>`;
    if (current.showManual)
      return html`<form class="bot-setup" @submit=${submitManual}>
        <p class="bot-setup-lead">
          ${t("Paste the Bot Token and Signing Secret from your app. Need one?")}
          <a href=${status.manifestCreateUrl} target="_blank" rel="noopener noreferrer"
            >${t("Create it from our manifest")}</a
          >.
        </p>
        <label class="bot-setup-field"
          ><span>${t("Bot token")}</span
          ><input name="botToken" type="password" autocomplete="off" placeholder="xoxb-…" required
        /></label>
        <label class="bot-setup-field"
          ><span>${t("Signing secret")}</span><input name="signingSecret" type="password" autocomplete="off" required
        /></label>
        <div class="bot-setup-actions">
          <button class="btn primary small" type="submit" ?disabled=${current.busy}>
            ${current.busy ? t("Connecting…") : t("Connect app")}
          </button>
          <button class="bot-setup-alt" type="button" @click=${() => toggleManual(false)}>${t("Back")}</button>
        </div>
      </form>`;
    if (!status.publicUrlConfigured)
      return html`<div class="bot-setup">
        <p class="bot-setup-lead">
          ${t("Automatic app creation needs")} <code>PUBLIC_WEB_URL</code> ${t("set on this instance.")}
        </p>
        <button class="bot-setup-alt" type="button" @click=${() => toggleManual(true)}>
          ${t("Connect an existing Slack app")}
        </button>
      </div>`;
    return html`<form class="bot-setup" @submit=${submitConfigToken}>
      <ol class="bot-setup-steps">
        <li>
          ${t("Open")}
          <a href="https://api.slack.com/apps" target="_blank" rel="noopener noreferrer">api.slack.com/apps</a>
          ${t("and choose")} <strong>Generate Token</strong> ${t("under App Configuration Tokens.")}
        </li>
        <li>${t("Paste the refresh token here.")}</li>
      </ol>
      <div class="bot-setup-row">
        <input
          name="token"
          type="password"
          autocomplete="off"
          aria-label=${t("App configuration refresh token")}
          placeholder="xoxe-1-…"
          ?disabled=${current.busy}
        />
        <button class="btn primary small" type="submit" ?disabled=${current.busy}>
          ${current.busy ? t("Creating…") : t("Create app")}
        </button>
      </div>
      ${
        isOrgAdmin
          ? html`<label class="bot-setup-check">
              <input name="saveOrg" type="checkbox" checked ?disabled=${current.busy} />
              <span>${t("Remember for this workspace so the next bot is one click")}</span>
            </label>`
          : nothing
      }
      <button class="bot-setup-alt" type="button" @click=${() => toggleManual(true)}>
        ${t("Use an existing Slack app instead")}
      </button>
    </form>`;
  };
  const toggleManual = (on: boolean) => {
    current.showManual = on;
    redraw();
  };

  return html`<section class="persona-section persona-slack-section">
    <div class="persona-section-head">
      <h3>${t("Slack app")}</h3>
      ${
        status?.status === "unconnected"
          ? html`<button class="btn persona-action" type="button" ?disabled=${current.busy} @click=${onAddClick}>
              ${current.showSetup ? t("Cancel") : t("Add Slack app")}
            </button>`
          : nothing
      }
    </div>
    ${current.notice ? html`<div class="action-notice" role="status">${current.notice}</div>` : nothing}
    ${current.error ? html`<div class="form-error" role="alert">${current.error}</div>` : nothing} ${bodyTpl()}
  </section>`;
}
