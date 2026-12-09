import type {
  Conversation,
  Message,
  MessageAttachment,
  MessageQuote,
  MessageReference,
  ReceiptMarker,
} from './types';
import { t, type ResolvedLocale } from './i18n';

export function browserLocator(message: Message): string {
  return message.browserID ?? message.id;
}

export function urlPath(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).pathname;
  } catch {
    return null;
  }
}

export function createMessageReference(
  message: Message,
  previous: Message | null,
  next: Message | null,
): MessageReference {
  return {
    id: browserLocator(message),
    itemID: message.itemID,
    body: message.body,
    outgoing: message.outgoing,
    assets: message.attachments.map((att) => urlPath(att.thumbnailURL ?? att.sourceURL)),
    previous: previous ? browserLocator(previous) : null,
    next: next ? browserLocator(next) : null,
  };
}

export function createPendingMessage(
  id: string,
  body: string,
  attachments: MessageAttachment[],
  quote: MessageQuote | null,
): Message {
  return {
    id,
    browserID: null,
    itemID: null,
    body,
    attachments,
    readers: [],
    seen: false,
    author: null,
    senderKey: null,
    avatarURL: null,
    outgoing: true,
    historyOffset: 0,
    reactions: [],
    delivery: 'sending',
    quote,
  };
}

export function keepIdentity(message: Message, pending: Message): Message {
  return {
    ...message,
    browserID: browserLocator(message),
    id: pending.id,
    quote: message.quote ?? pending.quote ?? null,
  };
}

export function continuesSender(message: Message, previous: Message): boolean {
  if (message.outgoing !== previous.outgoing) return false;
  if (message.outgoing) return true;
  if (message.senderKey && previous.senderKey) {
    return message.senderKey === previous.senderKey;
  }
  if (
    !message.author ||
    !previous.author ||
    message.author.toLowerCase() !== previous.author.toLowerCase()
  ) {
    return false;
  }
  const curAvatar = urlPath(message.avatarURL);
  const prevAvatar = urlPath(previous.avatarURL);
  if (curAvatar && prevAvatar) {
    return curAvatar === prevAvatar;
  }
  return true;
}

export function receiptMarker(
  messages: Message[],
  networkReaders: Record<string, string[]>,
): ReceiptMarker | null {
  let latestSent: Message | null = null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (!message.outgoing || message.delivery != null) continue;
    if (!latestSent) latestSent = message;
    const mergedReaders = new Set<string>(message.readers ?? []);
    if (message.itemID && networkReaders[message.itemID]) {
      for (const name of networkReaders[message.itemID]) {
        mergedReaders.add(name);
      }
    }
    if (message.seen || mergedReaders.size > 0) {
      return {
        messageID: message.id,
        read: true,
        readers: Array.from(mergedReaders).sort(),
      };
    }
  }
  if (!latestSent) return null;
  return {
    messageID: latestSent.id,
    read: false,
    readers: [],
  };
}

function contentSignature(message: Message): string | null {
  const assets: string[] = [];
  for (const attachment of message.attachments) {
    const p = urlPath(attachment.thumbnailURL ?? attachment.sourceURL);
    if (!p || p.length <= 1) return null;
    assets.push(`${attachment.kind}:${p}`);
  }
  if (!message.body && assets.length === 0) return null;
  return JSON.stringify([message.body, message.outgoing, message.author ?? null, assets]);
}

function joinMessages(
  windowMsgs: Message[],
  cached: Message[],
  refreshMatched: boolean,
): Message[] | null {
  if (windowMsgs.length === 0 || cached.length === 0) return null;

  const cachedLocators = new Map<string, number>();
  const cachedItems = new Map<string, number>();
  for (let i = 0; i < cached.length; i += 1) {
    const loc = browserLocator(cached[i]);
    if (!cachedLocators.has(loc)) cachedLocators.set(loc, i);
    const item = cached[i].itemID;
    if (item && !cachedItems.has(item)) cachedItems.set(item, i);
  }

  const positionOf = (msg: Message): number | undefined => {
    if (msg.itemID && cachedItems.has(msg.itemID)) return cachedItems.get(msg.itemID);
    return cachedLocators.get(browserLocator(msg));
  };

  // An ordered overlap must include the edge being extended.
  const knownPositions: number[] = [];
  for (const msg of windowMsgs) {
    const pos = positionOf(msg);
    if (pos !== undefined) knownPositions.push(pos);
  }
  for (let i = 1; i < knownPositions.length; i += 1) {
    if (!(knownPositions[i - 1] < knownPositions[i])) return null;
  }

  let firstKnown = windowMsgs.findIndex((m) => positionOf(m) !== undefined);
  if (firstKnown === -1) firstKnown = windowMsgs.length;

  const windowContent = windowMsgs.map(contentSignature);
  const edgeContent = cached.slice(0, windowMsgs.length).map(contentSignature);

  let best: { start: number; length: number; exact: number } | null = null;
  let ambiguous = false;

  for (let start = 0; start < windowMsgs.length && start <= firstKnown; start += 1) {
    let length = 0;
    let exact = 0;
    const matchingContent = new Set<string>();
    const maxLen = Math.min(cached.length, windowMsgs.length - start);

    for (let index = 0; index < maxLen; index += 1) {
      const incoming = windowMsgs[start + index];
      const previous = cached[index];
      const known = positionOf(incoming);
      if (known !== undefined) {
        if (known !== index) break;
        exact += 1;
      } else {
        const candidate = windowContent[start + index];
        if (
          candidate !== null &&
          candidate === edgeContent[index] &&
          (incoming.itemID == null || previous.itemID == null)
        ) {
          matchingContent.add(candidate);
        } else {
          break;
        }
      }
      length += 1;
    }

    if (length !== maxLen || !(exact > 0 || (length >= 3 && matchingContent.size >= 2))) {
      continue;
    }

    if (best) {
      if (exact < best.exact || (exact === best.exact && length < best.length)) {
        continue;
      }
      if (exact === best.exact && length === best.length) {
        ambiguous = true;
        continue;
      }
    }
    best = { start, length, exact };
    ambiguous = false;
  }

  if (!best || ambiguous) return null;

  const joined = [...windowMsgs.slice(0, best.start), ...cached];
  for (let index = 0; index < best.length; index += 1) {
    const old = cached[index];
    const incoming = windowMsgs[best.start + index];
    const incLoc = browserLocator(incoming);
    const oldLoc = browserLocator(old);
    const exactMatch =
      incLoc === oldLoc || (incoming.itemID != null && incoming.itemID === old.itemID);
    const base = refreshMatched ? incoming : old;

    const mergedReaders = new Set<string>(incoming.readers ?? []);
    if (exactMatch) {
      for (const r of old.readers ?? []) mergedReaders.add(r);
    }

    joined[best.start + index] = {
      ...base,
      browserID: incLoc === old.id ? null : incLoc,
      id: old.id,
      itemID: incoming.itemID ?? (exactMatch ? old.itemID : null),
      historyOffset: incoming.historyOffset,
      quote: incoming.quote ?? old.quote ?? null,
      senderKey: incoming.senderKey ?? old.senderKey ?? null,
      seen: incoming.seen || (exactMatch && old.seen),
      readers: Array.from(mergedReaders).sort(),
    };
  }
  return joined;
}

