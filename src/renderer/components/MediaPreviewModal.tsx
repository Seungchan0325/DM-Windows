import React, { useEffect, useState } from 'react';
import type { MessageAttachment } from '../../shared/types';
import { attachmentKindName, t, type ResolvedLocale } from '../../shared/i18n';

interface MediaPreviewModalProps {
  attachment: MessageAttachment;
  locale: ResolvedLocale;
  onClose: () => void;
}

export const MediaPreviewModal: React.FC<MediaPreviewModalProps> = ({
  attachment,
  locale,
  onClose,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const title = attachment.title ?? attachmentKindName(attachment.kind, locale);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-card media-preview-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={title}
      >
        <div className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t(locale, 'Close')}
          </button>
        </div>
        <div className="panel-rule-h" />
        <div className="media-preview-body">
          {failed ? (
            <span style={{ color: 'var(--muted)' }}>
              {attachment.kind === 'video' || attachment.kind === 'audio'
                ? t(locale, 'Unable to Play.')
                : t(locale, 'Could Not Load the Preview.')}
            </span>
          ) : attachment.kind === 'video' && attachment.sourceURL ? (
            <video
              src={attachment.sourceURL}
              controls
              autoPlay
              playsInline
              onError={() => setFailed(true)}
            />
          ) : attachment.kind === 'audio' && attachment.sourceURL ? (
            <audio
              src={attachment.sourceURL}
              controls
              autoPlay
              onError={() => setFailed(true)}
            />
          ) : attachment.thumbnailURL || attachment.sourceURL ? (
            <img
              src={attachment.sourceURL ?? attachment.thumbnailURL ?? ''}
              alt={title}
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
            />
          ) : (
            <span style={{ color: 'var(--muted)' }}>
              {t(locale, 'Could Not Load the Preview.')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
