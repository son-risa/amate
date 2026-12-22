import { html, nothing, render, type TemplateResult } from "lit";
import { Check, ChevronDown, Pencil, Plus } from "lucide";
import { live } from "lit/directives/live.js";
import { api } from "./core-fetch";
import { locale, t } from "./i18n.ts";
import { errMessage } from "../../chassis/src/errors";
import { actionSnippet, closeFormMenus, copyText, relTime, setFormMenuValue, toggleFormMenu } from "./ui";
import { icon } from "./icons";
import { listBackLink, listPageTpl } from "./list-page";
import { ensureContexts, scopeChip } from "./contexts";
import { appState } from "./shell";
import { deepLinkPath, isPlainLeftClick, UI_BASE } from "./deep-link";
import { tip } from "./tooltip";

export interface WebhookView {
  id: string;
  ownerScopeId: string;
  owner: string;
  title?: string;
  action: string;
  verification: { scheme: string; secret?: string };
  filters?: Array<{ path: string; in: string[] }>;
  destination?: { type: string; target: string } | null;
  enabled: boolean;
  createdAt: number;
  lastFiredAt?: number;
  lastDeliveryId?: string;
  lastError?: string;
  url: string;
  canEdit?: boolean;
}

type WebhookScheme = "hmac-sha256" | "github" | "slack" | "stripe" | "linear" | "token" | "standard-webhooks";

function webhookSchemes(): Array<{ value: WebhookScheme; label: string; guidance: string }> {
  return [
    {
      value: "hmac-sha256",
      label: t("Generic HMAC-SHA256"),
      guidance: t("Send the digest in X-Signature as hex or sha256=<hex>."),
    },
    {
      value: "github",
      label: "GitHub",
      guidance: t("Use this URL as the payload URL and the signing secret as GitHub's webhook secret."),
    },
    {
      value: "slack",
      label: "Slack",
      guidance: t("Use the Slack app signing secret. Requests older than five minutes are rejected."),
    },
    {
      value: "stripe",
      label: "Stripe",
      guidance: t("Use the endpoint signing secret shown by Stripe for this destination."),
    },
    {
      value: "linear",
      label: "Linear",
      guidance: t("Use the webhook signing secret shown by Linear. Payloads older than one minute are rejected."),
    },
    {
      value: "token",
      label: t("Token (no signature)"),
      guidance: t(
        "For senders that cannot sign. Send the secret as Authorization: Bearer <secret>, or add ?token=<secret> to the URL when the sender cannot set headers.",
      ),
    },
    {
      value: "standard-webhooks",
      label: "Standard Webhooks",
      guidance: t("Use the whsec_ signing secret from the sender. Requests older than five minutes are rejected."),
    },
  ];
}

let webhookList: WebhookView[] = [];
let webhooksScope: string | null = null;
let webhooksPageHost: HTMLElement | null = null;
let webhooksLoading = false;
let webhooksNotice = "";
let webhooksSearch = "";
let webhookRefreshSeq = 0;
let pendingWebhookId: string | null = null;
let webhooksNoticeSticky = "";

export function resetActiveWebhook(): void {
  webhooksScope = null;
}

export function openWebhookById(id: string): void {
  pendingWebhookId = id;
}

function syncWebhookUrl(webhookId: string | null, push = false): void {
  if (appState.currentView !== "webhooks") return;
  const next = deepLinkPath(UI_BASE, "webhooks", null, null, webhookId);
  if (`${location.pathname}${location.search}` === next) return;
  if (push) history.pushState(null, "", next);
  else history.replaceState(null, "", next);
}

export function routeWebhooksHistory(webhookId: string | null): void {
  if (appState.currentView !== "webhooks") return;
  const webhook = webhookId ? webhookList.find((w) => w.id === webhookId) : undefined;
  if (webhook) openWebhook(webhook);
  else drawWebhooksPage();
}

