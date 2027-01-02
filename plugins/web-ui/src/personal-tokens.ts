import { LitElement, html, nothing } from "lit";
import { errMessage } from "../../chassis/src/errors";
import { reportHandledError } from "./browser-errors";
import { api } from "./core-fetch";
import { locale, t } from "./i18n.ts";
import { settingsSection } from "./settings-layout";

const PATH = "/api/personal-tokens";
const DAY_MS = 86_400_000;
const dayFromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

interface Token {
  id: string;
  name: string;
  expiresAt: string;
}

class PersonalTokens extends LitElement {
  static properties = {
    tokens: { state: true },
    issued: { state: true },
    error: { state: true },
    busy: { state: true },
  };
  private tokens: Token[] = [];
  private issued = "";
  private error = "";
  private busy = false;

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    void this.change();
  }

  private async change(write?: () => Promise<{ token?: string }>) {
    this.busy = true;
    this.error = "";
    try {
      if (write) this.issued = (await write()).token ?? "";
      this.tokens = (await api<{ tokens?: Token[] }>(PATH)).tokens ?? [];
    } catch (error) {
      reportHandledError("web:personal_tokens", error);
      this.error = errMessage(error);
    } finally {
      this.busy = false;
    }
  }

  private create(event: SubmitEvent) {
    event.preventDefault();
    const form = new FormData(event.currentTarget as HTMLFormElement);
    const body = JSON.stringify({
      name: form.get("name"),
      expiresAt: new Date(String(form.get("expiry"))).toISOString(),
    });
    void this.change(() => api(PATH, { method: "POST", body }));
  }

  protected render() {
    return settingsSection(
      t("Personal tokens"),
      html`
        <form class="settings-row" @submit=${this.create}>
          <div class="settings-row-copy">
            <div class="settings-row-title">${t("Start QM from a script")}</div>
            <div class="settings-row-note">
              ${t("Use it with qm chat or the QM API to start, read and continue your sessions. If you’re an admin, it can only read them.")}
            </div>
            <label class="project-name-field"
              ><span>${t("Name")}</span><input name="name" required placeholder=${t("Laptop scripts")}
            /></label>
            <label class="project-name-field"
              ><span>${t("Expires")}</span
              ><input name="expiry" type="date" required min=${dayFromNow(1)} value=${dayFromNow(30)}
            /></label>
          </div>
          <button class="btn settings-row-action" ?disabled=${this.busy}>${t("Create token")}</button>
        </form>
        ${
          this.issued
            ? html`<div class="settings-row">
                <label class="settings-row-copy project-name-field"
                  ><span>${t("Copy this token now. It won’t be shown again.")}</span
                  ><input
                    readonly
                    .value=${this.issued}
                    @focus=${(e: Event) => (e.target as HTMLInputElement).select()}
                /></label>
              </div>`
            : nothing
        }
        ${this.tokens.map(
          ({ id, name, expiresAt }) =>
            html`<div class="settings-row">
              <div class="settings-row-copy">
                <div class="settings-row-title">${name}</div>
                <div class="settings-row-note">
                  ${t("Expires {when}", { when: new Date(expiresAt).toLocaleDateString(locale()) })}
                </div>
              </div>
              <button
                class="btn settings-row-action"
                type="button"
                aria-label=${t("Revoke {name}", { name })}
                ?disabled=${this.busy}
                @click=${() => this.change(() => api(`${PATH}/${id}`, { method: "DELETE" }))}
              >
                ${t("Revoke")}
              </button>
            </div>`,
        )}
        ${this.error ? html`<p class="settings-row-error" role="alert">${this.error}</p>` : nothing}
      `,
    );
  }
}

if (!customElements.get("qm-personal-tokens")) customElements.define("qm-personal-tokens", PersonalTokens);
