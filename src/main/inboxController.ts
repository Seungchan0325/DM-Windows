import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { app, BrowserWindow, dialog, Notification, type Cookie } from 'electron';
import type {
  AppLanguage,
  AttachmentKind,
  BoundsRect,
  Conversation,
  InboxConnectionState,
  InboxUIState,
  LoginViewStatus,
  Message,
  MessageAttachment,
  MessageOptions,
  MessageQuote,
  MessageReference,
  NetworkStatus,
  Snapshot,
  StickerOption,
} from '../shared/types';
import { resolveLocale, t, type ResolvedLocale } from '../shared/i18n';
import {
  appendLatest,
  createMessageReference,
  createPendingMessage,
  InboxNotificationDetector,
  keepIdentity,
  overlapsHistory,
  prependHistory,
} from '../shared/messages';
import {
  getBundledChromiumPath,
  getResourcesRoot,
  resolveInitialBrowserExecutable,
} from './browserFinder';
import { ChromiumLogin } from './chromiumLogin';
import {
  formatError,
  isAbortError,
  SessionError,
  sleep,
  type Fields,
} from './devTools';
import { INSTAGRAM_ORIGIN, InstagramBrowser } from './instagramBrowser';
import { LoginViewManager } from './loginWindow';
import { settings } from './settings';

interface PendingSend {
  message: Message;
  baseline: Message[];
  deadline: number | null;
}

function pendingMatches(pending: PendingSend, incoming: Message): boolean {
  if (!incoming.outgoing) return false;
  const attachment = pending.message.attachments[0];
  if (attachment) {
    return incoming.attachments.some((displayed) => {
      if (displayed.kind === attachment.kind) return true;
      if (attachment.kind !== 'sticker' || displayed.kind !== 'image') return false;
      const expected = urlPathname(attachment.thumbnailURL);
      if (!expected) return false;
      return (
        urlPathname(displayed.thumbnailURL) === expected ||
        urlPathname(displayed.sourceURL) === expected
      );
    });
  }
  if (incoming.attachments.length > 0) return false;
  const a = incoming.body.trim().split(/\s+/).filter(Boolean);
  const b = pending.message.body.trim().split(/\s+/).filter(Boolean);
  return a.length === b.length && a.every((word, idx) => word === b[idx]);
}

function urlPathname(raw: string | null): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).pathname;
  } catch {
    return null;
  }
}

function isTypingPreview(preview: string | undefined): boolean {
  if (!preview) return false;
  return /^(?:typing|(?:메시지를\s+)?(?:입력|작성)\s*중)[.…\s]*$/i.test(preview);
}

const EMPTY_NETWORK: NetworkStatus = {
  responses: 0,
  incomingFrames: 0,
  readersByThread: {},
};

export class InboxController {
  private language: AppLanguage | null;
  private state: InboxConnectionState = { kind: 'needsBrowser' };
  private openingInbox = false;
  private conversations: Conversation[] = [];
  private canLoadMore = false;
  private loadingMore = false;
  private snapshot: Snapshot | null = null;
  private messages: Message[] = [];
  private canLoadOlder = false;
  private loadingOlder = false;
  private remoteTyping = false;
  private historyAnchor: string | null = null;
  private selected: string | null = null;
  private selectedThread: string | null = null;
  private network: NetworkStatus = EMPTY_NETWORK;
  private sending = false;
  private importingSession = false;
  private showingChromiumLogin = false;
  private resolvingAttachmentID: string | null = null;
  private reactingMessageID: string | null = null;
  private recoveringLatest = false;
  private inspectingMessageOptions = false;
  private actionError: string | null = null;
  private notificationsAllowed: boolean | null = null;
  private isFocused = false;
  private loginViewStatus: LoginViewStatus = {
    website: 'www.instagram.com',
    pageError: null,
  };

  private confirmedMessages: Message[] = [];
  private pendingSends = new Map<string, PendingSend[]>();
  private executable: string | null = null;
  private readonly bundledChromium: string | null;
  private browser: InstagramBrowser | null = null;

  private workAbort: AbortController | null = null;
  private watchDelayAbort: AbortController | null = null;
  private receiptProbe: { thread: string; until: number } | null = null;
  private paginationAbort: AbortController | null = null;
  private historyPaginationAbort: AbortController | null = null;
  private historyCursor = 0;
  private historyExhausted = false;
  private messageThread: string | null = null;
  private tabSwitchAbort: AbortController | null = null;
  private notificationPollingAbort: AbortController | null = null;
  private chromiumLoginAbort: AbortController | null = null;
  private chromiumLoginPromise: Promise<void> | null = null;
  private farthestInboxPosition = 0;

  private mainWindow: BrowserWindow | null = null;
  private readonly loginView: LoginViewManager;
  private readonly onBroadcast: (state: InboxUIState) => void;

  constructor(argv: string[], onBroadcast: (state: InboxUIState) => void) {
    this.onBroadcast = onBroadcast;
    this.language = settings.getLanguage();
    this.bundledChromium = getBundledChromiumPath();
    this.executable = resolveInitialBrowserExecutable(argv);
    if (this.executable) {
      this.state = { kind: 'paused' };
    }
    this.notificationsAllowed = Notification.isSupported();

    this.loginView = new LoginViewManager({
      getLocale: () => this.resolvedLocale,
      onSession: (cookies) => this.importSession(cookies),
      onFailure: (message) => {
        this.loginViewStatus = { ...this.loginViewStatus, pageError: message };
        this.emit();
      },
      onHost: (host) => {
        if (this.loginViewStatus.website !== host) {
          this.loginViewStatus = { ...this.loginViewStatus, website: host };
          this.emit();
        }
      },
    });
  }