async function refreshWebhooks(opts: { showLoading?: boolean } = {}): Promise<boolean> {
  const seq = ++webhookRefreshSeq;
  if (opts.showLoading) {
    webhooksLoading = true;
    webhooksNotice = "";
  }
  try {
    const r = await api<{ webhooks: WebhookView[] }>("/api/webhooks");
    if (seq !== webhookRefreshSeq) return false;
    webhookList = r.webhooks ?? [];
    webhooksNotice = "";
    return true;
  } catch (e) {
    if (seq !== webhookRefreshSeq) return false;
    webhooksNotice = errMessage(e, t("Failed to load webhooks."));
    return false;
  } finally {
    if (seq === webhookRefreshSeq) webhooksLoading = false;
  }
}

export async function renderWebhooksPage(): Promise<void> {
  if (appState.currentView !== "webhooks") return;
  await ensureContexts();
  drawWebhooksPage();
  const loaded = await refreshWebhooks({ showLoading: webhookList.length === 0 });
  const wanted = pendingWebhookId;
  pendingWebhookId = null;
  if (appState.currentView !== "webhooks") return;
  if (!loaded) return drawWebhooksPage();
  const webhook = wanted ? webhookList.find((w) => w.id === wanted) : undefined;
  if (wanted && !webhook) {
    webhooksNoticeSticky = t("That webhook wasn't found, or you don't have access to it.");
  }
  if (webhook) openWebhook(webhook);
  else drawWebhooksPage();
}

function drawWebhooksPage(): void {
  if (appState.currentView !== "webhooks" || !appState.mainEl) return;
  syncWebhookUrl(null);
  if (!webhooksPageHost || webhooksPageHost.parentElement !== appState.mainEl) {
    webhooksPageHost = document.createElement("div");
    webhooksPageHost.className = "pane webhooks-page";
    appState.mainEl.replaceChildren(webhooksPageHost);
  }
  const rows = [...webhookList]
    .filter((w) => (webhooksScope ? w.ownerScopeId === webhooksScope : true))
    .filter(
      (w) =>
        !webhooksSearch.trim() ||
        `${w.title ?? ""} ${w.action} ${w.verification.scheme}`
          .toLowerCase()
          .includes(webhooksSearch.trim().toLowerCase()),
    )
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((w) => webhookPageRow(w));
  let empty = t("No webhooks yet.");
  if (webhooksNotice) empty = webhooksNotice;
  else if (webhooksLoading && webhookList.length === 0) empty = t("Loading webhooks…");
  else if (webhooksScope) empty = t("No webhooks in this context.");
  const noticeRow = webhooksNoticeSticky ? [html`<div class="action-notice">${webhooksNoticeSticky}</div>`] : [];
  webhooksNoticeSticky = "";
  render(
    listPageTpl({
      title: t("Webhooks"),
      scope: webhooksScope,
      onScope: (s) => {
        webhooksScope = s;
        drawWebhooksPage();
      },
      action: { label: t("New webhook"), onClick: showNewWebhook },
      search: {
        value: webhooksSearch,
        placeholder: t("Search webhooks"),
        onInput: (value) => {
          webhooksSearch = value;
          drawWebhooksPage();
        },
      },
      rows: [...noticeRow, ...rows],
      empty,
    }),
    webhooksPageHost,
  );
}

function webhookPageRow(w: WebhookView): TemplateResult {
  let lastRun = t("never fired");
  if (w.lastError) lastRun = t("errored");
  else if (w.lastFiredAt) lastRun = relTime(w.lastFiredAt);
  return html`
    <a
      class="list-row"
      href=${deepLinkPath(UI_BASE, "webhooks", null, null, w.id)}
      @click=${(event: MouseEvent) => {
        if (!isPlainLeftClick(event)) return;
        event.preventDefault();
        openWebhook(w, { push: true });
      }}
    >
      <span class="list-row-title" dir="auto">${w.title?.trim() || actionSnippet(w.action)}</span>
      <span class="list-row-meta">
        ${scopeChip(w.ownerScopeId)}
        <span class="badge">${w.verification.scheme}</span>
        <span class="badge">${w.enabled ? t("Enabled") : t("Disabled")}</span>
        <span class="list-row-date">${lastRun}</span>
      </span>
    </a>
  `;
}

