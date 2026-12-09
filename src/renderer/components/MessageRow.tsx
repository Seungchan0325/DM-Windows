import React from 'react';
import type { Message, MessageAttachment, ReceiptMarker } from '../../shared/types';
import { t, type ResolvedLocale } from '../../shared/i18n';
import { IconCheck, IconCircle, IconReply, IconSmile } from '../icons';
import { AttachmentCard } from './AttachmentCard';
import { Avatar } from './Avatar';

interface MessageRowProps {
  message: Message;
  showsSender: boolean;
  isFirst: boolean;
  receipt: ReceiptMarker | null;
  locale: ResolvedLocale;
  canSend: boolean;
  resolvingAttachmentID: string | null;
  reactingMessageID: string | null;
  reactionPickerOpen: boolean;
  onOpenReactionPicker: (message: Message, rect: DOMRect) => void;
  onReply: (message: Message) => void;
  onReact: (emoji: string, message: Message) => void;
  onContextMenu: (message: Message, x: number, y: number) => void;
  onOpenAttachment: (attachment: MessageAttachment, message: Message) => void;
}

export const MessageRow: React.FC<MessageRowProps> = ({
  message,
  showsSender,
  isFirst,
  receipt,
  locale,
  canSend,
  resolvingAttachmentID,
  reactingMessageID,
  reactionPickerOpen,
  onOpenReactionPicker,
  onReply,
  onReact,
  onContextMenu,
  onOpenAttachment,
}) => {
  const sender =
    message.author ?? t(locale, message.outgoing ? 'You' : 'Participant');
  const stickerOnly =
    message.body.length === 0 &&
    message.attachments.length > 0 &&
    message.attachments.every((a) => a.kind === 'sticker');
  const isPending = message.delivery != null;
  const reactions = message.reactions ?? [];

  const receiptTooltip = receipt
    ? receipt.read
      ? receipt.readers.length === 0
        ? t(locale, 'Read')
        : t(locale, 'Read by %@', receipt.readers.join(', '))
      : t(locale, 'Sent')
    : '';

  const actions = !isPending && (
    <div
      className={`message-actions ${
        reactionPickerOpen || reactingMessageID === message.id ? 'visible' : ''
      }`}
    >
      <button
        type="button"
        className="message-action-btn"
        disabled={!canSend}
        title={t(locale, 'Add Reaction')}
        aria-label={t(locale, 'Add Reaction')}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          onOpenReactionPicker(message, rect);
        }}
      >
        {reactingMessageID === message.id ? (
          <span className="spinner" style={{ width: 11, height: 11 }} />
        ) : (
          <IconSmile size={14} />
        )}
      </button>
      <button
        type="button"
        className="message-action-btn"
        disabled={!canSend}
        title={t(locale, 'Reply')}
        aria-label={t(locale, 'Reply')}
        onClick={() => onReply(message)}
      >
        <IconReply size={13} />
      </button>
    </div>
  );

  return (
    <div
      data-message-id={message.id}
      className={`message-row ${message.outgoing ? 'outgoing' : 'incoming'} ${
        isFirst ? '' : showsSender ? 'new-sender' : 'same-sender'
      }`}
    >
      {!message.outgoing &&
        (showsSender ? (
          <Avatar title={sender} url={message.avatarURL} size={30} />
        ) : (
          <div className="avatar-spacer" />
        ))}

      <div className={`message-col ${message.outgoing ? 'outgoing' : 'incoming'}`}>
        {showsSender && <div className="message-sender">{sender}</div>}

        <div
          className="message-line"
          onContextMenu={(e) => {
            if (isPending) return;
            e.preventDefault();
            onContextMenu(message, e.clientX, e.clientY);
          }}
        >
          {message.outgoing && (
            <>
              {actions}
              <div className="receipt-slot">
                {receipt && (
                  <span
                    className={`receipt-icon ${receipt.read ? 'read' : 'sent'}`}
                    title={receiptTooltip}
                    aria-label={receiptTooltip}
                  >
                    {receipt.read ? <IconCheck size={11} /> : <IconCircle size={10} />}
                  </span>
                )}
              </div>
            </>
          )}

          <div
            className={`message-bubble ${message.outgoing ? 'outgoing' : ''} ${
              stickerOnly ? 'sticker-only' : ''
            } ${isPending ? 'pending' : ''}`}
          >
            {message.quote && (
              <div className="reply-excerpt">
                <div className="reply-bar" />
                <div className="reply-meta">
                  <div className="reply-author">
                    {message.quote.author ?? t(locale, 'You')}
                  </div>
                  <div className="reply-text">
                    {message.quote.excerpt ?? t(locale, 'Media')}
                  </div>
                </div>
              </div>
            )}

            {message.attachments.map((att) => (
              <AttachmentCard
                key={att.id}
                attachment={att}
                locale={locale}
                resolving={resolvingAttachmentID === `${message.id}:${att.id}`}
                disabled={isPending}
                onOpen={() => onOpenAttachment(att, message)}
              />
            ))}

            {message.body.length > 0 && (
              <div className="message-body">{message.body}</div>
            )}
          </div>

          {!message.outgoing && actions}
        </div>

        {reactions.length > 0 && (
          <div className="reaction-badges">
            {reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                className={`reaction-pill ${reaction.own ? 'own' : ''}`}
                disabled={!canSend}
                aria-label={
                  reaction.own
                    ? t(locale, 'Remove %@ Reaction', reaction.emoji)
                    : t(locale, 'Add %@ Reaction', reaction.emoji)
                }
                onClick={() => onReact(reaction.emoji, message)}
              >
                <span>{reaction.emoji}</span>
                {reaction.count != null && reaction.count > 1 && (
                  <span className="reaction-count">{reaction.count}</span>
                )}
              </button>
            ))}
          </div>
        )}

        {message.delivery === 'unconfirmed' && (
          <div className="delivery-unconfirmed">
            {t(locale, 'Delivery Unconfirmed')}
          </div>
        )}
      </div>

      {message.outgoing &&
        (showsSender ? (
          <Avatar title={sender} url={message.avatarURL} size={30} />
        ) : (
          <div className="avatar-spacer" />
        ))}
    </div>
  );
};
