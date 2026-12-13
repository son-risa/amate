import { html, nothing, type TemplateResult } from "lit";
import { ArrowUpRight, ChevronRight, Mail } from "lucide";
import type { LedgerItem } from "./inbox";
import { api, ApiError } from "./core-fetch";
import { listBackLink } from "./list-page";
import { initials, relTime } from "./ui";
import { icon } from "./icons";
import { locale, t } from "./i18n.ts";
import { errMessage } from "../../chassis/src/errors";

interface SentThreadMessage {
  from: string;
  to: string;
  cc?: string;
  sentAt: number;
  body: string;
  attachments?: string[];
}

type SentProvider = "gmail" | "outlook";

export interface SentEmail {
  accountType?: "default" | "personal" | "company";
  provider?: SentProvider;
  webLink?: string;
  id: string;
  threadId: string;
  to: string;
  subject: string;
  snippet: string;
  sentAt: number;
}

interface SentMailPage {
  accountType?: SentEmail["accountType"];
  messages: SentEmail[];
  nextPageToken?: string;
  accountEmail: string;
}

interface SentMailView {
  messages: SentEmail[];
  nextPageToken?: string;
  accountEmail: string;
  accountType: SentEmail["accountType"];
  error: string;
}

const PROVIDERS: SentProvider[] = ["gmail", "outlook"];
const views = new Map<SentProvider, SentMailView>();
let provider: SentProvider = "gmail";

function sentPath(source: SentProvider): string {
  return source === "outlook" ? "/api/inbox/outlook/sent" : "/api/inbox/sent";
}
let messages: SentEmail[] = [];
let nextPageToken: string | undefined;
let accountEmail = "";
let accountType: SentEmail["accountType"];
let loading = false;
let loaded = false;
let error = "";
let generation = 0;
let selected: SentEmail | null = null;
type SentDetail = SentEmail & {
  from: string;
  cc: string;
  body: string;
  rfcMessageId?: string;
  html: boolean;
  attachments: string[];
};
let detail: SentDetail | null = null;
let detailError = "";
const chatItems = new Map<string, LedgerItem>();
let chatItemId: string | null = null;
let chatError = "";
let detailGeneration = 0;

export async function openSentEmail(message: SentEmail, draw: () => void): Promise<void> {
  selected = message;
  chatItemId = null;
  chatError = "";
  detail = null;
  detailError = "";
  const current = ++detailGeneration;
  draw();
  try {
    const result = await api<SentDetail>(
      `${sentPath(message.provider ?? provider)}/${encodeURIComponent(message.id)}${
        message.accountType ? `?${new URLSearchParams({ accountType: message.accountType })}` : ""
      }`,
    );
    if (current === detailGeneration) {
      detail = result;
      selected = { ...message, ...result };
      draw();
      await loadSentChat(draw, current);
    }
  } catch (cause) {
    if (current === detailGeneration) detailError = errMessage(cause, t("Couldn't load this email."));
  } finally {
    if (current === detailGeneration) draw();
  }
}

async function loadSentChat(draw: () => void, current = detailGeneration): Promise<void> {
  if (!detail) return;
  chatError = "";
  draw();
  try {
    const text = detail.html ? plainSnippet(detail.body) : detail.body;
    const result = await api<{ item: LedgerItem }>("/api/inbox/sent-chat", {
      method: "POST",
      body: JSON.stringify({
        provider: selected?.provider ?? provider,
        accountType: detail.accountType ?? selected?.accountType ?? "default",
        messageId: detail.id,
        threadId: detail.threadId,
        subject: detail.subject,
        from: detail.from,
        to: detail.to,
        cc: detail.cc,
        rfcMessageId: detail.rfcMessageId,
        text: text.slice(0, 50000),
      }),
    });
    if (current === detailGeneration) {
      chatItemId = result.item.id;
      updateSentChat(result.item);
    }
  } catch (cause) {
    if (current === detailGeneration) chatError = errMessage(cause, t("Couldn't load chat."));
  } finally {
    if (current === detailGeneration) draw();
  }
}

