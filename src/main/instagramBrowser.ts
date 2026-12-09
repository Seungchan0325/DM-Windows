import fs from 'node:fs';
import path from 'node:path';
import type { Cookie } from 'electron';
import type {
  AttachmentKind,
  Conversation,
  Message,
  MessageAttachment,
  MessageOptions,
  MessageReaction,
  MessageReference,
  NetworkStatus,
  Snapshot,
  StickerOption,
} from '../shared/types';
import { browserLocator, urlPath } from '../shared/messages';
import { getResourcesRoot } from './browserFinder';
import { AbortError, DevTools, SessionError, sleep, type Fields } from './devTools';
import { LoginSession } from './loginSession';

export const INSTAGRAM_ORIGIN = 'https://www.instagram.com';

const EMOJI_UNICODE_NAMES: Record<string, string> = {
  '❤️': 'heavy black heart',
  '😂': 'face with tears of joy',
  '😮': 'face with open mouth',
  '😢': 'crying face',
  '😡': 'pouting face',
  '👍': 'thumbs up sign',
  '🥰': 'smiling face with smiling eyes and three hearts',
  '😍': 'smiling face with heart-shaped eyes',
  '🤩': 'grinning face with star eyes',
  '😘': 'face throwing a kiss',
  '🤣': 'rolling on the floor laughing',
  '😊': 'smiling face with smiling eyes',
  '🙃': 'upside-down face',
  '😉': 'winking face',
  '🤭': 'smiling face with smiling eyes and hand covering mouth',
  '🤔': 'thinking face',
  '😎': 'smiling face with sunglasses',
  '🤯': 'shocked face with exploding head',
  '😱': 'face screaming in fear',
  '🥹': 'face holding back tears',
  '😭': 'loudly crying face',
  '😅': 'smiling face with open mouth and cold sweat',
  '😬': 'grimacing face',
  '🤨': 'face with one eyebrow raised',
  '😴': 'sleeping face',
  '🙄': 'face with rolling eyes',
  '😤': 'face with look of triumph',
  '🔥': 'fire',
  '✨': 'sparkles',
  '🎉': 'party popper',
  '💯': 'hundred points symbol',
  '💖': 'sparkling heart',
  '💙': 'blue heart',
  '💚': 'green heart',
  '👀': 'eyes',
  '👏': 'clapping hands sign',
  '🙌': 'person raising both hands in celebration',
  '🙏': 'person with folded hands',
  '👋': 'waving hand sign',
  '✌️': 'victory hand',
  '🫶': 'heart hands',
  '🤝': 'handshake',
  '💪': 'flexed biceps',
  '👌': 'ok hand sign',
  '✋': 'raised hand',
  '👎': 'thumbs down sign',
  '✅': 'white heavy check mark',
};

function normalizeNetworkStatus(
  responses: number,
  incomingFrames: number,
  readersMap: Map<string, Map<string, Set<string>>>,
): NetworkStatus {
  const readersByThread: Record<string, Record<string, string[]>> = {};
  for (const [threadId, items] of readersMap.entries()) {
    const threadRecord: Record<string, string[]> = {};
    for (const [itemId, users] of items.entries()) {
      threadRecord[itemId] = Array.from(users);
    }
    readersByThread[threadId] = threadRecord;
  }
  return { responses, incomingFrames, readersByThread };
}

export class InstagramBrowser {
  private readonly devTools = new DevTools();
  private readonly script: string;
  private generation = 0;
  private target: string | null = null;
  private blankTarget: string | null = null;
  private notificationSession: string | null = null;
  private session: string | null = null;
  private directResponses = new Set<string>();
  private websocketIDs = new Set<string>();
  private resolvingVideo = false;
  private videoResponseURL: string | null = null;
  private mediaChooserNode: number | null = null;
  private stickerSearchWasSet = false;
  private responsesCount = 0;
  private incomingFramesCount = 0;
  private readersByThread = new Map<string, Map<string, Set<string>>>();

  onDisconnect?: () => void;

  constructor() {
    const scriptPath = path.join(getResourcesRoot(), 'DMPage.js');
    if (!fs.existsSync(scriptPath)) {
      throw new SessionError('unavailable', 'The DM page parser is missing from the app.');
    }
    this.script = fs.readFileSync(scriptPath, 'utf8');
    this.devTools.onEvent = (event) => this.observe(event);
    this.devTools.onDisconnect = () => this.onDisconnect?.();
  }

  get network(): NetworkStatus {
    return normalizeNetworkStatus(
      this.responsesCount,
      this.incomingFramesCount,
      this.readersByThread,
    );
  }

  start(executable: string, profileDir: string): void {
    this.devTools.start(executable, profileDir);
  }