  get resolvedLocale(): ResolvedLocale {
    return resolveLocale(this.language, app.getLocale());
  }

  get canUseBundledChromium(): boolean {
    return (
      this.bundledChromium !== null &&
      this.executable !== this.bundledChromium &&
      this.state.kind !== 'authenticating'
    );
  }

  get canSend(): boolean {
    return (
      this.isFocused &&
      this.state.kind === 'ready' &&
      this.selectedThread !== null &&
      this.snapshot?.thread === this.selectedThread &&
      this.snapshot?.canSend === true &&
      !this.sending &&
      !this.loadingOlder &&
      this.resolvingAttachmentID === null &&
      this.reactingMessageID === null &&
      !this.recoveringLatest &&
      !this.inspectingMessageOptions
    );
  }

  get hasCurrentTranscript(): boolean {
    return (
      this.selectedThread !== null &&
      this.messageThread === this.selectedThread &&
      this.snapshot?.thread === this.selectedThread
    );
  }

  get title(): string {
    const conv = this.conversations.find((c) => c.id === this.selected);
    if (conv?.name) return conv.name;
    if (this.snapshot?.title) return this.snapshot.title;
    return t(this.resolvedLocale, 'Conversation');
  }

  private get profileDir(): string {
    const name =
      this.bundledChromium && this.executable === this.bundledChromium
        ? 'BundledChromium'
        : 'Chromium';
    return path.join(app.getPath('userData'), 'Profiles', name);
  }

  attachWindow(window: BrowserWindow): void {
    this.mainWindow = window;
    this.loginView.attach(window);
  }

  getUIState(): InboxUIState {
    return {
      language: this.language,
      resolvedLocale: this.resolvedLocale,
      state: this.state,
      openingInbox: this.openingInbox,
      conversations: this.conversations,
      canLoadMore: this.canLoadMore,
      loadingMore: this.loadingMore,
      snapshot: this.snapshot,
      messages: this.messages,
      canLoadOlder: this.canLoadOlder,
      loadingOlder: this.loadingOlder,
      remoteTyping: this.remoteTyping,
      historyAnchor: this.historyAnchor,
      selected: this.selected,
      selectedThread: this.selectedThread,
      title: this.title,
      network: this.network,
      sending: this.sending,
      importingSession: this.importingSession,
      showingChromiumLogin: this.showingChromiumLogin,
      resolvingAttachmentID: this.resolvingAttachmentID,
      reactingMessageID: this.reactingMessageID,
      recoveringLatest: this.recoveringLatest,
      inspectingMessageOptions: this.inspectingMessageOptions,
      actionError: this.actionError,
      notificationsAllowed: this.notificationsAllowed,
      isFocused: this.isFocused,
      canSend: this.canSend,
      hasCurrentTranscript: this.hasCurrentTranscript,
      canUseBundledChromium: this.canUseBundledChromium,
      loginView: this.loginViewStatus,
    };
  }

  private emit(): void {
    this.onBroadcast(this.getUIState());
  }

  setLanguage(choice: AppLanguage): void {
    const wasFirstLaunch = this.language === null;
    this.language = choice;
    settings.setLanguage(choice);
    this.emit();
    if (wasFirstLaunch && this.isFocused) {
      this.reload();
    }
  }

  clearActionError(): void {
    if (this.actionError !== null) {
      this.actionError = null;
      this.emit();
    }
  }