function copyRow(text: string) {
  return html`
    <div class="copyrow">
      <code class="mono">${text}</code>
      <button class="btn" @click=${(e: Event) => void copyText(text, e.currentTarget as HTMLButtonElement)}>
        <span>${t("Copy")}</span>
      </button>
    </div>
  `;
}

function webhookTitleTpl(w: WebhookView, editing: boolean): TemplateResult {
  const title = w.title?.trim() || t("Webhook");
  if (!w.canEdit) return html`<h2 class="cron-title" dir="auto">${title}</h2>`;
  if (editing)
    return html`<form
      class="cron-title-form"
      @submit=${(e: SubmitEvent) => void saveWebhookTitle(e, w)}
      @keydown=${(e: KeyboardEvent) => e.key === "Escape" && openWebhook(w)}
    >
      <input name="title" aria-label=${t("Title")} .value=${live(w.title ?? "")} required />
      <button class="btn" type="button" @click=${() => openWebhook(w)}>${t("Cancel")}</button>
      <button class="btn primary" type="submit">${t("Save")}</button>
    </form>`;
  return html`<h2 class="cron-title" dir="auto">
    <button
      class="cron-title-button"
      type="button"
      ${tip(t("Rename"))}
      @click=${() => openWebhook(w, { editing: "title" })}
    >
      <span>${title}</span>${icon(Pencil, 14)}
    </button>
  </h2>`;
}

async function saveWebhookTitle(event: SubmitEvent, w: WebhookView): Promise<void> {
  event.preventDefault();
  const control = (event.currentTarget as HTMLFormElement).elements.namedItem("title") as HTMLInputElement;
  const title = control.value.trim();
  if (!title) return control.focus();
  await saveWebhookPatch(w, { title }, t("Couldn't rename webhook."));
}

async function saveWebhookPatch(w: WebhookView, patch: Record<string, unknown>, failure: string): Promise<void> {
  let notice = "";
  try {
    await api(`/api/webhooks/${encodeURIComponent(w.id)}/update`, { method: "POST", body: JSON.stringify(patch) });
  } catch (e) {
    notice = errMessage(e, failure);
  }
  await refreshWebhooks();
  if (notice) webhooksNotice = notice;
  openWebhook(webhookList.find((x) => x.id === w.id) ?? w);
}

type WebhookEditField = "title" | "action" | "filters";

function plainFilterText(s: string, forbidden: string[]): boolean {
  return s !== "" && s === s.trim() && !s.startsWith("{") && !forbidden.some((c) => s.includes(c));
}

function formatWebhookFilters(filters: WebhookView["filters"]): string {
  return (filters ?? [])
    .map((f) =>
      plainFilterText(f.path, [":", "\n"]) && f.in.every((v) => plainFilterText(v, [",", "\n"]))
        ? `${f.path}: ${f.in.join(", ")}`
        : JSON.stringify({ path: f.path, in: f.in }),
    )
    .join("\n");
}

async function saveWebhookField(event: SubmitEvent, w: WebhookView, field: "action" | "filters"): Promise<void> {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const control = form.elements.namedItem(field) as HTMLTextAreaElement;
  const errSlot = form.querySelector(".form-error");
  if (field === "action") {
    const action = control.value.trim();
    if (!action) return control.focus();
    return saveWebhookPatch(w, { action }, t("Couldn't save the action."));
  }
  let filters: Array<{ path: string; in: string[] }>;
  try {
    filters = parseWebhookFilters(control.value);
  } catch (err) {
    if (errSlot) errSlot.textContent = errMessage(err, t("Invalid filters."));
    return;
  }
  await saveWebhookPatch(w, { filters }, t("Couldn't save the filters."));
}

