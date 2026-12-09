import React, { useEffect, useState } from 'react';
import type { StickerOption } from '../../shared/types';
import { t, type ResolvedLocale } from '../../shared/i18n';

interface StickerPickerProps {
  thread: string;
  locale: ResolvedLocale;
  canSend: boolean;
  anchorRect: DOMRect;
  onClose: () => void;
}

export const StickerPicker: React.FC<StickerPickerProps> = ({
  thread,
  locale,
  canSend,
  anchorRect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<StickerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const results = await window.instagramDM.stickers(query, thread);
          if (!cancelled) {
            setOptions(results);
            setLoading(false);
          }
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : String(err));
            setLoading(false);
          }
        }
      })();
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, thread]);

  useEffect(() => {
    return () => {
      void window.instagramDM.closeStickers(thread);
    };
  }, [thread]);

  const left = Math.min(Math.max(12, anchorRect.left), window.innerWidth - 300);
  const bottom = Math.max(12, window.innerHeight - anchorRect.top + 8);

  return (
    <>
      <div className="popover-backdrop" onClick={onClose} />
      <div className="popover-card sticker-picker" style={{ left, bottom }}>
        <input
          type="text"
          className="composer-input"
          placeholder={t(locale, 'Search Stickers')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
        {loading ? (
          <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <span className="spinner" />
          </div>
        ) : error ? (
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{error}</div>
        ) : options.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            {t(locale, query ? 'No search results' : 'Enter a search to find stickers.')}
          </div>
        ) : (
          <div className="sticker-grid">
            {options.map((option) => {
              const title = option.title ?? t(locale, 'Sticker');
              return (
                <button
                  key={option.id}
                  type="button"
                  className="sticker-tile"
                  disabled={!canSend}
                  title={title}
                  aria-label={t(locale, 'Send %@', title)}
                  onClick={() => {
                    void window.instagramDM.sendSticker(option, thread).then((ok) => {
                      if (ok) onClose();
                    });
                  }}
                >
                  <img src={option.thumbnailURL} alt={title} referrerPolicy="no-referrer" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
};