  async chooseBrowser(): Promise<void> {
    if (this.state.kind === 'authenticating' || !this.mainWindow) return;
    const result = await dialog.showOpenDialog(this.mainWindow, {
      title: t(this.resolvedLocale, 'Choose Chromium, Chrome, or Edge'),
      properties: ['openFile'],
      filters: [{ name: 'Executable', extensions: ['exe'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return;
    const chosen = result.filePaths[0];
    await this.switchBrowser(chosen, chosen);
  }

  async useBundledChromium(): Promise<void> {
    if (!this.canUseBundledChromium || !this.bundledChromium) return;
    await this.switchBrowser(this.bundledChromium, null);
  }

  private async switchBrowser(binary: string, rememberedPath: string | null): Promise<void> {
    this.stopNotificationPolling();
    this.pause();
    await this.browser?.stop();
    this.browser = null;
    this.resetInbox();
    this.executable = binary;
    settings.setExplicitChromium(rememberedPath);
    this.emit();
    this.reload();
  }

  updateFocus(focused: boolean): void {
    if (focused === this.isFocused) return;
    this.isFocused = focused;
    if (!focused) {
      this.paginationAbort?.abort();
      this.paginationAbort = null;
      this.historyPaginationAbort?.abort();
      this.historyPaginationAbort = null;
    }
    this.tabSwitchAbort?.abort();
    this.tabSwitchAbort = null;

    if (this.language === null) {
      this.emit();
      return;
    }

    if (this.state.kind === 'ready' && this.browser) {
      const abort = new AbortController();
      this.tabSwitchAbort = abort;
      const browser = this.browser;
      void (async () => {
        try {
          if (abort.signal.aborted) return;
          await browser.setConversationVisible(focused, abort.signal);
        } catch (err) {
          if (abort.signal.aborted || isAbortError(err)) return;
          if (focused) this.reload();
          else this.pause();
        }
      })();
      this.emit();
    } else if (focused) {
      this.reload();
    } else {
      this.pause();
    }
  }

  loadMore(): void {
    if (
      this.state.kind !== 'ready' ||
      !this.isFocused ||
      !this.canLoadMore ||
      this.paginationAbort !== null ||
      !this.browser
    ) {
      return;
    }
    const browser = this.browser;
    const abort = new AbortController();
    this.paginationAbort = abort;
    this.loadingMore = true;
    this.emit();

    const existing = new Set(this.conversations.map((c) => c.id));

    void (async () => {
      try {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if (abort.signal.aborted) return;
          const before = this.farthestInboxPosition;
          await browser.scrollInbox(before);
          let latest: Snapshot | null = null;
          for (let poll = 0; poll < 8; poll += 1) {
            await sleep(150, abort.signal);
            const next = await browser.snapshot();
            if (abort.signal.aborted) return;
            if (next.thread !== this.selectedThread || !next.isDirect || next.loginRequired) {
              return;
            }
            latest = next;
            this.mergeConversations(next);
            this.emit();
            if (next.conversations.some((c) => !existing.has(c.id))) return;
          }
          if (latest && !latest.inboxCanAdvance && latest.inboxScrollTop <= before + 1) return;
        }
      } catch (error) {
        if (!abort.signal.aborted && !isAbortError(error)) {
          this.actionError = formatError(error, this.resolvedLocale);
        }
      } finally {
        this.loadingMore = false;
        if (this.paginationAbort === abort) this.paginationAbort = null;
        this.emit();
      }
    })();
  }

  loadOlderMessages(): void {
    if (
      this.state.kind !== 'ready' ||
      !this.isFocused ||
      !this.canLoadOlder ||
      this.historyPaginationAbort !== null ||
      this.resolvingAttachmentID !== null ||
      this.reactingMessageID !== null ||
      this.sending ||
      this.recoveringLatest ||
      this.inspectingMessageOptions ||
      !this.selectedThread ||
      !this.browser
    ) {
      return;
    }

    const thread = this.selectedThread;
    const browser = this.browser;
    const abort = new AbortController();
    this.historyPaginationAbort = abort;
    this.historyAnchor = null;
    this.loadingOlder = true;
    this.emit();

    void (async () => {
      try {
        const first = this.messages[0]?.id ?? null;
        await browser.scrollHistory(thread, this.historyCursor);
        let lastAligned: number | null = null;
        let step = 0.55;
        let soughtOlder = 0;
        let searchingNewer = false;

        for (let outer = 0; outer < 12; outer += 1) {
          let aligned: Snapshot | null = null;
          let containsCachedRows = false;

          for (let inner = 0; inner < 5; inner += 1) {
            await sleep(160, abort.signal);
            const result = await browser.snapshot();
            if (abort.signal.aborted) return;
            if (result.thread !== thread || this.selectedThread !== thread) return;

            const earlier = prependHistory(result.messages, this.confirmedMessages);
            if (!earlier) {
              aligned = null;
              containsCachedRows = overlapsHistory(result.messages, this.confirmedMessages);
              continue;
            }

            aligned = result;
            if ((earlier[0]?.id ?? null) !== first) {
              this.historyCursor = result.historyOffset;
              this.historyAnchor = first;
              this.confirmedMessages = earlier;
              this.refreshTranscript();
              this.emit();
              await sleep(400, abort.signal);
              return;
            }
            if (result.historyOffset + 1 < result.historyExtent) break;
          }

          if (!aligned) {
            if (containsCachedRows && !searchingNewer && (await browser.scrollHistory(thread, null, 0.55))) {
              continue;
            } else if (lastAligned !== null && step > 0.15) {
              step /= 2;
              await browser.scrollHistory(thread, lastAligned);
              if (!(await browser.scrollHistory(thread, null, step))) return;
            } else if (lastAligned === null) {
              if (!searchingNewer && (containsCachedRows || soughtOlder < 3)) {
                soughtOlder += 1;
                if (await browser.scrollHistory(thread, null, 0.35)) continue;
              }
              if (!searchingNewer) {
                searchingNewer = true;
                await browser.scrollHistory(thread, this.historyCursor);
              }
              if (!(await browser.scrollHistory(thread, null, -0.35))) return;
            } else {
              return;
            }
            continue;
          }

          lastAligned = aligned.historyOffset;
          if (aligned.historyOffset + 1 >= aligned.historyExtent) {
            this.historyExhausted = true;
            this.canLoadOlder = false;
            return;
          }
          if (!(await browser.scrollHistory(thread, null, step))) return;
        }
      } catch (error) {
        if (!abort.signal.aborted && !isAbortError(error)) {
          this.actionError = formatError(error, this.resolvedLocale);
        }
      } finally {
        this.loadingOlder = false;
        if (this.historyPaginationAbort === abort) this.historyPaginationAbort = null;
        this.emit();
      }
    })();
  }

  select(id: string | null): void {
    if (
      this.state.kind !== 'ready' ||
      !this.isFocused ||
      this.selected === id ||
      this.resolvingAttachmentID !== null ||
      this.reactingMessageID !== null ||
      this.sending ||
      this.inspectingMessageOptions
    ) {
      return;
    }

    this.paginationAbort?.abort();
    this.paginationAbort = null;
    this.historyPaginationAbort?.abort();
    this.historyPaginationAbort = null;

    if (id === null) {
      this.selected = null;
      this.selectedThread = null;
      this.emit();
      this.reload();
      return;
    }

    const conversation = this.conversations.find((c) => c.id === id);
    if (!conversation || !this.browser) return;

    const previous = this.selected;
    const previousThread = this.selectedThread;
    this.state = { kind: 'connecting' };
    this.remoteTyping = false;
    this.messageThread = null;
    this.selected = id;
    this.selectedThread = conversation.threadID;
    this.actionError = null;
    this.emit();

    if (this.selectedThread !== null) {
      this.reload();
      return;
    }

    this.workAbort?.abort();
    const abort = new AbortController();
    this.workAbort = abort;
    const browser = this.browser;

    void (async () => {
      try {
        await browser.activateConversation(conversation, abort.signal);
        await this.watch(browser, abort.signal, true);
      } catch (error) {
        if (!abort.signal.aborted && !isAbortError(error)) {
          this.selected = previous;
          this.selectedThread = previousThread;
          this.state = { kind: 'failed', message: formatError(error, this.resolvedLocale) };
          this.emit();
        }
      }
    })();
  }

  reload(): void {
    if (this.state.kind === 'authenticating' || this.language === null) return;
    this.workAbort?.abort();
    this.workAbort = null;
    this.paginationAbort?.abort();
    this.paginationAbort = null;
    this.historyPaginationAbort?.abort();
    this.historyPaginationAbort = null;
    this.tabSwitchAbort?.abort();
    this.tabSwitchAbort = null;
    this.browser?.suspend();

    if (!this.executable) {
      this.state = { kind: 'needsBrowser' };
      this.emit();
      return;
    }
    if (!this.isFocused) {
      this.state = { kind: 'paused' };
      this.emit();
      return;
    }

    this.openingInbox = this.snapshot === null;
    this.state = { kind: 'connecting' };
    this.farthestInboxPosition = 0;
    this.canLoadMore = false;
    this.emit();

    const targetPath = this.selectedThread ? `/direct/t/${this.selectedThread}/` : '/direct/inbox/';
    const url = `${INSTAGRAM_ORIGIN}${targetPath}`;
    const executable = this.executable;
    const abort = new AbortController();
    this.workAbort = abort;

    void (async () => {
      try {
        const browser = this.startBrowser(executable);
        await browser.open(url, abort.signal);
        if (abort.signal.aborted) return;
        if (this.openingInbox) {
          this.openingInbox = false;
          this.emit();
        }
        await this.watch(browser, abort.signal, false);
      } catch (error) {
        if (!abort.signal.aborted && !isAbortError(error)) {
          this.openingInbox = false;
          this.state = { kind: 'failed', message: formatError(error, this.resolvedLocale) };
          this.emit();
        }
      }
    })();
  }

  async resolveAttachment(
    attachment: MessageAttachment,
    messageId: string,
  ): Promise<MessageAttachment | null> {
    if (!attachment.requiresResolution) return attachment;
    if (
      !this.isFocused ||
      this.state.kind !== 'ready' ||
      this.resolvingAttachmentID !== null ||
      this.reactingMessageID !== null ||
      this.sending ||
      !this.browser ||
      !this.selectedThread
    ) {
      return null;
    }

    const message = this.messages.find((m) => m.id === messageId);
    if (!message) return null;

    const thread = this.selectedThread;
    this.historyPaginationAbort?.abort();
    this.historyPaginationAbort = null;
    this.resolvingAttachmentID = `${message.id}:${attachment.id}`;
    this.actionError = null;
    this.emit();

    try {
      const resolved = await this.browser.resolveAttachment(attachment, message, thread);
      return this.isFocused && this.selectedThread === thread ? resolved : null;
    } catch (error) {
      this.actionError = formatError(error, this.resolvedLocale);
      return null;
    } finally {
      this.resolvingAttachmentID = null;
      this.emit();
    }
  }

  async send(
    text: string,
    thread: string,
    replyingTo: string | null,
    quote: MessageQuote | null,
  ): Promise<boolean> {
    const target = replyingTo ? this.messageTarget(replyingTo) : undefined;
    if (replyingTo !== null && !target) {
      this.actionError = t(this.resolvedLocale, 'Select the message to reply to again.');
      this.emit();
      return false;
    }
    const outgoing = createPendingMessage(`outgoing:${randomUUID()}`, text, [], quote);
    return this.sendOutgoing(outgoing, thread, async (browser) => {
      await browser.send(text, thread, target);
    });
  }

  async react(emoji: string, messageId: string): Promise<void> {
    if (!this.canSend || !this.browser || !this.selectedThread) return;
    const target = this.messageTarget(messageId);
    if (!target) return;
    const thread = this.selectedThread;
    this.reactingMessageID = messageId;
    this.actionError = null;
    this.emit();

    try {
      const reactions = await this.browser.react(
        emoji,
        target.reference,
        target.original,
        thread,
      );
      if (reactions && this.selectedThread === thread) {
        const idx = this.confirmedMessages.findIndex((m) => m.id === messageId);
        if (idx >= 0) {
          this.confirmedMessages = this.confirmedMessages.map((m, i) =>
            i === idx ? { ...m, reactions } : m,
          );
          this.refreshTranscript();
        }
      }
    } catch (error) {
      if (this.selectedThread === thread) {
        this.actionError = formatError(error, this.resolvedLocale);
      }
    } finally {
      this.reactingMessageID = null;
      this.emit();
    }
  }

  async openMessageOptions(messageId: string, thread: string): Promise<MessageOptions> {
    if (!this.canSend || thread !== this.selectedThread || !this.browser) {
      throw new SessionError('paused');
    }
    const target = this.messageTarget(messageId);
    if (!target) throw new SessionError('paused');

    this.inspectingMessageOptions = true;
    this.emit();
    try {
      return await this.browser.messageOptions(target.reference, target.original, thread);
    } catch (error) {
      await this.closeMessageOptions(thread);
      throw new Error(formatError(error, this.resolvedLocale));
    }
  }

  async chooseMessageOption(id: string, thread: string): Promise<MessageOptions | null> {
    if (
      !this.inspectingMessageOptions ||
      thread !== this.selectedThread ||
      !this.isFocused ||
      !this.browser
    ) {
      throw new Error(new SessionError('paused').localizedMessage(this.resolvedLocale));
    }
    try {
      return await this.browser.chooseMessageOption(id, thread);
    } catch (error) {
      throw new Error(formatError(error, this.resolvedLocale));
    }
  }

  async updateMessageOptionField(
    id: string,
    value: string,
    thread: string,
  ): Promise<MessageOptions | null> {
    if (
      !this.inspectingMessageOptions ||
      thread !== this.selectedThread ||
      !this.isFocused ||
      !this.browser
    ) {
      throw new Error(new SessionError('paused').localizedMessage(this.resolvedLocale));
    }
    try {
      return await this.browser.updateMessageOptionField(id, value, thread);
    } catch (error) {
      throw new Error(formatError(error, this.resolvedLocale));
    }
  }

  async closeMessageOptions(thread: string): Promise<void> {
    if (!this.inspectingMessageOptions || this.selectedThread !== thread) return;
    try {
      await this.browser?.closeMessageOptions(thread);
    } finally {
      this.inspectingMessageOptions = false;
      this.emit();
    }
  }

  async sendMedia(filePath: string, kind: AttachmentKind, thread: string): Promise<boolean> {
    const preview: MessageAttachment = {
      id: 'upload',
      kind,
      thumbnailURL: null,
      sourceURL: null,
      title: path.basename(filePath),
      requiresResolution: false,
    };
    const outgoing = createPendingMessage(`outgoing:${randomUUID()}`, '', [preview], null);
    return this.sendOutgoing(outgoing, thread, async (browser) => {
      await browser.scrollHistory(thread, 0);
      if (this.selectedThread !== thread || !this.isFocused) {
        throw new SessionError('paused');
      }
      await browser.sendMedia(filePath, kind, thread);
    });
  }

  async stickers(query: string, thread: string): Promise<StickerOption[]> {
    if (!this.canSend || thread !== this.selectedThread || !this.browser) {
      throw new Error(new SessionError('paused').localizedMessage(this.resolvedLocale));
    }
    try {
      return await this.browser.stickers(query, thread);
    } catch (error) {
      throw new Error(formatError(error, this.resolvedLocale));
    }
  }

  async closeStickers(thread: string): Promise<void> {
    if (thread !== this.selectedThread || !this.isFocused) return;
    await this.browser?.closeStickers(thread).catch(() => {});
  }

  async sendSticker(option: StickerOption, thread: string): Promise<boolean> {
    const preview: MessageAttachment = {
      id: 'sticker',
      kind: 'sticker',
      thumbnailURL: option.thumbnailURL,
      sourceURL: null,
      title: option.title,
      requiresResolution: false,
    };
    const outgoing = createPendingMessage(`outgoing:${randomUUID()}`, '', [preview], null);
    return this.sendOutgoing(outgoing, thread, async (browser) => {
      await browser.sendSticker(option, thread);
    });
  }

  login(): void {
    if (!this.executable || this.state.kind === 'authenticating') return;
    this.stopNotificationPolling();
    this.pause();
    this.actionError = null;
    this.state = { kind: 'authenticating' };
    this.resetInbox();
    this.showingChromiumLogin = false;
    this.loginView.open();
    this.emit();
  }

  cancelLogin(): void {
    if (this.state.kind !== 'authenticating' || this.importingSession) return;
    this.chromiumLoginAbort?.abort();
    this.loginView.destroy();
    this.actionError = null;
    this.loginViewStatus = { website: 'www.instagram.com', pageError: null };
    this.state = { kind: 'paused' };
    this.emit();
    this.reload();
  }

  reloadLoginPage(): void {
    if (this.state.kind !== 'authenticating' || this.importingSession || this.showingChromiumLogin) {
      return;
    }
    this.actionError = null;
    this.loginView.reload();
    this.emit();
  }

  setLoginViewBounds(bounds: BoundsRect | null): void {
    if (this.state.kind !== 'authenticating' || this.showingChromiumLogin) {
      this.loginView.setBounds(null);
      return;
    }
    this.loginView.setBounds(bounds);
  }

  beginChromiumLogin(): void {
    if (
      this.state.kind !== 'authenticating' ||
      this.importingSession ||
      this.chromiumLoginAbort !== null ||
      !this.executable
    ) {
      return;
    }
    const executable = this.executable;
    this.actionError = null;
    this.loginViewStatus = { ...this.loginViewStatus, pageError: null };
    this.showingChromiumLogin = true;
    this.loginView.destroy();
    this.emit();

    const abort = new AbortController();
    this.chromiumLoginAbort = abort;

    const folder = path.join(os.tmpdir(), `InstagramDM-Login-${randomUUID()}`);
    const run = (async () => {
      try {
        fs.mkdirSync(folder, { recursive: true });
        const cookies = await new ChromiumLogin().authenticate(executable, folder, abort.signal);
        if (!cookies || abort.signal.aborted || this.state.kind !== 'authenticating') return;
        const ok = await this.finishLogin((browser) => browser.importInstagramCookies(cookies));
        if (ok && this.mainWindow && !this.mainWindow.isDestroyed()) {
          if (this.mainWindow.isMinimized()) this.mainWindow.restore();
          this.mainWindow.focus();
        }
      } catch (error) {
        if (!abort.signal.aborted && !isAbortError(error) && this.state.kind === 'authenticating') {
          this.actionError = formatError(error, this.resolvedLocale);
        }
      } finally {
        try {
          fs.rmSync(folder, { recursive: true, force: true });
        } catch {
          // ignore
        }
        this.chromiumLoginAbort = null;
        this.chromiumLoginPromise = null;
        this.showingChromiumLogin = false;
        if (this.state.kind === 'authenticating') {
          this.loginView.open();
        }
        this.emit();
      }
    })();

    this.chromiumLoginPromise = run;
  }

  async importSession(cookies: Cookie[]): Promise<boolean> {
    return this.finishLogin((browser) => browser.importInstagramSession(cookies));
  }

  private async finishLogin(
    transfer: (browser: InstagramBrowser) => Promise<void>,
  ): Promise<boolean> {
    if (this.state.kind !== 'authenticating' || this.importingSession || !this.executable) {
      return false;
    }
    this.importingSession = true;
    this.emit();
    try {
      const browser = this.startBrowser(this.executable);
      await transfer(browser);
      this.loginView.destroy();
      this.actionError = null;
      this.state = { kind: 'paused' };
      this.importingSession = false;
      this.emit();
      this.reload();
      return true;
    } catch (error) {
      this.actionError = formatError(error, this.resolvedLocale);
      this.importingSession = false;
      this.emit();
      return false;
    }
  }

  async shutDown(): Promise<void> {
    const loginPromise = this.chromiumLoginPromise;
    this.chromiumLoginAbort?.abort();
    this.loginView.destroy();
    this.stopNotificationPolling();
    this.pause();
    await this.browser?.stop();
    this.browser = null;
    await loginPromise;
  }

  private pause(): void {
    this.workAbort?.abort();
    this.workAbort = null;
    this.watchDelayAbort?.abort();
    this.watchDelayAbort = null;
    this.paginationAbort?.abort();
    this.paginationAbort = null;
    this.historyPaginationAbort?.abort();
    this.historyPaginationAbort = null;
    this.tabSwitchAbort?.abort();
    this.tabSwitchAbort = null;
    this.browser?.suspend();
    if (this.selectedThread === null) this.selected = null;
    if (this.state.kind === 'ready' || this.state.kind === 'connecting') {
      this.state = { kind: 'paused' };
    }
    this.emit();
  }

  private resetInbox(): void {
    this.conversations = [];
    this.canLoadMore = false;
    this.farthestInboxPosition = 0;
    this.snapshot = null;
    this.confirmedMessages = [];
    this.pendingSends.clear();
    this.refreshTranscript();
    this.historyAnchor = null;
    this.remoteTyping = false;
    this.messageThread = null;
    this.canLoadOlder = false;
    this.selected = null;
    this.selectedThread = null;
    this.network = EMPTY_NETWORK;
  }

  private messageTarget(id: string): { reference: MessageReference; original: Message } | undefined {
    const index = this.confirmedMessages.findIndex((m) => m.id === id);
    if (index < 0) return undefined;
    const message = this.confirmedMessages[index];
    const reference = createMessageReference(
      message,
      index > 0 ? this.confirmedMessages[index - 1] : null,
      index + 1 < this.confirmedMessages.length ? this.confirmedMessages[index + 1] : null,
    );
    return { reference, original: message };
  }

  private async sendOutgoing(
    outgoing: Message,
    thread: string,
    perform: (browser: InstagramBrowser) => Promise<void>,
  ): Promise<boolean> {
    if (!this.canSend || thread !== this.selectedThread || !this.browser) return false;
    const browser = this.browser;
    this.sending = true;
    this.actionError = null;
    const queue = this.pendingSends.get(thread) ?? [];
    queue.push({
      message: outgoing,
      baseline: this.confirmedMessages.slice(-6),
      deadline: null,
    });
    this.pendingSends.set(thread, queue);
    this.refreshTranscript();
    this.emit();

    try {
      await perform(browser);
      this.receiptProbe = { thread, until: Date.now() + 6_000 };
      this.watchDelayAbort?.abort();
      const activeQueue = this.pendingSends.get(thread);
      const entry = activeQueue?.find((p) => p.message.id === outgoing.id);
      if (entry) entry.deadline = Date.now() + 15_000;
      return this.selectedThread === thread;
    } catch (error) {
      if (this.confirmedMessages.some((m) => m.id === outgoing.id)) return true;
      const activeQueue = this.pendingSends.get(thread);
      if (activeQueue) {
        const nextQueue = activeQueue.filter((p) => p.message.id !== outgoing.id);
        if (nextQueue.length === 0) this.pendingSends.delete(thread);
        else this.pendingSends.set(thread, nextQueue);
      }
      this.refreshTranscript();
      if (this.selectedThread === thread) {
        this.actionError = formatError(error, this.resolvedLocale);
      }
      return false;
    } finally {
      this.sending = false;
      this.emit();
    }
  }

  private updateMessages(snapshot: Snapshot, reset = false): boolean {
    if (reset || this.messageThread !== snapshot.thread) {
      this.messageThread = snapshot.thread;
      this.historyAnchor = null;
      this.historyCursor = 0;
      this.historyExhausted = false;
      this.confirmedMessages = [];
      this.refreshTranscript();
    }
    this.canLoadOlder = !this.historyExhausted && snapshot.historyExtent > 1;
    const visible = snapshot.messages.filter((m) => m.delivery == null);
    if (!snapshot.thread || visible.length === 0) {
      if (snapshot.thread) this.acceptLatest(this.confirmedMessages, snapshot.thread);
      return true;
    }
    const merged = appendLatest(visible, this.confirmedMessages);
    if (!merged) return false;
    this.acceptLatest(merged, snapshot.thread);
    return true;
  }

  private acceptLatest(merged: Message[], thread: string): void {
    const pending = this.pendingSends.get(thread);
    if (!pending || pending.length === 0) {
      this.confirmedMessages = merged;
      this.refreshTranscript();
      return;
    }

    const confirmed = [...merged];
    const remaining = pending.map((p) => ({ ...p, message: { ...p.message } }));
    const starts = new Map<string, number>();

    for (const entry of remaining) {
      if (this.confirmedMessages.length > 0 || entry.baseline.length === 0) {
        starts.set(entry.message.id, this.confirmedMessages.length);
      } else {
        const joined = appendLatest(merged, entry.baseline);
        if (joined) {
          starts.set(entry.message.id, merged.length - (joined.length - entry.baseline.length));
        }
      }
    }

    for (let index = this.confirmedMessages.length; index < confirmed.length; index += 1) {
      const matchIdx = remaining.findIndex((entry) => {
        const start = starts.get(entry.message.id);
        return start !== undefined && index >= start && pendingMatches(entry, confirmed[index]);
      });
      if (matchIdx < 0) continue;
      const [matched] = remaining.splice(matchIdx, 1);
      confirmed[index] = keepIdentity(confirmed[index], matched.message);
    }

    const now = Date.now();
    for (const entry of remaining) {
      if (entry.deadline !== null && entry.deadline <= now) {
        entry.message = { ...entry.message, delivery: 'unconfirmed' };
      }
      if (confirmed.length > 0 && starts.has(entry.message.id)) {
        entry.baseline = confirmed.slice(-6);
      }
    }

    this.confirmedMessages = confirmed;
    if (remaining.length === 0) this.pendingSends.delete(thread);
    else this.pendingSends.set(thread, remaining);
    this.refreshTranscript();
  }

  private refreshTranscript(): void {
    const queued = this.messageThread ? this.pendingSends.get(this.messageThread) ?? [] : [];
    const displayed = [...this.confirmedMessages, ...queued.map((q) => q.message)];
    this.messages = displayed;
  }

  private async recoverLatest(
    latest: Snapshot,
    browser: InstagramBrowser,
    signal: AbortSignal,
  ): Promise<void> {
    const thread = latest.thread;
    if (
      !thread ||
      this.resolvingAttachmentID !== null ||
      this.reactingMessageID !== null ||
      this.sending ||
      this.loadingOlder ||
      this.inspectingMessageOptions
    ) {
      return;
    }
    const initial = appendLatest(
      latest.messages.filter((m) => m.delivery == null),
      [],
    );
    if (!initial) return;

    this.recoveringLatest = true;
    this.emit();
    try {
      let bridge = initial;
      let lastAligned = 0;
      let step = 0.55;

      for (let i = 0; i < 38; i += 1) {
        if (signal.aborted) return;
        if (
          !this.isFocused ||
          this.selectedThread !== thread ||
          !(await browser.scrollHistory(thread, null, step))
        ) {
          break;
        }
        await sleep(160, signal);
        const sample = await browser.snapshot();
        if (signal.aborted) return;
        if (!this.isFocused || this.selectedThread !== thread || sample.thread !== thread) return;

        const visible = sample.messages.filter((m) => m.delivery == null);
        const joined = appendLatest(visible, this.confirmedMessages);
        if (joined) {
          const all = appendLatest(bridge, joined);
          if (all) {
            this.acceptLatest(all, thread);
            break;
          }
        }
        const extended = prependHistory(visible, bridge);
        if (extended) {
          bridge = extended;
          lastAligned = sample.historyOffset;
        } else if (step > 0.15) {
          step /= 2;
          await browser.scrollHistory(thread, lastAligned);
        } else {
          break;
        }
      }
      if (this.isFocused && this.selectedThread === thread) {
        await browser.scrollHistory(thread, 0);
      }
    } finally {
      this.recoveringLatest = false;
      this.emit();
    }
  }

  private mergeConversations(snapshot: Snapshot): void {
    if (snapshot.inboxScrollTop >= this.farthestInboxPosition) {
      this.farthestInboxPosition = snapshot.inboxScrollTop;
      this.canLoadMore = snapshot.inboxCanAdvance;
    }
    if (snapshot.conversations.length === 0) return;

    const incoming = new Map(snapshot.conversations.map((c) => [c.id, c]));
    const current = new Set(this.conversations.map((c) => c.id));
    if (snapshot.inboxScrollTop < 1) {
      this.conversations = [
        ...snapshot.conversations,
        ...this.conversations.filter((c) => !incoming.has(c.id)),
      ];
    } else {
      this.conversations = [
        ...this.conversations.map((c) => incoming.get(c.id) ?? c),
        ...snapshot.conversations.filter((c) => !current.has(c.id)),
      ];
    }
  }

  private startNotificationPolling(browser: InstagramBrowser): void {
    if (this.notificationPollingAbort !== null) return;
    const abort = new AbortController();
    this.notificationPollingAbort = abort;
    const detector = new InboxNotificationDetector();
    const iconPath = path.join(getResourcesRoot(), 'icons', 'icon-256.png');

    void (async () => {
      while (!abort.signal.aborted) {
        if (this.browser !== browser) return;
        const allowed = Notification.isSupported();
        if (this.notificationsAllowed !== allowed) {
          this.notificationsAllowed = allowed;
          this.emit();
        }
        const rows = await browser.notificationInbox().catch(() => null);
        if (abort.signal.aborted) return;

        if (rows) {
          const current = this.isFocused && this.hasCurrentTranscript ? this.selected : null;
          const updates = detector.update(rows, current);
          if (updates.length > 0) {
            const fresh = new Set(rows.map((r) => r.id));
            this.conversations = [
              ...rows,
              ...this.conversations.filter((c) => !fresh.has(c.id)),
            ];
            this.emit();
          }
          if (allowed) {
            for (const row of updates) {
              const notification = new Notification({
                title: row.name,
                body: detector.notificationBody(row, this.resolvedLocale),
                icon: fs.existsSync(iconPath) ? iconPath : undefined,
              });
              notification.on('click', () => {
                if (this.mainWindow && !this.mainWindow.isDestroyed()) {
                  if (this.mainWindow.isMinimized()) this.mainWindow.restore();
                  this.mainWindow.focus();
                }
                if (this.state.kind === 'ready') {
                  this.select(row.id);
                }
              });
              notification.show();
            }
          }
        }

        await sleep(3_000, abort.signal).catch(() => {});
      }
    })();
  }

  private stopNotificationPolling(): void {
    this.notificationPollingAbort?.abort();
    this.notificationPollingAbort = null;
    this.browser?.closeNotificationInbox();
  }

  private async watch(
    browser: InstagramBrowser,
    signal: AbortSignal,
    waitingForThread: boolean,
  ): Promise<void> {
    let waitsForThread = waitingForThread;
    const previousSnapshot = this.snapshot;
    const previousThread = previousSnapshot?.thread ?? null;
    const previousBodies = new Map<string, string>();
    for (const msg of previousSnapshot?.messages ?? []) {
      if (!previousBodies.has(msg.id)) previousBodies.set(msg.id, msg.body);
    }

    const deadline = Date.now() + 18_000;
    let sawEmptyTranscript = false;
    let resetMessageWindow = !waitingForThread;

    while (!signal.aborted) {
      if (!this.isFocused && this.state.kind === 'ready') {
        await sleep(350, signal);
        continue;
      }

      const result = await browser.snapshot().catch(() => null);
      if (signal.aborted) return;

      if (result && result.loginRequired) {
        browser.suspend();
        this.stopNotificationPolling();
        this.state = { kind: 'loginRequired' };
        this.emit();
        return;
      }

      if (result && result.isDirect && result.inboxReady) {
        if (waitsForThread && result.thread && result.thread !== previousThread) {
          this.selectedThread = result.thread;
          waitsForThread = false;
        }
        if (!waitsForThread && result.thread === this.selectedThread) {
          const showsPriorMessages =
            waitingForThread &&
            this.state.kind === 'connecting' &&
            result.messages.length > 0 &&
            result.messages.every((m) => previousBodies.get(m.id) === m.body);
          const conversationReady =
            (result.thread === null || result.threadReady) && !showsPriorMessages;
          const showEmpty = this.state.kind !== 'connecting' || sawEmptyTranscript;
          sawEmptyTranscript = result.threadReady && result.messages.length === 0;

          if (conversationReady && (result.thread === null || result.messages.length > 0 || showEmpty)) {
            this.mergeConversations(result);
            this.snapshot = result;

            if (
              !this.loadingOlder &&
              this.resolvingAttachmentID === null &&
              result.historyOffset <= 1
            ) {
              if (!this.updateMessages(result, resetMessageWindow)) {
                await this.recoverLatest(result, browser, signal).catch(() => {});
                if (signal.aborted) return;
              }
              resetMessageWindow = false;
            }

            const typingRow = result.conversations.find((c) => c.id === this.selected)?.preview;
            this.remoteTyping =
              result.thread !== null && (result.remoteTyping || isTypingPreview(typingRow));
            this.network = browser.network;
            if (this.state.kind !== 'ready') {
              this.state = { kind: 'ready' };
            }
            this.emit();

            this.startNotificationPolling(browser);

            if (
              !this.loadingOlder &&
              this.resolvingAttachmentID === null &&
              this.reactingMessageID === null &&
              !this.sending &&
              !this.inspectingMessageOptions &&
              result.thread !== null &&
              result.historyOffset > 1
            ) {
              const scrolled = await browser.scrollHistory(result.thread, 0).catch(() => false);
              if (scrolled) continue;
            }
          }
        }
      }

      if (this.state.kind === 'connecting' && Date.now() >= deadline) {
        throw new SessionError('unavailable', 'Could not load Instagram DMs.');
      }

      const probingReceipt =
        this.receiptProbe !== null &&
        this.receiptProbe.thread === this.selectedThread &&
        this.receiptProbe.until > Date.now();
      const delay = this.state.kind === 'connecting' ? 300 : probingReceipt ? 350 : 1700;

      const delayAbort = new AbortController();
      this.watchDelayAbort = delayAbort;
      const onParentAbort = () => delayAbort.abort();
      signal.addEventListener('abort', onParentAbort, { once: true });
      try {
        await sleep(delay, delayAbort.signal);
      } catch (err) {
        if (signal.aborted) return;
        if (!isAbortError(err)) throw err;
      } finally {
        signal.removeEventListener('abort', onParentAbort);
        if (this.watchDelayAbort === delayAbort) this.watchDelayAbort = null;
      }
    }
  }

  private startBrowser(executable: string): InstagramBrowser {
    if (this.browser) return this.browser;
    fs.mkdirSync(this.profileDir, { recursive: true });
    const instance = new InstagramBrowser();
    instance.start(executable, this.profileDir);
    instance.onDisconnect = () => {
      if (this.browser !== instance) return;
      this.browser = null;
      this.stopNotificationPolling();
      this.workAbort?.abort();
      this.workAbort = null;
      if (this.isFocused && this.state.kind !== 'authenticating') {
        this.state = {
          kind: 'failed',
          message: new SessionError('disconnected').localizedMessage(this.resolvedLocale),
        };
        this.emit();
      }
    };
    this.browser = instance;
    return instance;
  }
}