function webhookEditableField(w: WebhookView, field: "action" | "filters", editing: boolean): TemplateResult {
  const label = field === "action" ? t("Action") : t("Filters");
  const text = field === "action" ? w.action : formatWebhookFilters(w.filters);
  if (editing)
    return html`<div class="field">
      <label
        >${label}${field === "filters" ? html` <span class="hint">(${t("one per line as")} <code>path: value1, value2</code>)</span>` : nothing}</label
      >
      <form
        class="cron-card cron-task-form"
        @submit=${(e: SubmitEvent) => void saveWebhookField(e, w, field)}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === "Escape") openWebhook(w);
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.currentTarget as HTMLFormElement).requestSubmit();
        }}
      >
        <textarea
          name=${field}
          rows=${field === "action" ? 6 : 2}
          aria-label=${label}
          placeholder=${field === "filters" ? "action: opened, reopened" : ""}
          .value=${text}
        ></textarea>
        <div class="form-error"></div>
        <div class="cron-card-actions">
          <button class="btn" type="button" @click=${() => openWebhook(w)}>${t("Cancel")}</button>
          <button class="btn primary" type="submit">${t("Save")}</button>
        </div>
      </form>
    </div>`;
  return html`<div class="field">
    <div class="field-head">
      <label>${label}</label>
      ${
        w.canEdit
          ? html`<button class="link-button" type="button" @click=${() => openWebhook(w, { editing: field })}>
              ${t("Edit")}
            </button>`
          : nothing
      }
    </div>
    <div class="value pre" dir="auto">${text || t("None — every event fires.")}</div>
  </div>`;
}

function openWebhook(w: WebhookView, opts: { push?: boolean; editing?: WebhookEditField } = {}): void {
  if (!appState.mainEl) return;
  const editingTitle = opts.editing === "title";
  syncWebhookUrl(w.id, opts.push);
  const eventsHost = document.createElement("section");
  const notice = webhooksNotice || webhooksNoticeSticky;
  webhooksNotice = "";
  webhooksNoticeSticky = "";
  const host = document.createElement("div");
  host.className = "resource-pane";
  render(
    html`
      <div class="resource-detail">
        ${listBackLink(t("Webhooks"), drawWebhooksPage)}
        <div class="resource-heading">
          ${webhookTitleTpl(w, editingTitle)}
          <button class="btn" @click=${showNewWebhook}>${icon(Plus, 15)}<span>${t("New webhook")}</span></button>
        </div>
        ${notice ? html`<div class="action-notice">${notice}</div>` : nothing}
        <div class="field">
          <label>${t("Context")}</label>
          <div class="value">${scopeChip(w.ownerScopeId)}</div>
        </div>
        ${webhookEditableField(w, "action", opts.editing === "action")}
        <div class="field">
          <label>${t("Verification")}</label>
          <div class="value">${w.verification.scheme}</div>
        </div>
        <div class="field">
          <label>${t("Status")}</label>
          <div class="value">${w.enabled ? t("Enabled") : t("Disabled")}</div>
        </div>
        <div class="field">
          <label>${t("Inbound URL")}</label>
          ${copyRow(w.url)}
          <div class="hint">${t("Configure your sender (GitHub / Stripe / Slack / …) to POST events here.")}</div>
        </div>
        ${webhookEditableField(w, "filters", opts.editing === "filters")}
        ${
          w.destination
            ? html`<div class="field">
                <label>${t("Destination")}</label>
                <div class="value">${w.destination.type} → ${w.destination.target}</div>
              </div>`
            : ""
        }
        <div class="field">
          <label>${t("Last fired")}</label>
          <div class="value">${w.lastFiredAt ? new Date(w.lastFiredAt).toLocaleString(locale()) : t("Never")}</div>
        </div>
        ${
          w.lastDeliveryId
            ? html`<div class="field">
                <label>${t("Last delivery ID")}</label>
                <div class="value mono">${w.lastDeliveryId}</div>
              </div>`
            : nothing
        }
        ${
          w.lastError
            ? html`<div class="field">
                <label>${t("Last error")}</label>
                <div class="value" style="color:var(--destructive,#c00)">${w.lastError}</div>
              </div>`
            : ""
        }
        ${eventsHost}
        <div class="actions">
          ${
            w.enabled
              ? html`<button class="btn danger" @click=${() => void setWebhookEnabled(w.id, false)}>
                  ${t("Disable")}
                </button>`
              : nothing
          }
          ${
            !w.enabled && w.canEdit
              ? html`<button class="btn" @click=${() => void setWebhookEnabled(w.id, true)}>${t("Re-enable")}</button>`
              : nothing
          }
        </div>
      </div>
    `,
    host,
  );
  appState.mainEl.replaceChildren(host);
  if (editingTitle) host.querySelector<HTMLInputElement>('.cron-title-form input[name="title"]')?.focus();
  else if (opts.editing) host.querySelector<HTMLTextAreaElement>(`textarea[name="${opts.editing}"]`)?.focus();
  if (w.canEdit) void loadWebhookEvents(w.id, eventsHost);
}