export function prependHistory(windowMsgs: Message[], cached: Message[]): Message[] | null {
  return joinMessages(windowMsgs, cached, false);
}

export function overlapsHistory(windowMsgs: Message[], cached: Message[]): boolean {
  const locators = new Set(cached.map(browserLocator));
  const items = new Set(cached.map((m) => m.itemID).filter((x): x is string => x != null));
  if (
    windowMsgs.some(
      (m) => locators.has(browserLocator(m)) || (m.itemID != null && items.has(m.itemID)),
    )
  ) {
    return true;
  }
  const counts = new Map<string, number>();
  for (const m of cached) {
    const sig = contentSignature(m);
    if (sig !== null) counts.set(sig, (counts.get(sig) ?? 0) + 1);
  }
  const matches = new Set<string>();
  for (const m of windowMsgs) {
    const sig = contentSignature(m);
    if (sig !== null && counts.get(sig) === 1) {
      matches.add(sig);
    }
  }
  return matches.size >= 2;
}

export function appendLatest(windowMsgs: Message[], cached: Message[]): Message[] | null {
  const seen = new Set<string>();
  const incoming: Message[] = [];
  for (const m of windowMsgs) {
    if (!seen.has(m.id)) {
      seen.add(m.id);
      incoming.push(m);
    }
  }
  if (cached.length === 0) return incoming;
  const joined = joinMessages([...incoming].reverse(), [...cached].reverse(), true);
  if (!joined) return null;
  return joined.reverse();
}

export class InboxNotificationDetector {
  private previous = new Map<string, Conversation>();
  private initialized = false;
  private emptySamples = 0;

  notificationBody(row: Conversation, locale: ResolvedLocale): string {
    const preview = InboxNotificationDetector.cleanedPreview(row.preview);
    if (!preview || InboxNotificationDetector.isTransient(preview)) {
      return t(locale, 'You received a new message.');
    }
    return preview.length > 180 ? `${preview.slice(0, 180)}…` : preview;
  }

  update(rows: Conversation[], openConversation: string | null): Conversation[] {
    if (rows.length === 0) {
      if (!this.initialized) {
        this.emptySamples += 1;
        this.initialized = this.emptySamples >= 2;
      }
      return [];
    }

    const wasInitialized = this.initialized;
    const updates: Conversation[] = [];

    if (wasInitialized) {
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        const preview = InboxNotificationDetector.cleanedPreview(row.preview);
        if (
          row.id === openConversation ||
          !row.unread ||
          !preview ||
          InboxNotificationDetector.isTransient(preview) ||
          /^(?:You|회원님|나)\s*:/i.test(preview)
        ) {
          continue;
        }
        const old = this.previous.get(row.id);
        if (old) {
          if (!old.unread || InboxNotificationDetector.cleanedPreview(old.preview) !== preview) {
            updates.push(row);
          }
        } else if (index < 2) {
          updates.push(row);
        }
      }
    }

    for (const row of rows) {
      if (!InboxNotificationDetector.isTransient(row.preview)) {
        this.previous.set(row.id, row);
      }
    }
    this.initialized = true;

    return updates;
  }

  private static cleanedPreview(preview: string): string {
    return preview
      .replace(/\s+·\s+(?:\d+\s*(?:[smhdw]|초|분|시간|일|주)(?:\s+전)?|now|방금)\s*$/i, '')
      .trim();
  }

  private static isTransient(preview: string): boolean {
    return /^\s*(?:typing[.…\s]*|active now|(?:메시지를\s+)?(?:입력|작성)\s*중[.…\s]*|현재 활동 중|.+? 전에 활동)\s*$/i.test(
      preview,
    );
  }
}
