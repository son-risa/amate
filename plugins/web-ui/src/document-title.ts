import type { View } from "./shell-state";
import { brandName, t } from "./i18n.ts";

interface TitledSession {
  id: string;
  threadRef: string;
}

interface ActiveConversation {
  openingKey: string | null;
  sessionId: string | null;
  threadRef: string | null;
}

export const PRODUCT_TITLE = "QM · Web";

const VIEW_TITLES: Record<View, () => string> = {
  chats: () => t("Chats"),
  inbox: () => t("Inbox"),
  calendar: () => t("Calendar"),
  app: () => t("App"),
  contexts: () => t("Contexts"),
  crons: () => t("Crons"),
  loops: () => t("Loops"),
  webhooks: () => t("Webhooks"),
  files: () => t("Files"),
  keychain: () => t("Keychain"),
  apps: () => t("Apps"),
  memory: () => t("Memory"),
  skills: () => t("Skills"),
  personas: () => t("Bots"),
  meetings: () => t("Meetings"),
  settings: () => t("Settings"),
};

export function documentTitle(view?: View, conversationTitle?: string | null, conversationOpen = false): string {
  const title =
    view === "chats" && conversationOpen ? conversationTitle?.trim() || t("New chat") : view && VIEW_TITLES[view]?.();
  const product = PRODUCT_TITLE.replace("QM", brandName());
  return title ? `${title} · ${product}` : product;
}

export function updateDocumentTitle(view?: View, conversationTitle?: string | null, conversationOpen = false): void {
  document.title = documentTitle(view, conversationTitle, conversationOpen);
}

export function activeSessionForDocumentTitle<T extends TitledSession>(
  sessions: T[],
  active: ActiveConversation,
): T | undefined {
  if (active.openingKey) return sessions.find((session) => session.id === active.openingKey);
  return sessions.find(
    (session) => session.id === active.sessionId || (!active.sessionId && session.threadRef === active.threadRef),
  );
}
