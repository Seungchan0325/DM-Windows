import React, { useState } from 'react';
import type { MessageAttachment } from '../../shared/types';
import { attachmentKindName, t, type ResolvedLocale } from '../../shared/i18n';
import { AttachmentKindIcon, IconChevronRight } from '../icons';

interface AttachmentCardProps {
  attachment: MessageAttachment;
  locale: ResolvedLocale;
  resolving: boolean;
  disabled: boolean;
  onOpen: () => void;
}

export const AttachmentCard: React.FC<AttachmentCardProps> = ({
  attachment,
  locale,
  resolving,
  disabled,
  onOpen,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const canOpen = attachment.requiresResolution
    ? true
    : attachment.kind === 'reel'
      ? attachment.sourceURL !== null
      : attachment.sourceURL !== null || attachment.thumbnailURL !== null;

  const isSticker = attachment.kind === 'sticker';
  const isStory = attachment.kind === 'story';
  const width = isSticker ? 124 : isStory ? 148 : 220;
  const height = isSticker ? 124 : isStory ? Math.round((width * 16) / 9) : 142;

  const label = attachment.title ?? attachmentKindName(attachment.kind, locale);

  return (
    <button
      type="button"
      className={`attachment-card ${isSticker ? 'sticker' : ''}`}
      disabled={disabled || !canOpen || resolving}
      onClick={onOpen}
      title={
        attachment.kind === 'reel'
          ? t(locale, 'Open in Default Browser')
          : t(locale, 'Open Preview')
      }
      aria-label={label}
    >
      {attachment.thumbnailURL ? (
        <div className="attachment-thumb-wrap" style={{ width, height }}>
          {imgFailed ? (
            <span style={{ color: 'var(--muted)' }}>
              <AttachmentKindIcon kind={attachment.kind} size={22} />
            </span>
          ) : (
            <img
              className={`attachment-thumb ${isSticker || isStory ? 'fit' : ''}`}
              src={attachment.thumbnailURL}
              alt={label}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
            />
          )}
          {attachment.kind !== 'image' && !isSticker && !isStory && (
            <span className="attachment-badge">
              {attachment.kind === 'reel' && <span>{t(locale, 'Reel')}</span>}
              <AttachmentKindIcon kind={attachment.kind} size={11} />
            </span>
          )}
        </div>
      ) : (
        <div className="attachment-fallback">
          <span style={{ color: 'var(--accent)', display: 'inline-flex', width: 22, justifyContent: 'center' }}>
            <AttachmentKindIcon kind={attachment.kind} size={16} />
          </span>
          <span className="attachment-fallback-title">{label}</span>
          {attachment.sourceURL && (
            <span style={{ color: 'var(--muted)', display: 'inline-flex' }}>
              <IconChevronRight size={12} />
            </span>
          )}
        </div>
      )}
      {resolving && (
        <div className="attachment-resolving">
          <span className="spinner lg" />
        </div>
      )}
    </button>
  );
};