export function sentChatTpl(draw: () => void, renderChat: (item: LedgerItem) => TemplateResult): TemplateResult {
  const item = selectedSentChat();
  if (item) return renderChat(item);
  return html`<div class="inbox-chat">
    <h2 class="inbox-chat-cta">${t("Ask about this email")}</h2>
    ${chatError ? html`<div role="alert">${chatError}<button class="btn" @click=${() => void loadSentChat(draw)}>${t("Try again")}</button></div>` : html`<div role="status">${t("Loading chat…")}</div>`}
  </div>`;
}

export function selectedSentChat(id: string | null = chatItemId): LedgerItem | null {
  return id ? (chatItems.get(id) ?? null) : null;
}

export function updateSentChat(item: LedgerItem): void {
  if (chatItemId === item.id || chatItems.has(item.id)) chatItems.set(item.id, item);
}

export async function openSentEmailById(id: string, draw: () => void): Promise<void> {
  await openSentEmail(
    messages.find((message) => message.id === id) ?? {
      id,
      threadId: "",
      to: "",
      subject: "",
      snippet: "",
      sentAt: 0,
    },
    draw,
  );
}

export function resetSentMail(): void {
  chatItems.clear();
  generation++;
  detailGeneration++;
  selected = null;
  chatItemId = null;
  chatError = "";
  detail = null;
  detailError = "";
  views.clear();
  provider = "gmail";
  messages = [];
  nextPageToken = undefined;
  accountEmail = "";
  accountType = undefined;
  loading = false;
  loaded = false;
  error = "";
}

function showProvider(next: SentProvider): void {
  const view = views.get(next);
  if (!view) return;
  provider = next;
  messages = view.messages;
  nextPageToken = view.nextPageToken;
  accountEmail = view.accountEmail;
  accountType = view.accountType;
  error = view.error;
}

function viewOf(page: SentMailPage, source: SentProvider, before: SentEmail[] = []): SentMailView {
  const type = page.accountType ?? "default";
  return {
    messages: [
      ...new Map(
        [...before, ...page.messages.map((message) => ({ ...message, accountType: type, provider: source }))].map(
          (message) => [message.id, message],
        ),
      ).values(),
    ].sort((a, b) => b.sentAt - a.sentAt),
    ...(page.nextPageToken ? { nextPageToken: page.nextPageToken } : {}),
    accountEmail: page.accountEmail,
    accountType: type,
    error: "",
  };
}

function notConnected(cause: unknown): boolean {
  return (
    cause instanceof ApiError &&
    cause.status === 409 &&
    (cause.body as { error?: unknown } | null)?.error === "not_connected"
  );
}

async function readProvider(source: SentProvider, params: URLSearchParams): Promise<SentMailView | null> {
  try {
    return viewOf(await api<SentMailPage>(`${sentPath(source)}?${params}`), source);
  } catch (cause) {
    if (notConnected(cause)) return null;
    return {
      messages: [],
      accountEmail: "",
      accountType: undefined,
      error: cause instanceof Error ? cause.message : t("Couldn't load sent mail. Try again."),
    };
  }
}

function sentProviders(): SentProvider[] {
  return PROVIDERS.filter((source) => views.has(source));
}

function chooseSentProvider(next: SentProvider, draw: () => void): void {
  if (loading || !views.has(next)) return;
  resetSelectedSentEmail();
  showProvider(next);
  draw();
}

