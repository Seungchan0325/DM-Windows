import React from 'react';
import type { Message, MessageAttachment } from '../../shared/types';
import { attachmentKindName, t, type ResolvedLocale } from '../../shared/i18n';
import { AttachmentKindIcon, IconCopy, IconEllipsis, IconReply, IconSmile } from '../icons';

interface MessageContextMenuProps {
  message: Message;
  locale: ResolvedLocale;
  canSend: boolean;
  position: { x: number; y: number };
  onClose: () => void;
  onAddReaction: () => void;
  onReply: () => void;
  onCopy: () => void;
  onOpenAttachment: (attachment: MessageAttachment) => void;
  onOpenOptions: () => void;
}

export const MessageContextMenu: React.FC<MessageContextMenuProps> = ({
  message,
  locale,
  canSend,
  position,
  onClose,
  onAddReaction,
  onReply,
  onCopy,
  onOpenAttachment,
  onOpenOptions,
}) => {
  const width = 196;
  const estHeight = 160 + message.attachments.length * 32;
  const left = Math.min(Math.max(8, position.x), window.innerWidth - width - 8);
  const top = Math.min(Math.max(46, position.y), window.innerHeight - estHeight - 8);

  return (
    <>
      <div className="popover-backdrop" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div className="popover-card dropdown-menu" style={{ left, top, minWidth: width }}>
        <button
          type="button"
          className="menu-item"
          disabled={!canSend}
          onClick={() => {
            onClose();
            onAddReaction();
          }}
        >
          <span className="menu-item-icon"><IconSmile size={14} /></span>
          <span>{t(locale, 'Add Reaction')}</span>
        </button>
        <button
          type="button"
          className="menu-item"
          disabled={!canSend}
          onClick={() => {
            onClose();
            onReply();
          }}
        >
          <span className="menu-item-icon"><IconReply size={14} /></span>
          <span>{t(locale, 'Reply')}</span>
        </button>
        {message.body.length > 0 && (
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              onClose();
              onCopy();
            }}
          >
            <span className="menu-item-icon"><IconCopy size={14} /></span>
            <span>{t(locale, 'Copy Text')}</span>
          </button>
        )}
        {message.attachments.map((att) => {
          const title = att.title ?? t(locale, 'Open %@', attachmentKindName(att.kind, locale));
          return (
            <button
              key={att.id}
              type="button"
              className="menu-item"
              onClick={() => {
                onClose();
                onOpenAttachment(att);
              }}
            >
              <span className="menu-item-icon"><AttachmentKindIcon kind={att.kind} size={14} /></span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
            </button>
          );
        })}
        <div className="menu-sep" />
        <button
          type="button"
          className="menu-item"
          disabled={!canSend}
          onClick={() => {
            onClose();
            onOpenOptions();
          }}
        >
          <span className="menu-item-icon"><IconEllipsis size={14} /></span>
          <span>{t(locale, 'Instagram Options…')}</span>
        </button>
      </div>
    </>
  );
};
