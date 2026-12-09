import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  InboxUIState,
  Message,
  MessageAttachment,
  MessageQuote,
  PickedMediaFile,
} from '../../shared/types';
import { attachmentKindName, t } from '../../shared/i18n';
import { continuesSender, receiptMarker } from '../../shared/messages';
import {
  IconArrowUp,
  IconBackground,
  IconChevronLeft,
  IconFilm,
  IconPaperclip,
  IconPauseCircle,
  IconPhoto,
  IconSmile,
  IconX,
} from '../icons';
import { Avatar } from './Avatar';
import { MessageContextMenu } from './MessageContextMenu';
import { MessageRow } from './MessageRow';
import { ReactionPicker } from './ReactionPicker';
import { StickerPicker } from './StickerPicker';

interface ReplyDraft {
  id: string;
  quote: MessageQuote;
}

interface ConversationPaneProps {
  ui: InboxUIState;
  onOpenAttachmentPreview: (attachment: MessageAttachment) => void;
  onOpenMessageOptions: (message: Message, thread: string) => void;
}

const SKELETON_BUBBLES = [
  { width: 142, lines: 1, wave: 4, outgoing: false, gapTop: 0 },
  { width: 208, lines: 2, wave: 3, outgoing: false, gapTop: 0 },
  { width: 173, lines: 1, wave: 2, outgoing: true, gapTop: 8 },
  { width: 112, lines: 1, wave: 1, outgoing: true, gapTop: 0 },
  { width: 185, lines: 2, wave: 0, outgoing: false, gapTop: 8 },
];