export async function loadSentMail(draw: () => void, more = false): Promise<void> {
  if (loading) return;
  loading = true;
  error = "";
  const current = ++generation;
  draw();
  try {
    if (more) {
      const params = new URLSearchParams();
      if (nextPageToken) params.set("pageToken", nextPageToken);
      if (accountType) params.set("accountType", accountType);
      const page = await api<SentMailPage>(`${sentPath(provider)}?${params}`);
      if (current !== generation) return;
      views.set(provider, viewOf(page, provider, messages));
      showProvider(provider);
    } else {
      const read = await Promise.all(PROVIDERS.map((source) => readProvider(source, new URLSearchParams())));
      if (current !== generation) return;
      views.clear();
      PROVIDERS.forEach((source, index) => {
        const view = read[index];
        if (view) views.set(source, view);
      });
      const connected = sentProviders();
      if (!connected.length) error = t("Connect Gmail or Outlook in Settings to see sent mail.");
      else
        showProvider(
          connected.reduce((best, source) =>
            (views.get(source)!.messages[0]?.sentAt ?? 0) > (views.get(best)!.messages[0]?.sentAt ?? 0) ? source : best,
          ),
        );
    }
    loaded = true;
  } catch (cause) {
    if (current !== generation) return;
    error = errMessage(cause, t("Couldn't load sent mail. Try again."));
    const view = views.get(provider);
    if (view) view.error = error;
  } finally {
    if (current === generation) {
      loading = false;
      draw();
    }
  }
}

export function isSentMailLoading(): boolean {
  return loading;
}

export function ensureSentMail(draw: () => void): void {
  if (!loaded && !loading) void loadSentMail(draw);
}

export function selectedSentEmail(): SentEmail | null {
  return selected;
}

export function resetSelectedSentEmail(): void {
  detailGeneration++;
  selected = null;
  chatItemId = null;
  chatError = "";
  detail = null;
  detailError = "";
}

function closeSentEmail(draw: () => void): void {
  resetSelectedSentEmail();
  ensureSentMail(draw);
  draw();
}

function plainSnippet(value: string): string {
  const doc = new DOMParser().parseFromString(value, "text/html");
  return doc.body.textContent ?? "";
}

export function sentMailTpl(
  draw: () => void,
  open: (message: SentEmail) => void = (message) => void openSentEmail(message, draw),
): TemplateResult {
  const connected = sentProviders();
  return html`
    ${
      connected.length > 1
        ? html`<div class="inbox-chips" role="tablist" aria-label=${t("Sent mail account")}>
            ${connected.map(
              (source) =>
                html`<button
                  class="inbox-chip ${source === provider ? "active" : ""}"
                  type="button"
                  role="tab"
                  aria-selected=${source === provider ? "true" : "false"}
                  ?disabled=${loading}
                  @click=${() => chooseSentProvider(source, draw)}
                >
                  ${source === "gmail" ? "Gmail" : "Outlook"}
                </button>`,
            )}
          </div>`
        : nothing
    }
    ${error ? html`<div class="inbox-notice" role="alert">${error} <button class="btn" ?disabled=${loading} @click=${() => void loadSentMail(draw, Boolean(nextPageToken))}>${t("Try again")}</button></div>` : nothing}
    ${!messages.length && !error ? html`<div class="empty compact">${loading ? t("Loading sent mail…") : t("No sent emails in this account.")}</div>` : nothing}
    <div class="inbox-list">
      ${messages.map(
        (message) =>
          html`<div class="inbox-item src-${message.provider ?? "gmail"}">
            <div class="inbox-item-summary">
              <button
                class="inbox-item-row inbox-sent-row"
                type="button"
                @click=${() => open(message)}
                aria-label=${t("Open sent email: {subject}", { subject: message.subject || t("No subject") })}
              >
                <span class="inbox-item-glyph">${icon(Mail, 14)}</span>
                <span class="inbox-item-main">
                  <span class="inbox-item-top"
                    ><span class="inbox-item-heading">To: ${message.to || t("Undisclosed recipients")}</span
                    ><span class="inbox-item-sub">${message.subject || t("(No subject)")}</span></span
                  >
                  <span class="inbox-item-snippet">${plainSnippet(message.snippet)}</span>
                </span>
                <span class="inbox-item-side"
                  ><span class="inbox-item-time" title=${new Date(message.sentAt).toLocaleString(locale())}
                    >${relTime(message.sentAt)}</span
                  >${icon(ChevronRight, 13)}</span
                >
              </button>
            </div>
          </div>`,
      )}
    </div>
    ${nextPageToken ? html`<button class="btn inbox-sent-more" ?disabled=${loading} @click=${() => void loadSentMail(draw, true)}>${loading ? t("Loading…") : t("Load more")}</button>` : nothing}
  `;
}