  async open(url: string, signal?: AbortSignal): Promise<void> {
    this.suspend();
    const opening = this.generation;
    const created = await this.devTools.call('Target.createTarget', { url: 'about:blank' });
    const id = typeof created.targetId === 'string' ? created.targetId : null;
    if (!id) throw new SessionError('disconnected');

    if (opening !== this.generation) {
      this.devTools.post('Target.closeTarget', { targetId: id });
      throw new SessionError('paused');
    }

    this.target = id;
    try {
      const attachedRes = await this.devTools.call('Target.attachToTarget', {
        targetId: id,
        flatten: true,
      });
      const attached = typeof attachedRes.sessionId === 'string' ? attachedRes.sessionId : null;
      if (!attached) throw new SessionError('disconnected');
      if (opening !== this.generation) throw new SessionError('paused');

      this.session = attached;

      if (!this.blankTarget) {
        const targetsRes = await this.devTools.call('Target.getTargets');
        if (opening !== this.generation) throw new SessionError('paused');
        const infos = Array.isArray(targetsRes.targetInfos)
          ? (targetsRes.targetInfos as Fields[])
          : [];
        const existingBlank = infos.find(
          (info) =>
            info.type === 'page' && info.url === 'about:blank' && info.targetId !== id,
        );
        this.blankTarget =
          existingBlank && typeof existingBlank.targetId === 'string'
            ? existingBlank.targetId
            : null;
        if (!this.blankTarget) {
          const placeholder = await this.devTools.call('Target.createTarget', {
            url: 'about:blank',
            background: true,
          });
          if (opening !== this.generation) throw new SessionError('paused');
          this.blankTarget =
            typeof placeholder.targetId === 'string' ? placeholder.targetId : null;
        }
      }

      await this.command('Page.enable');
      await this.command('Network.enable', {
        maxTotalBufferSize: 4_000_000,
        maxResourceBufferSize: 600_000,
      });
      if (signal?.aborted) throw new AbortError();
      await this.devTools.call('Target.activateTarget', { targetId: id });
      if (opening !== this.generation) throw new SessionError('paused');
      const result = await this.command('Page.navigate', { url });
      if (typeof result.errorText === 'string') {
        throw new SessionError('protocolError', result.errorText);
      }
    } catch (error) {
      if (opening === this.generation) this.suspend();
      throw error;
    }
  }

  suspend(): void {
    this.generation += 1;
    if (this.target) {
      this.devTools.post('Target.closeTarget', { targetId: this.target });
    }
    this.target = null;
    this.session = null;
    this.directResponses.clear();
    this.websocketIDs.clear();
    this.responsesCount = 0;
    this.incomingFramesCount = 0;
    this.readersByThread.clear();
  }

  async stop(): Promise<void> {
    this.suspend();
    await this.devTools.stop();
  }

  async importInstagramSession(cookies: Cookie[]): Promise<void> {
    const instagram = LoginSession.instagramCookies(cookies);
    if (!LoginSession.containsSession(instagram)) {
      throw new SessionError('unavailable', 'Could not find the Instagram session.');
    }
    const parameters: Fields[] = [];
    for (const cookie of instagram) {
      const converted = LoginSession.chromiumCookie(cookie);
      if (converted) parameters.push(converted);
    }
    if (parameters.length !== instagram.length) {
      throw new SessionError('unavailable', 'Could not verify the Instagram cookie scope.');
    }
    await this.importInstagramCookies(parameters);
  }

  async importInstagramCookies(parameters: Fields[]): Promise<void> {
    try {
      await this.devTools.call('Storage.setCookies', { cookies: parameters });
    } catch {
      throw new SessionError(
        'unavailable',
        'Could not connect the Instagram session to Chromium.',
      );
    }
  }

  async snapshot(): Promise<Snapshot> {
    const value = await this.evaluate(`(${this.script}).snapshot()`);
    if (!value || typeof value !== 'object') {
      throw new SessionError('unavailable', 'Reading Instagram DMs…');
    }
    return value as Snapshot;
  }