interface WebhookEventView {
  receivedAt: number;
  payload: string;
  sessionId?: string;
}

async function loadWebhookEvents(id: string, host: HTMLElement): Promise<void> {
  render(
    html`<h3>${t("Message history")}</h3>
      <p class="hint" role="status">${t("Loading messages…")}</p>`,
    host,
  );
  try {
    const { events } = await api<{ events: WebhookEventView[] }>(`/api/webhooks/${encodeURIComponent(id)}/events`);
    if (!host.isConnected) return;
    render(
      html`
        <h3>${t("Message history")}</h3>
        <p class="hint">
          ${t("Latest 50 accepted events. Payloads show what was passed to the agent, capped at 16,000 characters. Earlier events are not backfilled.")}
        </p>
        ${
          events.length
            ? events.map(
                (event) => html`
                  <details class="code-card">
                    <summary class="tool-payload-label">
                      <time datetime=${new Date(event.receivedAt).toISOString()}
                        >${new Date(event.receivedAt).toLocaleString(locale())}</time
                      >
                    </summary>
                    <pre class="tool-payload-body">${event.payload}</pre>
                    <div class="code-card-foot">
                      ${event.sessionId ? html`<a class="btn" href=${deepLinkPath(UI_BASE, "chats", event.sessionId)}>${t("Open session")}</a>` : html`<span class="hint">${t("No session available.")}</span>`}
                    </div>
                  </details>
                `,
              )
            : html`<p class="hint">${t("No messages recorded yet.")}</p>`
        }
      `,
      host,
    );
  } catch (error) {
    if (!host.isConnected) return;
    render(
      html`<h3>${t("Message history")}</h3>
        <p role="alert">${errMessage(error, t("Couldn't load messages."))}</p>
        <button class="btn" @click=${() => void loadWebhookEvents(id, host)}>${t("Retry")}</button>`,
      host,
    );
  }
}

async function setWebhookEnabled(id: string, enabled: boolean): Promise<void> {
  let notice: string;
  try {
    await api(`/api/webhooks/${encodeURIComponent(id)}/${enabled ? "enable" : "disable"}`, { method: "POST" });
    notice = enabled ? t("Webhook re-enabled.") : t("Webhook disabled.");
  } catch (e) {
    notice = errMessage(e, enabled ? t("Couldn't re-enable webhook.") : t("Couldn't disable webhook."));
  }
  await refreshWebhooks();
  webhooksNotice = notice;
  const w = webhookList.find((x) => x.id === id);
  if (w) openWebhook(w);
  else drawWebhooksPage();
}

function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

