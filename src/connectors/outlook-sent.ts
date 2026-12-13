import { outlookWebLink } from "../loops/sources/outlook.ts";
import type { SentEmail } from "./gmail-sent.ts";
import { isDotSegment } from "../util/paths.ts";
import { GraphApiError, graphOwnAddresses, graphRead } from "./graph-api.ts";

const PAGE_SIZE = 25;

interface GraphRecipient {
  emailAddress?: { name?: string; address?: string };
}

interface GraphMessage {
  id: string;
  conversationId?: string;
  subject?: string;
  bodyPreview?: string;
  sentDateTime?: string;
  webLink?: string;
  parentFolderId?: string;
  internetMessageId?: string;
  hasAttachments?: boolean;
  from?: GraphRecipient;
  toRecipients?: GraphRecipient[];
  ccRecipients?: GraphRecipient[];
  body?: { contentType?: string; content?: string };
}

export type OutlookSentEmail = SentEmail & { webLink?: string };

export class OutlookReadError extends Error {
  readonly status: number;
  readonly upstreamCode: string | undefined;

  constructor(status: number, upstreamCode?: string) {
    super(
      status === 401 || status === 403
        ? "Reconnect Microsoft to read sent mail."
        : "Couldn't load sent mail from Outlook. Try again.",
    );
    this.status = status;
    this.upstreamCode = upstreamCode;
  }
}

function graphGet(token: string, fetchImpl: typeof fetch) {
  return async <T>(path: string): Promise<T> => {
    try {
      return await graphRead<T>(fetchImpl, token, path, {
        prefer: 'outlook.body-content-type="text"',
        timeoutMs: 15000,
      });
    } catch (error) {
      if (error instanceof GraphApiError && error.status >= 400) throw new OutlookReadError(error.status, error.code);
      throw error;
    }
  };
}

function addresses(list: GraphRecipient[] | undefined): string {
  return (list ?? []).flatMap(({ emailAddress }) => (emailAddress?.address ? [emailAddress.address] : [])).join(", ");
}

function sender(recipient: GraphRecipient | undefined): string {
  const address = recipient?.emailAddress?.address ?? "";
  const name = recipient?.emailAddress?.name ?? "";
  return name && address && name !== address ? `${name} <${address}>` : address || name;
}

function summaryOf(message: GraphMessage): OutlookSentEmail {
  const webLink = outlookWebLink(message.webLink);
  return {
    id: message.id,
    threadId: message.conversationId ?? "",
    to: addresses(message.toRecipients),
    subject: message.subject ?? "",
    snippet: message.bodyPreview ?? "",
    sentAt: Date.parse(message.sentDateTime ?? "") || 0,
    ...(webLink ? { webLink } : {}),
  };
}

export async function listOutlookSentEmails(
  token: string,
  pageToken?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ messages: OutlookSentEmail[]; nextPageToken?: string; accountEmail: string }> {
  const skip = pageToken === undefined ? 0 : Number(pageToken);
  if (!Number.isSafeInteger(skip) || skip < 0) throw new OutlookReadError(400);
  const get = graphGet(token, fetchImpl);
  const params = new URLSearchParams({
    $top: String(PAGE_SIZE),
    $skip: String(skip),
    $orderby: "sentDateTime desc",
    $select: "id,conversationId,subject,bodyPreview,toRecipients,sentDateTime,webLink",
  });
  const [page, me] = await Promise.all([
    get<{ value?: GraphMessage[]; "@odata.nextLink"?: string }>(`mailFolders/sentitems/messages?${params}`),
    graphOwnAddresses(get),
  ]);
  const messages = (page.value ?? []).map(summaryOf).sort((a, b) => b.sentAt - a.sentAt);
  return {
    messages,
    accountEmail: me[0] ?? "",
    ...(page["@odata.nextLink"] && messages.length ? { nextPageToken: String(skip + messages.length) } : {}),
  };
}

export async function getOutlookSentEmail(
  token: string,
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<
  OutlookSentEmail & {
    from: string;
    cc: string;
    body: string;
    rfcMessageId: string;
    html: boolean;
    attachments: string[];
  }
> {
  if (isDotSegment(id)) throw new OutlookReadError(404);
  const get = graphGet(token, fetchImpl);
  const [message, sentItems] = await Promise.all([
    get<GraphMessage>(
      `messages/${encodeURIComponent(id)}?$select=id,conversationId,subject,bodyPreview,from,toRecipients,ccRecipients,sentDateTime,webLink,parentFolderId,internetMessageId,hasAttachments,body`,
    ),
    get<{ id?: string }>("mailFolders/sentitems?$select=id"),
  ]);
  if (!sentItems.id || message.parentFolderId !== sentItems.id) throw new OutlookReadError(404);
  const attachments = message.hasAttachments
    ? (
        (await get<{ value?: { name?: string }[] }>(`messages/${encodeURIComponent(id)}/attachments?$select=name`))
          .value ?? []
      ).flatMap((attachment) => (attachment.name ? [attachment.name] : []))
    : [];
  return {
    ...summaryOf(message),
    from: sender(message.from),
    cc: addresses(message.ccRecipients),
    rfcMessageId: message.internetMessageId ?? "",
    body: message.body?.content ?? "",
    html: message.body?.contentType?.toLowerCase() === "html",
    attachments,
  };
}
