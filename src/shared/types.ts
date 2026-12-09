export type AppLanguage = 'system' | 'en' | 'ko';

export type AttachmentKind =
  | 'image'
  | 'sticker'
  | 'story'
  | 'video'
  | 'audio'
  | 'reel'
  | 'share'
  | 'file';

export interface Conversation {
  id: string;
  threadID: string | null;
  name: string;
  preview: string;
  unread: boolean;
  scrollPosition: number | null;
  avatarURL: string | null;
}

export interface MessageAttachment {
  id: string;
  kind: AttachmentKind;
  thumbnailURL: string | null;
  sourceURL: string | null;
  title: string | null;
  requiresResolution: boolean;
}

export interface MessageReaction {
  emoji: string;
  count: number | null;
  own: boolean;
}

export const DEFAULT_REACTION_CHOICES = ['❤️', '😂', '😮', '😢', '😡', '👍'] as const;

export interface StickerOption {
  id: string;
  title: string | null;
  thumbnailURL: string;
}

export interface MessageOption {
  id: string;
  label: string;
  destructive: boolean;
  savesEdit: boolean | null;
}

export interface MessageOptionField {
  id: string;
  label: string | null;
  value: string;
  multiline: boolean;
  isSearch: boolean | null;
}

export interface MessageOptions {
  title: string | null;
  options: MessageOption[];
  fields: MessageOptionField[];
  editingMessage: boolean | null;
}

export interface MessageReference {
  id: string;
  itemID: string | null;
  body: string;
  outgoing: boolean;
  assets: (string | null)[];
  previous: string | null;
  next: string | null;
}

export type MessageDelivery = 'sending' | 'unconfirmed';

export interface MessageQuote {
  author: string | null;
  excerpt: string | null;
}

export interface ReceiptMarker {
  messageID: string;
  read: boolean;
  readers: string[];
}

export interface Message {
  id: string;
  browserID?: string | null;
  itemID: string | null;
  body: string;
  attachments: MessageAttachment[];
  readers: string[];
  seen: boolean;
  author: string | null;
  senderKey?: string | null;
  avatarURL: string | null;
  outgoing: boolean;
  historyOffset: number;
  reactions?: MessageReaction[];
  delivery?: MessageDelivery | null;
  quote?: MessageQuote | null;
}

export interface Snapshot {
  loginRequired: boolean;
  isDirect: boolean;
  inboxReady: boolean;
  threadReady: boolean;
  remoteTyping: boolean;
  thread: string | null;
  title: string;
  threadAvatarURL: string | null;
  canSend: boolean;
  conversations: Conversation[];
  inboxScrollTop: number;
  inboxCanAdvance: boolean;
  messages: Message[];
  historyOffset: number;
  historyExtent: number;
}

export interface NetworkStatus {
  responses: number;
  incomingFrames: number;
  readersByThread: Record<string, Record<string, string[]>>;
}

export type InboxConnectionState =
  | { kind: 'needsBrowser' }
  | { kind: 'connecting' }
  | { kind: 'loginRequired' }
  | { kind: 'authenticating' }
  | { kind: 'paused' }
  | { kind: 'ready' }
  | { kind: 'failed'; message: string };

export interface LoginViewStatus {
  website: string;
  pageError: string | null;
}

export interface InboxUIState {
  language: AppLanguage | null;
  resolvedLocale: 'en' | 'ko';
  state: InboxConnectionState;
  openingInbox: boolean;
  conversations: Conversation[];
  canLoadMore: boolean;
  loadingMore: boolean;
  snapshot: Snapshot | null;
  messages: Message[];
  canLoadOlder: boolean;
  loadingOlder: boolean;
  remoteTyping: boolean;
  historyAnchor: string | null;
  selected: string | null;
  selectedThread: string | null;
  title: string;
  network: NetworkStatus;
  sending: boolean;
  importingSession: boolean;
  showingChromiumLogin: boolean;
  resolvingAttachmentID: string | null;
  reactingMessageID: string | null;
  recoveringLatest: boolean;
  inspectingMessageOptions: boolean;
  actionError: string | null;
  notificationsAllowed: boolean | null;
  isFocused: boolean;
  canSend: boolean;
  hasCurrentTranscript: boolean;
  canUseBundledChromium: boolean;
  loginView: LoginViewStatus;
}

export interface BoundsRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PickedMediaFile {
  path: string;
  name: string;
  kind: 'image' | 'video';
}

export interface InstagramDMAPI {
  getState(): Promise<InboxUIState>;
  onStateChange(listener: (state: InboxUIState) => void): () => void;
  setLanguage(choice: AppLanguage): Promise<void>;
  chooseBrowser(): Promise<void>;
  useBundledChromium(): Promise<void>;
  reload(): Promise<void>;
  selectConversation(id: string | null): Promise<void>;
  loadMore(): Promise<void>;
  loadOlderMessages(): Promise<void>;
  send(text: string, thread: string, replyingTo: string | null, quote: MessageQuote | null): Promise<boolean>;
  sendMedia(filePath: string, kind: AttachmentKind, thread: string): Promise<boolean>;
  pickMediaFile(): Promise<PickedMediaFile | null>;
  react(emoji: string, messageId: string): Promise<void>;
  resolveAttachment(attachment: MessageAttachment, messageId: string): Promise<MessageAttachment | null>;
  openExternal(url: string): Promise<void>;
  copyText(text: string): Promise<void>;
  stickers(query: string, thread: string): Promise<StickerOption[]>;
  closeStickers(thread: string): Promise<void>;
  sendSticker(option: StickerOption, thread: string): Promise<boolean>;
  openMessageOptions(messageId: string, thread: string): Promise<MessageOptions>;
  chooseMessageOption(id: string, thread: string): Promise<MessageOptions | null>;
  updateMessageOptionField(id: string, value: string, thread: string): Promise<MessageOptions | null>;
  closeMessageOptions(thread: string): Promise<void>;
  login(): Promise<void>;
  cancelLogin(): Promise<void>;
  beginChromiumLogin(): Promise<void>;
  reloadLoginPage(): Promise<void>;
  setLoginViewBounds(bounds: BoundsRect | null): Promise<void>;
  clearActionError(): Promise<void>;
  quit(): Promise<void>;
}