function webhookForm() {
  return html`
    <form class="resource-form" @submit=${onCreateWebhook}>
      ${listBackLink(t("Webhooks"), drawWebhooksPage)}
      <h2>${t("New webhook")}</h2>
      <label
        >${t("Title")} <span class="hint">${t("(2-5 words naming what it's for)")}</span>
        <input name="title" placeholder=${t("GitHub issue triage")} />
      </label>
      <label
        >${t("Action")} <span class="hint">${t("(what the agent should do for each event)")}</span>
        <textarea
          name="action"
          rows="4"
          placeholder=${t("When a GitHub issue is opened, triage it and post a one-paragraph summary.")}
          required
        ></textarea>
      </label>
      <label>
        ${t("Verification scheme")}
        <div class="menu-control form-menu-control scheme-control">
          <input type="hidden" name="scheme" value="hmac-sha256" />
          <button class="menu-button" type="button" aria-haspopup="menu" aria-expanded="false" @click=${toggleFormMenu}>
            <span class="menu-label">hmac-sha256</span>
            ${icon(ChevronDown, 14)}
          </button>
          <div class="menu-popover" role="menu" hidden>
            <div class="menu-title">${t("Verification")}</div>
            ${webhookSchemes().map(
              (scheme) => html`
                <button
                  class="menu-option ${scheme.value === "hmac-sha256" ? "active" : ""}"
                  type="button"
                  data-value=${scheme.value}
                  role="menuitemradio"
                  aria-checked=${scheme.value === "hmac-sha256" ? "true" : "false"}
                  @click=${(e: Event) => selectWebhookScheme(e, scheme.value)}
                >
                  <span>${scheme.label}</span>
                  ${scheme.value === "hmac-sha256" ? icon(Check, 15) : nothing}
                </button>
              `,
            )}
          </div>
        </div>
        <span class="hint webhook-scheme-guidance">${webhookSchemes()[0]!.guidance}</span>
      </label>
      <label
        >${t("Secret")} <span class="hint">${t("(leave blank to auto-generate)")}</span>
        <div class="copyrow">
          <input type="text" name="secret" placeholder=${t("auto-generated if blank")} />
          <button type="button" class="btn" @click=${fillGeneratedSecret}>${t("Generate")}</button>
        </div>
      </label>
      <label
        >${t("Filters")} <span class="hint">${t("(optional; one per line as")} <code>path: value1, value2</code>)</span>
        <textarea name="filters" rows="2" placeholder="action: opened, reopened"></textarea>
      </label>
      <p class="hint">
        ${t("The event runs in your personal context. After creation, ask the agent to route notable results to a teammate or channel by name.")}
      </p>
      <div class="form-error"></div>
      <div class="actions"><button class="btn primary" type="submit">${t("Create webhook")}</button></div>
    </form>
  `;
}

function showNewWebhook(): void {
  if (!appState.mainEl) return;
  const host = document.createElement("div");
  host.className = "resource-pane";
  render(webhookForm(), host);
  appState.mainEl.replaceChildren(host);
}

function selectWebhookScheme(e: Event, scheme: WebhookScheme): void {
  e.stopPropagation();
  const control = (e.currentTarget as HTMLElement).closest(".scheme-control") as HTMLElement | null;
  const form = control?.closest("form");
  setFormMenuValue(control, scheme, webhookSchemes().find((s) => s.value === scheme)?.label ?? scheme);
  applyWebhookScheme(form, scheme);
  closeFormMenus();
}

function applyWebhookScheme(form: Element | null | undefined, scheme: string): void {
  const guidance = form?.querySelector(".webhook-scheme-guidance");
  if (guidance) guidance.textContent = webhookSchemes().find((candidate) => candidate.value === scheme)?.guidance ?? "";
}

function fillGeneratedSecret(e: Event): void {
  const form = (e.currentTarget as HTMLElement).closest("form");
  const secret = form?.querySelector('input[name="secret"]') as HTMLInputElement | null;
  if (secret && !secret.disabled) secret.value = randomHex(32);
}