  async notificationInbox(): Promise<Conversation[] | null> {
    const target = this.blankTarget;
    if (!target) return null;

    if (!this.notificationSession) {
      const result = await this.devTools.call('Target.attachToTarget', {
        targetId: target,
        flatten: true,
      });
      const attached = typeof result.sessionId === 'string' ? result.sessionId : null;
      if (target !== this.blankTarget || !attached) return null;
      this.notificationSession = attached;

      try {
        await this.devTools.call(
          'Fetch.enable',
          {
            patterns: [
              {
                urlPattern: 'https://www.instagram.com/direct/t/*',
                resourceType: 'Document',
              },
            ],
          },
          attached,
        );
        if (target !== this.blankTarget) return null;
        const opened = await this.devTools.call(
          'Page.navigate',
          { url: `${INSTAGRAM_ORIGIN}/direct/inbox/` },
          attached,
        );
        if (typeof opened.errorText === 'string') {
          throw new SessionError('protocolError', opened.errorText);
        }
      } catch (error) {
        if (target === this.blankTarget) this.closeNotificationInbox();
        throw error;
      }
    }

    const inbox = this.notificationSession;
    if (!inbox) return null;
    const result = await this.devTools.call(
      'Runtime.evaluate',
      { expression: `(${this.script}).notificationInbox()`, returnByValue: true },
      inbox,
    );
    if (inbox !== this.notificationSession) return null;
    const evaluated = (result.result as Fields | undefined)?.value as Fields | undefined;
    if (!evaluated || !Array.isArray(evaluated.conversations)) return null;
    return evaluated.conversations as Conversation[];
  }

  closeNotificationInbox(): void {
    if (this.blankTarget) {
      this.devTools.post('Target.closeTarget', { targetId: this.blankTarget });
    }
    this.blankTarget = null;
    this.notificationSession = null;
  }

  async setConversationVisible(visible: boolean, signal?: AbortSignal): Promise<void> {
    const target = this.target;
    const destination = visible ? target : this.blankTarget;
    if (!target || !destination) throw new SessionError('paused');

    if (!visible) {
      // Stop the open conversation before letting the inbox receive in the foreground tab.
      await this.command('Page.setWebLifecycleState', { state: 'frozen' });
    }
    if (signal?.aborted) throw new AbortError();
    if (target !== this.target) throw new SessionError('paused');
    await this.devTools.call('Target.activateTarget', { targetId: destination });
    if (visible && target === this.target) {
      await this.command('Page.setWebLifecycleState', { state: 'active' });
    }
  }

  async scrollInbox(position: number, advance = true): Promise<boolean> {
    const result = await this.evaluate(
      `location.origin === 'https://www.instagram.com' && location.pathname.startsWith('/direct/') && (${this.script}).scrollInbox(${position}, ${advance})`,
    );
    return result === true;
  }

  async activateConversation(conversation: Conversation, signal?: AbortSignal): Promise<void> {
    const key = JSON.stringify(conversation.id);
    const expression = `location.origin === 'https://www.instagram.com' && location.pathname.startsWith('/direct/') && (${this.script}).activateConversation(${key})`;
    if ((await this.evaluate(expression)) === true) return;

    if (conversation.scrollPosition !== null && conversation.scrollPosition !== undefined) {
      await this.scrollInbox(conversation.scrollPosition, false);
      for (let i = 0; i < 8; i += 1) {
        await sleep(200, signal);
        if ((await this.evaluate(expression)) === true) return;
      }
    }
    throw new SessionError(
      'unavailable',
      'The conversation list changed. Refresh it and select the conversation again.',
    );
  }

  async scrollHistory(thread: string, offset: number | null = null, step = 0.55): Promise<boolean> {
    const expected = JSON.stringify(thread);
    const position = offset === null ? 'null' : String(offset);
    const result = await this.evaluate(
      `location.origin === 'https://www.instagram.com' && location.pathname.split('/')[3] === ${expected} && (${this.script}).scrollHistory(${position}, ${step})`,
    );
    return result === true;
  }

  async resolveAttachment(
    attachment: MessageAttachment,
    message: Message,
    thread: string,
    signal?: AbortSignal,
  ): Promise<MessageAttachment> {
    if (!attachment.requiresResolution || !this.session) return attachment;
    const activeSession = this.session;
    const messageKey = JSON.stringify(browserLocator(message));
    const attachmentPath = JSON.stringify(urlPath(attachment.thumbnailURL));
    const id = JSON.stringify(attachment.id);
    const expected = JSON.stringify(thread);

    this.resolvingVideo = attachment.kind === 'video';
    this.videoResponseURL = null;

    try {
      const click = `location.origin === 'https://www.instagram.com' && location.pathname.split('/')[3] === ${expected} && (${this.script}).activateAttachment(${messageKey}, ${id}, ${attachmentPath})`;
      let opened = (await this.evaluate(click)) === true;
      if (!opened && message.historyOffset > 0) {
        await this.scrollHistory(thread, message.historyOffset);
        for (let i = 0; i < 6 && !opened; i += 1) {
          await sleep(150, signal);
          opened = (await this.evaluate(click)) === true;
        }
      }
      if (!opened) {
        throw new SessionError('unavailable', 'Could not find the attachment again.');
      }

      for (let i = 0; i < 30; i += 1) {
        await sleep(120, signal);
        const expression =
          attachment.kind === 'reel'
            ? 'location.href'
            : "document.querySelector('video')?.currentSrc || null";
        const value = await this.evaluate(expression);
        const urlStr = typeof value === 'string' ? value : null;
        const resolved =
          attachment.kind === 'reel'
            ? this.verifiedInstagramPost(urlStr)
            : this.verifiedVideo(urlStr) ?? (urlStr !== null ? this.videoResponseURL : null);
        if (resolved) {
          await this.closeAttachmentViewer(activeSession, thread);
          return { ...attachment, sourceURL: resolved, requiresResolution: false };
        }
      }
      throw new SessionError('unavailable', 'Could not get the attachment URL from Instagram.');
    } catch (error) {
      await this.closeAttachmentViewer(activeSession, thread);
      throw error;
    } finally {
      this.resolvingVideo = false;
      this.videoResponseURL = null;
    }
  }