export const ConversationPane: React.FC<ConversationPaneProps> = ({
  ui,
  onOpenAttachmentPreview,
  onOpenMessageOptions,
}) => {
  const locale = ui.resolvedLocale;
  const thread = ui.hasCurrentTranscript ? ui.selectedThread : null;
  const isLoadingConversation =
    ui.state.kind === 'connecting' && ui.selected !== null && !ui.hasCurrentTranscript;

  const [draftsByThread, setDraftsByThread] = useState<Record<string, string>>({});
  const [replyDrafts, setReplyDrafts] = useState<Record<string, ReplyDraft>>({});
  const [mediaDrafts, setMediaDrafts] = useState<Record<string, PickedMediaFile>>({});
  const [stickerAnchor, setStickerAnchor] = useState<DOMRect | null>(null);
  const [reactionTarget, setReactionTarget] = useState<{
    message: Message;
    anchor: { x: number; y: number };
  } | null>(null);
  const [contextTarget, setContextTarget] = useState<{
    message: Message;
    x: number;
    y: number;
  } | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const positionedThreadRef = useRef<string | null>(null);
  const prevFirstIdRef = useRef<string | null>(null);
  const prevLastIdRef = useRef<string | null>(null);
  const prevScrollHeightRef = useRef<number>(0);
  const nearBottomRef = useRef<boolean>(true);
  const historyRequestRef = useRef<{ oldest: string; time: number } | null>(null);

  // Close transient menus on thread change
  useEffect(() => {
    setStickerAnchor(null);
    setReactionTarget(null);
    setContextTarget(null);
    positionedThreadRef.current = null;
    prevFirstIdRef.current = null;
    prevLastIdRef.current = null;
    historyRequestRef.current = null;
    nearBottomRef.current = true;
  }, [thread]);

  const historyReady =
    ui.state.kind === 'ready' &&
    ui.isFocused &&
    ui.canLoadOlder &&
    !ui.loadingOlder &&
    !ui.recoveringLatest &&
    !ui.sending &&
    ui.resolvingAttachmentID === null &&
    ui.reactingMessageID === null;

  const maybeLoadHistory = (isScrolling: boolean) => {
    const el = scrollRef.current;
    if (!el || !thread || positionedThreadRef.current !== thread || !historyReady) return;
    const oldest = ui.messages[0]?.id;
    if (!oldest) return;

    const distance = el.scrollTop;
    if (distance > 420) {
      historyRequestRef.current = null;
    }
    if (distance >= 310) return;

    const now = Date.now();
    const prevReq = historyRequestRef.current;
    if (prevReq && prevReq.oldest === oldest) {
      if (!isScrolling || distance >= 80 || now - prevReq.time <= 2000) return;
    }
    historyRequestRef.current = { oldest, time: now };
    prevScrollHeightRef.current = el.scrollHeight;
    void window.instagramDM.loadOlderMessages();
  };

  // Preserve reading position on prepend & follow new arrivals near bottom
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !thread) return;

    const firstId = ui.messages[0]?.id ?? null;
    const lastId = ui.messages[ui.messages.length - 1]?.id ?? null;

    if (positionedThreadRef.current !== thread) {
      if (ui.messages.length > 0 || ui.snapshot?.threadReady) {
        el.scrollTop = el.scrollHeight;
        positionedThreadRef.current = thread;
        prevFirstIdRef.current = firstId;
        prevLastIdRef.current = lastId;
        prevScrollHeightRef.current = el.scrollHeight;
        nearBottomRef.current = true;
      }
      return;
    }

    // Prepended older messages: keep visual position anchored!
    if (
      prevFirstIdRef.current &&
      firstId &&
      firstId !== prevFirstIdRef.current &&
      ui.historyAnchor === prevFirstIdRef.current
    ) {
      const growth = el.scrollHeight - prevScrollHeightRef.current;
      if (growth > 0) {
        el.scrollTop += growth;
      }
    } else if (lastId && lastId !== prevLastIdRef.current && !ui.loadingOlder) {
      // New message arrived at bottom
      if (nearBottomRef.current) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      }
    }

    prevFirstIdRef.current = firstId;
    prevLastIdRef.current = lastId;
    prevScrollHeightRef.current = el.scrollHeight;
  }, [thread, ui.messages, ui.historyAnchor, ui.loadingOlder, ui.snapshot?.threadReady]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && ui.remoteTyping && nearBottomRef.current && !ui.loadingOlder) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [ui.remoteTyping, ui.loadingOlder]);

  const receipt = useMemo(() => {
    if (!thread) return null;
    return receiptMarker(ui.messages, ui.network.readersByThread[thread] ?? {});
  }, [thread, ui.messages, ui.network.readersByThread]);

  const listAvatar = ui.conversations.find((c) => c.id === ui.selected)?.avatarURL ?? null;
  const openedAvatar =
    ui.selectedThread && ui.selectedThread === ui.snapshot?.thread
      ? ui.snapshot.threadAvatarURL
      : null;

  const handleOpenAttachment = async (attachment: MessageAttachment, message: Message) => {
    const ready = await window.instagramDM.resolveAttachment(attachment, message.id);
    if (!ready) return;
    if (['reel', 'story', 'share', 'file'].includes(ready.kind)) {
      if (ready.sourceURL) {
        await window.instagramDM.openExternal(ready.sourceURL);
      } else if (ready.thumbnailURL) {
        onOpenAttachmentPreview(ready);
      }
    } else {
      onOpenAttachmentPreview(ready);
    }
  };

  const selectReply = (message: Message) => {
    if (!thread) return;
    const author =
      message.author ?? (message.outgoing ? null : t(locale, 'Participant'));
    const excerpt =
      message.body.length > 0
        ? message.body
        : message.attachments[0]
          ? attachmentKindName(message.attachments[0].kind, locale)
          : t(locale, 'Message');
    setReplyDrafts((prev) => ({
      ...prev,
      [thread]: { id: message.id, quote: { author, excerpt } },
    }));
    inputRef.current?.focus();
  };

  const currentText = thread ? draftsByThread[thread] ?? '' : '';
  const currentReply = thread ? replyDrafts[thread] ?? null : null;
  const currentMedia = thread ? mediaDrafts[thread] ?? null : null;

  const submit = async () => {
    if (!thread || !ui.canSend) return;
    if (!currentReply && currentMedia) {
      const ok = await window.instagramDM.sendMedia(
        currentMedia.path,
        currentMedia.kind,
        thread,
      );
      if (ok) {
        setMediaDrafts((prev) => {
          if (prev[thread]?.path !== currentMedia.path) return prev;
          const next = { ...prev };
          delete next[thread];
          return next;
        });
      }
      return;
    }

    if (!currentText.trim()) return;
    const textToSend = currentText;
    const replyToSend = currentReply;
    const ok = await window.instagramDM.send(
      textToSend,
      thread,
      replyToSend?.id ?? null,
      replyToSend?.quote ?? null,
    );
    if (ok) {
      setDraftsByThread((prev) => {
        if (prev[thread] !== textToSend) return prev;
        const next = { ...prev };
        delete next[thread];
        return next;
      });
      if (replyToSend) {
        setReplyDrafts((prev) => {
          if (prev[thread]?.id !== replyToSend.id) return prev;
          const next = { ...prev };
          delete next[thread];
          return next;
        });
      }
    }
  };

  const pickMedia = async () => {
    if (!thread) return;
    const picked = await window.instagramDM.pickMediaFile();
    if (picked) {
      setMediaDrafts((prev) => ({ ...prev, [thread]: picked }));
    }
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottomRef.current = distanceFromBottom < 78;
    prevScrollHeightRef.current = el.scrollHeight;
    maybeLoadHistory(true);
  };

  return (
    <div className="conversation-pane">
      <div className="thread-header">
        <button
          type="button"
          className="icon-btn"
          disabled={ui.state.kind !== 'ready'}
          title={t(locale, 'Back to Inbox')}
          aria-label={t(locale, 'Back to Inbox')}
          onClick={() => void window.instagramDM.selectConversation(null)}
        >
          <IconChevronLeft size={16} />
        </button>
        <Avatar title={ui.title} url={openedAvatar ?? listAvatar} size={34} />
        <div className="thread-title">{ui.title}</div>
        <div className="thread-spacer" />

        {isLoadingConversation ? (
          <div className="loading-pill">
            <span className="spinner" style={{ width: 12, height: 12 }} />
            <span>{t(locale, 'Loading Messages…')}</span>
          </div>
        ) : ui.loadingOlder ? (
          <span
            className="spinner"
            style={{ color: 'var(--muted)' }}
            aria-label={t(locale, 'Loading Earlier Messages…')}
          />
        ) : ui.state.kind === 'paused' || !ui.isFocused ? (
          <div className="paused-badge">
            {ui.state.kind === 'paused' ? (
              <IconPauseCircle size={14} />
            ) : (
              <IconBackground size={14} />
            )}
            <span>
              {t(
                locale,
                ui.state.kind === 'paused'
                  ? 'Connection Paused'
                  : 'Connected in the Background',
              )}
            </span>
          </div>
        ) : null}
      </div>

      <div className="panel-rule-h" />

      <div className="transcript-stage">
        {thread ? (
          <div
            ref={scrollRef}
            className="transcript-scroll"
            onScroll={handleScroll}
          >
            <div className="transcript-inner">
              {ui.messages.map((message, index) => {
                const continues =
                  index > 0 && continuesSender(message, ui.messages[index - 1]);
                return (
                  <MessageRow
                    key={message.id}
                    message={message}
                    showsSender={!continues}
                    isFirst={index === 0}
                    receipt={receipt?.messageID === message.id ? receipt : null}
                    locale={locale}
                    canSend={ui.canSend}
                    resolvingAttachmentID={ui.resolvingAttachmentID}
                    reactingMessageID={ui.reactingMessageID}
                    reactionPickerOpen={reactionTarget?.message.id === message.id}
                    onOpenReactionPicker={(msg, rect) =>
                      setReactionTarget({
                        message: msg,
                        anchor: { x: rect.left + rect.width / 2, y: rect.top },
                      })
                    }
                    onReply={selectReply}
                    onReact={(emoji, msg) => void window.instagramDM.react(emoji, msg.id)}
                    onContextMenu={(msg, x, y) => setContextTarget({ message: msg, x, y })}
                    onOpenAttachment={(att, msg) => void handleOpenAttachment(att, msg)}
                  />
                );
              })}

              {ui.remoteTyping && (
                <div
                  className="typing-indicator"
                  aria-label={t(locale, 'The Other Person Is Typing')}
                >
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                </div>
              )}

              {ui.messages.length === 0 && !ui.remoteTyping && (
                <div className="sidebar-empty" style={{ paddingTop: 30 }}>
                  {t(locale, 'No readable messages on this screen.')}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="transcript-skeleton" aria-hidden="true">
            {SKELETON_BUBBLES.map((b, i) => (
              <div
                key={i}
                className={`skeleton-bubble-row ${b.outgoing ? 'outgoing' : ''}`}
                style={{ marginTop: b.gapTop }}
              >
                <div
                  className={`skeleton-bubble ${b.outgoing ? 'outgoing' : ''}`}
                  style={{ width: b.width, animationDelay: `${b.wave * 55}ms` }}
                >
                  <div className="skeleton-pill" style={{ width: Math.round(b.width * 0.62) }} />
                  {b.lines > 1 && (
                    <div className="skeleton-pill" style={{ width: Math.round(b.width * 0.38) }} />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="panel-rule-h" />

      {thread ? (
        <div className="composer-wrapper">
          {ui.actionError && (
            <div className="composer-error">
              <span>{ui.actionError}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => void window.instagramDM.clearActionError()}
              >
                <IconX size={12} />
              </button>
            </div>
          )}

          {currentReply ? (
            <div className="composer-banner">
              <div className="reply-excerpt">
                <div className="reply-bar" />
                <div className="reply-meta">
                  <div className="reply-author">
                    {currentReply.quote.author ?? t(locale, 'You')}
                  </div>
                  <div className="reply-text">
                    {currentReply.quote.excerpt ?? t(locale, 'Media')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                disabled={ui.sending}
                title={t(locale, 'Cancel Reply')}
                aria-label={t(locale, 'Cancel Reply')}
                onClick={() =>
                  setReplyDrafts((prev) => {
                    const next = { ...prev };
                    delete next[thread];
                    return next;
                  })
                }
              >
                <IconX size={13} />
              </button>
            </div>
          ) : currentMedia ? (
            <div className="composer-banner">
              <div className="media-draft-pill">
                {currentMedia.kind === 'video' ? (
                  <IconFilm size={14} />
                ) : (
                  <IconPhoto size={14} />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {currentMedia.name}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={ui.sending}
                  aria-label={t(locale, 'Remove Attachment')}
                  onClick={() =>
                    setMediaDrafts((prev) => {
                      const next = { ...prev };
                      delete next[thread];
                      return next;
                    })
                  }
                >
                  <IconX size={12} />
                </button>
              </div>
            </div>
          ) : null}

          <div className="composer-bar">
            <button
              type="button"
              className="icon-btn"
              disabled={!ui.canSend || currentReply !== null}
              title={t(locale, 'Attach a Photo or Video')}
              aria-label={t(locale, 'Attach a Photo or Video')}
              onClick={() => void pickMedia()}
            >
              <IconPaperclip size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={!ui.canSend || currentReply !== null}
              title={t(locale, 'Send a Sticker')}
              aria-label={t(locale, 'Send a Sticker')}
              onClick={(e) => {
                if (stickerAnchor) setStickerAnchor(null);
                else setStickerAnchor(e.currentTarget.getBoundingClientRect());
              }}
            >
              <IconSmile size={16} />
            </button>
            <input
              ref={inputRef}
              type="text"
              className="composer-input"
              placeholder={t(locale, 'Write a Message')}
              value={currentText}
              onChange={(e) =>
                setDraftsByThread((prev) => ({ ...prev, [thread]: e.target.value }))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void submit();
                }
              }}
            />
            <button
              type="button"
              className="btn-primary"
              disabled={
                !ui.canSend ||
                (!(currentMedia !== null && currentReply === null) && !currentText.trim())
              }
              onClick={() => void submit()}
            >
              {ui.sending ? (
                <span className="spinner" />
              ) : (
                <>
                  <IconArrowUp size={13} />
                  <span>{t(locale, 'Send')}</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className="composer-skeleton" aria-hidden="true">
          <div className="composer-skeleton-input" />
          <div className="composer-skeleton-btn" />
        </div>
      )}

      {stickerAnchor && thread && (
        <StickerPicker
          thread={thread}
          locale={locale}
          canSend={ui.canSend}
          anchorRect={stickerAnchor}
          onClose={() => setStickerAnchor(null)}
        />
      )}

      {reactionTarget && (
        <ReactionPicker
          locale={locale}
          anchor={reactionTarget.anchor}
          onChoose={(emoji) => {
            const msg = reactionTarget.message;
            setReactionTarget(null);
            void window.instagramDM.react(emoji, msg.id);
          }}
          onClose={() => setReactionTarget(null)}
        />
      )}

      {contextTarget && thread && (
        <MessageContextMenu
          message={contextTarget.message}
          locale={locale}
          canSend={ui.canSend}
          position={{ x: contextTarget.x, y: contextTarget.y }}
          onClose={() => setContextTarget(null)}
          onAddReaction={() =>
            setReactionTarget({
              message: contextTarget.message,
              anchor: { x: contextTarget.x, y: contextTarget.y },
            })
          }
          onReply={() => selectReply(contextTarget.message)}
          onCopy={() => void window.instagramDM.copyText(contextTarget.message.body)}
          onOpenAttachment={(att) => void handleOpenAttachment(att, contextTarget.message)}
          onOpenOptions={() => onOpenMessageOptions(contextTarget.message, thread)}
        />
      )}
    </div>
  );
};