function sentMessageTpl(entry: SentThreadMessage): TemplateResult {
  return html`<div class="inbox-context-msg inbox-sent-message">
    <span class="inbox-avatar" aria-hidden="true">${initials(entry.from)}</span>
    <div class="inbox-context-body">
      <div class="inbox-context-head">
        <span class="inbox-context-author">${entry.from}</span>
        <span class="inbox-context-at" title=${new Date(entry.sentAt).toLocaleString(locale())}
          >${relTime(entry.sentAt)}</span
        >
      </div>
      <div class="inbox-sent-recipients">
        To: ${entry.to}${entry.cc ? html`<span> · Cc: ${entry.cc}</span>` : nothing}
      </div>
      <div class="inbox-context-text">${entry.body || t("This email has no text body.")}</div>
      ${
        entry.attachments?.length
          ? html`<div class="inbox-sent-attachments">Attachments: ${entry.attachments.join(", ")}</div>`
          : nothing
      }
    </div>
  </div>`;
}

function externalLink(message: SentEmail): { href: string; label: string } | null {
  if (message.provider !== "outlook")
    return {
      href: `https://mail.google.com/mail/?authuser=${encodeURIComponent(accountEmail)}#sent/${encodeURIComponent(message.threadId)}`,
      label: t("Open in Gmail"),
    };
  return message.webLink ? { href: message.webLink, label: t("Open in Outlook") } : null;
}

export function sentEmailPageTpl(
  draw: () => void,
  aside?: TemplateResult,
  draft?: TemplateResult,
  close: () => void = () => closeSentEmail(draw),
): TemplateResult | typeof nothing {
  if (!selected) return nothing;
  const message = selected;
  const link = externalLink(message);
  const body = detail?.html
    ? plainSnippet(detail.body.replace(/<br\s*\/?>(|\s)|<\/(p|div|tr|li|h[1-6])>/gi, "\n"))
    : detail?.body;
  const entries: SentThreadMessage[] = detail
    ? [
        {
          from: detail.from,
          to: message.to,
          cc: detail.cc,
          sentAt: message.sentAt,
          body: body || "This email has no text body.",
          attachments: detail.attachments,
        },
      ]
    : [];
  return html`
    <div class="pane-head inbox-item-head src-${message.provider ?? "gmail"}">
      <div class="inbox-item-head-copy">
        ${listBackLink(t("Sent"), close)}
        <h1 class="pane-title">
          <span class="inbox-item-glyph">${icon(Mail, 18)}</span>
          <span>To: ${message.to || t("Undisclosed recipients")}</span>
          <span class="inbox-item-head-meta">
            <span class="inbox-item-state">${t("Sent")}</span>
            <span class="inbox-item-time" title=${new Date(message.sentAt).toLocaleString(locale())}
              >${relTime(message.sentAt)}</span
            >
          </span>
        </h1>
        <div class="pane-subtitle">${message.subject || t("(No subject)")}</div>
      </div>
    </div>
    <div class="inbox-surface inbox-item-surface">
      <div class="inbox-scroll inbox-item-thread">
        ${
          detailError
            ? html`<div class="inbox-notice" role="alert">
                ${detailError}
                <button class="btn" @click=${() => void openSentEmail(message, draw)}>${t("Try again")}</button>
              </div>`
            : nothing
        }
        ${!detail && !detailError ? html`<div role="status" class="empty compact">${t("Loading email…")}</div>` : nothing}
        ${entries.length ? html`<div class="inbox-context">${entries.map(sentMessageTpl)}</div>` : nothing}
        ${draft ?? nothing}
        <div class="inbox-draft-head inbox-sent-actions">
          ${
            link
              ? html`<a class="inbox-external-link" href=${link.href} target="_blank" rel="noopener noreferrer">
                  ${icon(ArrowUpRight, 12)}<span>${link.label}</span>
                </a>`
              : nothing
          }
        </div>
        ${aside ?? nothing}
      </div>
    </div>
  `;
}