  private async closeAttachmentViewer(session: string, thread: string): Promise<void> {
    if (session !== this.session) return;
    await this.pressEscape().catch(() => {});
    await sleep(100).catch(() => {});
    if (session !== this.session) return;
    const pathname = await this.evaluate('location.pathname').catch(() => null);
    if (typeof pathname === 'string') {
      const segments = pathname.split('/').filter(Boolean);
      if (segments[2] === thread) return;
    }
    await this.command('Page.navigate', {
      url: `${INSTAGRAM_ORIGIN}/direct/t/${thread}/`,
    }).catch(() => {});
  }

  private verifiedInstagramPost(rawUrl: string | null): string | null {
    if (!rawUrl) return null;
    try {
      const parsed = new URL(rawUrl);
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (
        parsed.protocol !== 'https:' ||
        parsed.hostname !== 'www.instagram.com' ||
        segments.length !== 2 ||
        !['p', 'reel', 'reels'].includes(segments[0])
      ) {
        return null;
      }
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString();
    } catch {
      return null;
    }
  }

  private verifiedVideo(rawUrl: string | null): string | null {
    if (!rawUrl) return null;
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname;
      if (
        parsed.protocol !== 'https:' ||
        !['cdninstagram.com', 'fbcdn.net'].some(
          (allowed) => host === allowed || host.endsWith('.' + allowed),
        )
      ) {
        return null;
      }
      if (parsed.search) {
        const filtered = parsed.search
          .slice(1)
          .split('&')
          .filter((part) => !part.startsWith('bytestart=') && !part.startsWith('byteend='));
        parsed.search = filtered.length > 0 ? '?' + filtered.join('&') : '';
      }
      return parsed.toString();
    } catch {
      return null;
    }
  }

  async send(
    message: string,
    thread: string,
    reply?: { reference: MessageReference; original: Message },
    signal?: AbortSignal,
  ): Promise<void> {
    let replyOpened = false;
    try {
      if (reply) {
        const target = JSON.stringify(reply.reference);
        const hovered = await this.hoverMessage(target, reply.original.historyOffset, thread, signal);
        if (!hovered) {
          throw new SessionError('unavailable', 'Could not find the message to reply to.');
        }
        const begin = this.threadExpression(thread, `beginReply(${target})`);
        for (let i = 0; i < 8 && !replyOpened; i += 1) {
          await sleep(100, signal);
          replyOpened = await this.clickPageControl(begin, false, signal);
        }
        if (!replyOpened) {
          throw new SessionError('unavailable', 'Could not open the reply composer in Instagram.');
        }
      }

      const focus = this.threadExpression(thread, `composerReady(${replyOpened}, true)`);
      let ready = (await this.evaluate(focus)) === true;
      for (let i = 0; i < (replyOpened ? 8 : 0) && !ready; i += 1) {
        await sleep(100, signal);
        ready = (await this.evaluate(focus)) === true;
      }
      if (!ready) {
        throw new SessionError(
          'unavailable',
          replyOpened
            ? 'Instagram could not confirm the reply target.'
            : 'The message composer is unavailable.',
        );
      }

      await this.command('Input.insertText', { text: message });
      const canSubmit = this.threadExpression(thread, `composerReady(${replyOpened})`);
      if ((await this.evaluate(canSubmit)) !== true) {
        throw new SessionError(
          'unavailable',
          'The composer changed before the message could be sent.',
        );
      }
      if (signal?.aborted) throw new AbortError();

      await this.command('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
      });
      await this.command('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
      }).catch(() => {});
    } catch (error) {
      if (replyOpened) {
        const cancel = this.threadExpression(thread, `cancelReply(${JSON.stringify(message)})`);
        await this.evaluate(cancel).catch(() => {});
      }
      throw error;
    }
  }

  private async hoverMessage(
    target: string,
    offset: number,
    thread: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const reveal = this.threadExpression(thread, `revealMessage(${target})`);
    let point = (await this.evaluate(reveal)) as Fields | null;
    if (!point && offset > 0) {
      await this.scrollHistory(thread, offset);
      for (let i = 0; i < 8 && !point; i += 1) {
        await sleep(160, signal);
        point = (await this.evaluate(reveal)) as Fields | null;
      }
    }
    if (!point || typeof point.x !== 'number' || typeof point.y !== 'number') return false;
    if (signal?.aborted) throw new AbortError();
    await this.command('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: point.x,
      y: point.y,
    });
    return true;
  }

  private async clickPageControl(
    expression: string,
    secondary = false,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const point = (await this.evaluate(expression)) as Fields | null;
    if (!point || typeof point.x !== 'number' || typeof point.y !== 'number') return false;
    if (signal?.aborted) throw new AbortError();
    const button = secondary ? 'right' : 'left';
    for (const [type, buttons] of [
      ['mousePressed', secondary ? 2 : 1],
      ['mouseReleased', 0],
    ] as const) {
      await this.command('Input.dispatchMouseEvent', {
        type,
        x: point.x,
        y: point.y,
        button,
        buttons,
        clickCount: 1,
      });
    }
    return true;
  }

  async react(
    emoji: string,
    reference: MessageReference,
    message: Message,
    thread: string,
    signal?: AbortSignal,
  ): Promise<MessageReaction[] | null> {
    const target = JSON.stringify(reference);
    const choice = JSON.stringify(emoji);
    const hovered = await this.hoverMessage(target, message.historyOffset, thread, signal);
    if (!hovered) {
      throw new SessionError('unavailable', 'Could not find the message to react to.');
    }

    const open = this.threadExpression(thread, `openReactions(${target})`);
    let opened = false;
    for (let i = 0; i < 6 && !opened; i += 1) {
      await sleep(100, signal);
      opened = await this.clickPageControl(open, false, signal);
    }
    if (!opened) {
      throw new SessionError('unavailable', 'Could not open the Instagram reaction menu.');
    }

    const select = this.threadExpression(thread, `chooseReaction(${target}, ${choice})`);
    const expand = this.threadExpression(thread, `expandReactions(${target})`);
    const searchTerm = EMOJI_UNICODE_NAMES[emoji] ?? emoji;
    const search = this.threadExpression(
      thread,
      `searchReactions(${target}, ${JSON.stringify(searchTerm)})`,
    );

    let expanded = false;
    let searched = false;
    const prevReactionsJSON = JSON.stringify(message.reactions ?? []);

    for (let attempt = 0; attempt < 30; attempt += 1) {
      await sleep(100, signal);
      if (await this.clickPageControl(select, false, signal)) {
        const current = this.threadExpression(thread, `reactionsFor(${target})`);
        for (let check = 0; check < 7; check += 1) {
          await sleep(140, signal);
          const result = await this.evaluate(current);
          if (Array.isArray(result)) {
            const reactions = result as MessageReaction[];
            if (JSON.stringify(reactions) !== prevReactionsJSON) return reactions;
          }
        }
        return null;
      }
      if (attempt >= 2 && !expanded) {
        expanded = await this.clickPageControl(expand, false, signal);
      } else if (expanded && !searched) {
        searched = (await this.evaluate(search)) === true;
      }
    }

    throw new SessionError(
      'unavailable',
      'Could not select the emoji in Instagram’s reaction menu.',
    );
  }

  async messageOptions(
    reference: MessageReference,
    message: Message,
    thread: string,
    signal?: AbortSignal,
  ): Promise<MessageOptions> {
    const target = JSON.stringify(reference);
    await this.closeMessageOptions(thread);
    const hovered = await this.hoverMessage(target, message.historyOffset, thread, signal);
    if (!hovered) {
      throw new SessionError('unavailable', 'Could not find the message to open its menu.');
    }

    const open = this.threadExpression(thread, `openMessageOptions(${target})`);
    let opened = false;
    for (let i = 0; i < 5 && !opened; i += 1) {
      opened = await this.clickPageControl(open, false, signal);
      if (!opened) await sleep(100, signal);
    }

    const optionsExpr = this.threadExpression(thread, 'messageOptions()');
    if (opened) {
      const result = await this.waitForMessageOptions(optionsExpr, null, signal);
      if (result) return result;
    }

    const contextExpr = this.threadExpression(thread, `openMessageOptions(${target}, true)`);
    if (await this.clickPageControl(contextExpr, true, signal)) {
      const result = await this.waitForMessageOptions(optionsExpr, null, signal);
      if (result) return result;
    }

    await this.closeMessageOptions(thread);
    throw new SessionError('unavailable', 'Could not open the Instagram message menu.');
  }

  async chooseMessageOption(
    id: string,
    thread: string,
    signal?: AbortSignal,
  ): Promise<MessageOptions | null> {
    const optionsExpr = this.threadExpression(thread, 'messageOptions()');
    const previous = await this.readMessageOptions(optionsExpr);
    const choiceExpr = this.threadExpression(
      thread,
      `messageOptionControl(${JSON.stringify(id)})`,
    );
    if (!(await this.clickPageControl(choiceExpr, false, signal))) {
      throw new SessionError('unavailable', 'This message option is no longer available.');
    }
    return this.waitForMessageOptions(optionsExpr, previous, signal);
  }

  async updateMessageOptionField(
    id: string,
    value: string,
    thread: string,
    signal?: AbortSignal,
  ): Promise<MessageOptions | null> {
    const optionsExpr = this.threadExpression(thread, 'messageOptions()');
    const focusExpr = this.threadExpression(
      thread,
      `focusMessageOptionField(${JSON.stringify(id)})`,
    );
    if ((await this.evaluate(focusExpr)) !== true) {
      throw new SessionError('unavailable', 'The Instagram input field is unavailable.');
    }
    if (signal?.aborted) throw new AbortError();

    if (value.length === 0) {
      for (const type of ['rawKeyDown', 'keyUp'] as const) {
        await this.command('Input.dispatchKeyEvent', {
          type,
          key: 'Backspace',
          code: 'Backspace',
          windowsVirtualKeyCode: 8,
        });
      }
    } else {
      await this.command('Input.insertText', { text: value });
    }
    await sleep(320, signal);
    return this.readMessageOptions(optionsExpr);
  }

  async closeMessageOptions(thread: string): Promise<void> {
    try {
      const visible = this.threadExpression(thread, 'hasMessageOptions()');
      if ((await this.evaluate(visible)) === true) {
        const close = this.threadExpression(thread, 'messageOptionControl(null, true)');
        const clicked = await this.clickPageControl(close).catch(() => false);
        if (!clicked) await this.pressEscape().catch(() => {});
      }
    } catch {
      // ignore
    }
    try {
      const clear = this.threadExpression(thread, 'clearMessageOptions()');
      await this.evaluate(clear);
    } catch {
      // ignore
    }
  }

  private async readMessageOptions(expression: string): Promise<MessageOptions | null> {
    const value = await this.evaluate(expression);
    if (!value || typeof value !== 'object') return null;
    return value as MessageOptions;
  }

  private async waitForMessageOptions(
    expression: string,
    previous: MessageOptions | null,
    signal?: AbortSignal,
  ): Promise<MessageOptions | null> {
    const prevJson = previous ? JSON.stringify(previous) : null;
    let current: MessageOptions | null = null;
    for (let i = 0; i < 8; i += 1) {
      await sleep(120, signal);
      current = await this.readMessageOptions(expression);
      if (current && JSON.stringify(current) !== prevJson) return current;
    }
    return current;
  }

  async sendMedia(
    filePath: string,
    kind: AttachmentKind,
    thread: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const format = JSON.stringify(kind);
    const before = this.threadExpression(thread, `mediaSendState(undefined, ${format})`);
    const start = (await this.evaluate(before)) as Fields | null;
    let readable = false;
    try {
      fs.accessSync(filePath, fs.constants.R_OK);
      readable = true;
    } catch {
      readable = false;
    }
    if (!start || !readable) {
      throw new SessionError('unavailable', 'Could not open the file to attach.');
    }

    const previous = JSON.stringify(typeof start.tail === 'string' ? start.tail : null);
    const expression = this.threadExpression(thread, `composerMediaInput(${format})`);
    const result = await this.command('Runtime.evaluate', { expression });
    const objectId = ((result.result as Fields | undefined)?.objectId as string | undefined) ?? null;

    if (objectId) {
      if (signal?.aborted) throw new AbortError();
      await this.command('DOM.setFileInputFiles', { files: [filePath], objectId });
      await this.command('Runtime.releaseObject', { objectId }).catch(() => {});
    } else {
      await this.assignMediaWithChooser(filePath, thread, signal);
    }

    const statusExpr = this.threadExpression(thread, `mediaSendState(${previous}, ${format})`);
    const submitExpr = this.threadExpression(thread, `mediaSendState(${previous}, ${format}, true)`);
    let sent = false;
    const iterations = kind === 'video' ? 150 : 50;

    for (let i = 0; i < iterations; i += 1) {
      await sleep(200, signal);
      const res = (await this.evaluate(statusExpr)) as Fields | null;
      const state = res?.state;
      if (state === 'sent') return;
      if (state === 'ready' && !sent) {
        const action = (await this.evaluate(submitExpr)) as Fields | null;
        sent = action?.state === 'ready';
      } else if (state === undefined || state === null) {
        throw new SessionError(
          'unavailable',
          'The conversation changed while attaching the file.',
        );
      }
    }
    throw new SessionError(
      'unavailable',
      'Could not confirm delivery of the attachment. Check the conversation.',
    );
  }

  private async assignMediaWithChooser(
    filePath: string,
    thread: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const activeSession = this.session;
    if (!activeSession) throw new SessionError('paused');
    this.mediaChooserNode = null;
    await this.command('Page.setInterceptFileChooserDialog', { enabled: true });

    try {
      const openExpr = this.threadExpression(thread, 'openMediaInput()');
      if (signal?.aborted) throw new AbortError();
      if ((await this.evaluate(openExpr, true)) !== true) {
        throw new SessionError(
          'unavailable',
          'Could not find Instagram’s photo or video attachment button.',
        );
      }
      for (let i = 0; i < 15; i += 1) {
        await sleep(100, signal);
        if (this.mediaChooserNode !== null) {
          await this.command('DOM.setFileInputFiles', {
            files: [filePath],
            backendNodeId: this.mediaChooserNode,
          });
          return;
        }
      }
      throw new SessionError('unavailable', 'Could not open Instagram’s file picker.');
    } finally {
      this.devTools.post(
        'Page.setInterceptFileChooserDialog',
        { enabled: false },
        activeSession,
      );
      this.mediaChooserNode = null;
    }
  }

  async stickers(
    search: string,
    thread: string,
    signal?: AbortSignal,
  ): Promise<StickerOption[]> {
    const openExpr = this.threadExpression(thread, 'openStickers()');
    const optionsExpr = this.threadExpression(thread, 'stickerOptions()');
    const updateExpr = this.threadExpression(thread, `searchStickers(${JSON.stringify(search)})`);

    let didSearch = false;
    let hadPicker = false;
    let lastOpen = 0;

    for (let i = 0; i < 24; i += 1) {
      await sleep(150, signal);
      const current = await this.evaluate(optionsExpr);
      if (!Array.isArray(current)) {
        if (Date.now() - lastOpen >= 1000 && (await this.evaluate(openExpr)) === true) {
          lastOpen = Date.now();
        }
        didSearch = false;
        continue;
      }
      hadPicker = true;
      if (!didSearch && (search.length > 0 || this.stickerSearchWasSet)) {
        if ((await this.evaluate(updateExpr)) === true) {
          this.stickerSearchWasSet = search.length > 0;
          didSearch = true;
          await sleep(500, signal);
        }
        continue;
      }
      if (current.length > 0) return current as StickerOption[];
    }
    if (hadPicker && (didSearch || search.length === 0)) return [];
    throw new SessionError('unavailable', 'Could not read Instagram’s sticker list.');
  }

  async closeStickers(thread: string): Promise<void> {
    const visible = this.threadExpression(thread, 'stickersVisible()');
    if ((await this.evaluate(visible)) === true) {
      await this.pressEscape();
    }
    this.stickerSearchWasSet = false;
  }

  async sendSticker(
    option: StickerOption,
    thread: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const select = this.threadExpression(thread, `chooseSticker(${JSON.stringify(option.id)})`);
    if (signal?.aborted) throw new AbortError();
    if (!(await this.clickPageControl(select, false, signal))) {
      throw new SessionError(
        'unavailable',
        'The sticker list changed. Select a sticker again.',
      );
    }
  }

  private async pressEscape(): Promise<void> {
    for (const type of ['rawKeyDown', 'keyUp'] as const) {
      await this.command('Input.dispatchKeyEvent', {
        type,
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
      });
    }
  }

  private threadExpression(thread: string, action: string): string {
    const threadPath = JSON.stringify(`/direct/t/${thread}`);
    return `location.origin === 'https://www.instagram.com' && (location.pathname === ${threadPath} || location.pathname === ${threadPath} + '/') ? (${this.script}).${action} : null`;
  }

  private async evaluate(expression: string, userGesture = false): Promise<unknown> {
    const response = await this.command('Runtime.evaluate', {
      expression,
      returnByValue: true,
      userGesture,
    });
    if (response.exceptionDetails !== undefined) {
      throw new SessionError('unavailable', 'Could not read the structure of the DM page.');
    }
    return (response.result as Fields | undefined)?.value;
  }

  private async command(method: string, params: Fields = {}): Promise<Fields> {
    const activeSession = this.session;
    if (!activeSession) throw new SessionError('paused');
    const result = await this.devTools.call(method, params, activeSession);
    if (activeSession !== this.session) throw new SessionError('paused');
    return result;
  }

  private observe(event: Fields): void {
    const eventSession = typeof event.sessionId === 'string' ? event.sessionId : null;
    const method = typeof event.method === 'string' ? event.method : null;
    const params = event.params && typeof event.params === 'object' ? (event.params as Fields) : null;

    if (
      this.notificationSession &&
      eventSession === this.notificationSession &&
      method === 'Fetch.requestPaused' &&
      params &&
      typeof params.requestId === 'string'
    ) {
      this.devTools.post(
        'Fetch.failRequest',
        { requestId: params.requestId, errorReason: 'BlockedByClient' },
        this.notificationSession,
      );
      return;
    }

    if (!this.session || eventSession !== this.session || !params) return;

    if (method === 'Page.fileChooserOpened') {
      this.mediaChooserNode = typeof params.backendNodeId === 'number' ? params.backendNodeId : null;
      return;
    }

    const requestId = typeof params.requestId === 'string' ? params.requestId : null;
    if (!requestId) return;

    switch (method) {
      case 'Network.responseReceived': {
        const response =
          params.response && typeof params.response === 'object'
            ? (params.response as Fields)
            : null;
        if (!response) return;
        const mimeType = typeof response.mimeType === 'string' ? response.mimeType : '';
        const rawUrl = typeof response.url === 'string' ? response.url : null;
        if (this.resolvingVideo && !this.videoResponseURL && mimeType.startsWith('video/')) {
          this.videoResponseURL = this.verifiedVideo(rawUrl);
        }
        if (!rawUrl || !mimeType.includes('json')) return;
        try {
          const parsed = new URL(rawUrl);
          if (
            parsed.hostname === 'www.instagram.com' &&
            parsed.pathname.startsWith('/api/v1/direct_v2/')
          ) {
            this.directResponses.add(requestId);
            this.responsesCount += 1;
          }
        } catch {
          // ignore
        }
        break;
      }
      case 'Network.loadingFinished': {
        if (!this.directResponses.delete(requestId)) return;
        const dataLen = typeof params.encodedDataLength === 'number' ? params.encodedDataLength : 0;
        if (dataLen > 600_000) return;
        const activeSession = this.session;
        void this.parseResponse(requestId, activeSession);
        break;
      }
      case 'Network.loadingFailed': {
        this.directResponses.delete(requestId);
        break;
      }
      case 'Network.webSocketCreated': {
        const rawUrl = typeof params.url === 'string' ? params.url : null;
        if (!rawUrl) return;
        try {
          const host = new URL(rawUrl).hostname;
          if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
            this.websocketIDs.add(requestId);
          }
        } catch {
          // ignore
        }
        break;
      }
      case 'Network.webSocketFrameReceived': {
        if (this.websocketIDs.has(requestId)) {
          this.incomingFramesCount += 1;
        }
        break;
      }
      case 'Network.webSocketClosed': {
        this.websocketIDs.delete(requestId);
        break;
      }
    }
  }

  private async parseResponse(requestId: string, activeSession: string): Promise<void> {
    let result: Fields;
    try {
      result = await this.devTools.call(
        'Network.getResponseBody',
        { requestId },
        activeSession,
      );
    } catch {
      return;
    }
    if (this.session !== activeSession) return;
    const body = typeof result.body === 'string' ? result.body : null;
    if (!body || Buffer.byteLength(body, 'utf8') > 600_000) return;

    let payload: Fields;
    try {
      const text =
        result.base64Encoded === true
          ? Buffer.from(body, 'base64').toString('utf8')
          : body;
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') return;
      payload = parsed as Fields;
    } catch {
      return;
    }

    const inbox = payload.inbox as Fields | undefined;
    const threads: Fields[] = Array.isArray(inbox?.threads)
      ? (inbox.threads as Fields[])
      : payload.thread && typeof payload.thread === 'object'
        ? [payload.thread as Fields]
        : [];

    for (const thread of threads) {
      const threadId = typeof thread.thread_id === 'string' ? thread.thread_id : null;
      const seen =
        thread.last_seen_at && typeof thread.last_seen_at === 'object'
          ? (thread.last_seen_at as Fields)
          : null;
      const users = Array.isArray(thread.users) ? (thread.users as Fields[]) : [];
      if (!threadId || !seen) continue;

      let threadMap = this.readersByThread.get(threadId);
      for (const user of users) {
        const pk =
          typeof user.pk === 'string'
            ? user.pk
            : typeof user.pk === 'number'
              ? String(user.pk)
              : null;
        const username = typeof user.username === 'string' ? user.username : null;
        if (!pk || !username) continue;
        const receipt = seen[pk] as Fields | undefined;
        const itemId = receipt && typeof receipt.item_id === 'string' ? receipt.item_id : null;
        if (!itemId) continue;

        if (!threadMap) {
          threadMap = new Map();
          this.readersByThread.set(threadId, threadMap);
        }
        let readers = threadMap.get(itemId);
        if (!readers) {
          readers = new Set();
          threadMap.set(itemId, readers);
        }
        readers.add(username);
      }
    }
  }
}