function parseWebhookFilters(text: string): Array<{ path: string; in: string[] }> {
  const out: Array<{ path: string; in: string[] }> = [];
  for (const line of text.split("\n")) {
    const idx = line.indexOf(":");
    if (!line.trim()) continue;
    if (line.trim().startsWith("{")) {
      out.push(parseJsonFilter(line));
      continue;
    }
    if (idx < 1) throw new Error(t('Invalid filter: "{line}". Use path: value1, value2.', { line }));
    const path = line.slice(0, idx).trim();
    const values = line
      .slice(idx + 1)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!path || values.length === 0)
      throw new Error(t('Invalid filter: "{line}". Both path and value are required.', { line }));
    out.push({ path, in: values });
  }
  return out;
}

function parseJsonFilter(line: string): { path: string; in: string[] } {
  let f: { path?: unknown; in?: unknown };
  try {
    f = JSON.parse(line) as typeof f;
  } catch (err) {
    throw new Error(t('Invalid filter: "{line}". {reason}', { line, reason: errMessage(err, t("Not valid JSON.")) }), {
      cause: err,
    });
  }
  const values = f.in;
  if (typeof f.path !== "string" || !f.path || !Array.isArray(values) || values.length === 0)
    throw new Error(t('Invalid filter: "{line}". Use {"path": "…", "in": ["…"]}.', { line }));
  if (!values.every((v): v is string => typeof v === "string"))
    throw new Error(t('Invalid filter: "{line}". Values must be strings.', { line }));
  return { path: f.path, in: values };
}

async function onCreateWebhook(e: Event): Promise<void> {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement;
  const errSlot = form.querySelector(".form-error") as HTMLElement | null;
  const field = (n: string) =>
    (form.querySelector(`[name="${n}"]`) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null)?.value ??
    "";
  const action = field("action").trim();
  const scheme = field("scheme") || "hmac-sha256";
  const secret = field("secret").trim();
  let filters: Array<{ path: string; in: string[] }>;
  if (errSlot) errSlot.textContent = "";
  if (!action) {
    if (errSlot) errSlot.textContent = t("An action is required.");
    return;
  }
  try {
    filters = parseWebhookFilters(field("filters"));
  } catch (err) {
    if (errSlot) errSlot.textContent = errMessage(err, t("Invalid filters."));
    return;
  }
  const title = field("title").trim();
  const payload: Record<string, unknown> = {
    ...(title ? { title } : {}),
    action,
    verification: { scheme, ...(secret ? { secret } : {}) },
  };
  if (filters.length) payload.filters = filters;
  try {
    const r = await api<{ webhook: WebhookView; url: string }>("/api/webhooks", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    await refreshWebhooks();
    showWebhookCreated(r.webhook, r.url);
  } catch (err) {
    if (errSlot) errSlot.textContent = errMessage(err, t("create failed"));
  }
}

function showWebhookCreated(w: WebhookView, url: string): void {
  if (!appState.mainEl) return;
  const host = document.createElement("div");
  host.className = "resource-pane";
  const secret = w.verification.secret;
  render(
    html`
      <div class="resource-detail">
        ${listBackLink(t("Webhooks"), drawWebhooksPage)}
        <h2>${t("Webhook created ✓")}</h2>
        <div class="warn">${t("Copy the secret now. It won't be shown again.")}</div>
        <div class="field">
          <label>${t("Inbound URL")}</label>
          ${copyRow(url)}
          <div class="hint">${t("Point your sender at this URL.")}</div>
        </div>
        ${
          secret && secret !== "***"
            ? html`<div class="field">
                <label>${t("Secret")}</label>
                ${copyRow(secret)}
                <div class="hint">${webhookSchemes().find((s) => s.value === w.verification.scheme)?.guidance}</div>
              </div>`
            : html`<div class="field">
                <div class="hint">${t("No signing secret for scheme")} <code>${w.verification.scheme}</code>.</div>
              </div>`
        }
        <div class="actions">
          <button class="btn" @click=${() => openWebhook(webhookList.find((x) => x.id === w.id) ?? w)}>
            ${t("Done")}
          </button>
        </div>
      </div>
    `,
    host,
  );
  appState.mainEl.replaceChildren(host);
}
