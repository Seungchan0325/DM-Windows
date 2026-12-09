import React, { useState } from 'react';
import { DEFAULT_REACTION_CHOICES } from '../../shared/types';
import { t, type ResolvedLocale } from '../../shared/i18n';
import { IconMinus, IconPlus } from '../icons';

const EXTRA_EMOJIS = [
  '🥰', '😍', '🤩', '😘', '🤣', '😊', '🙃',
  '😉', '🤭', '🤔', '😎', '🤯', '😱', '🥹',
  '😭', '😅', '😬', '🤨', '😴', '🙄', '😤',
  '🔥', '✨', '🎉', '💯', '💖', '💙', '💚',
  '👀', '👏', '🙌', '🙏', '👋', '✌️', '🫶',
  '🤝', '💪', '👌', '✋', '👎', '✅',
];

interface ReactionPickerProps {
  locale: ResolvedLocale;
  anchor: { x: number; y: number };
  onChoose: (emoji: string) => void;
  onClose: () => void;
}

export const ReactionPicker: React.FC<ReactionPickerProps> = ({
  locale,
  anchor,
  onChoose,
  onClose,
}) => {
  const [expanded, setExpanded] = useState(false);

  const width = 228;
  const height = expanded ? 238 : 48;
  const left = Math.min(Math.max(10, anchor.x - width / 2), window.innerWidth - width - 10);
  const top =
    anchor.y - height - 8 > 48
      ? anchor.y - height - 8
      : Math.min(anchor.y + 8, window.innerHeight - height - 10);

  const toggleLabel = expanded ? t(locale, 'Show Fewer Emoji') : t(locale, 'Show More Emoji');

  return (
    <>
      <div className="popover-backdrop" onClick={onClose} />
      <div className="popover-card reaction-picker" style={{ left, top }}>
        <div className="reaction-row">
          {DEFAULT_REACTION_CHOICES.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="emoji-btn"
              aria-label={t(locale, '%@ Reaction', emoji)}
              onClick={() => onChoose(emoji)}
            >
              {emoji}
            </button>
          ))}
          <button
            type="button"
            className="emoji-toggle-btn"
            title={toggleLabel}
            aria-label={toggleLabel}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? <IconMinus size={12} /> : <IconPlus size={12} />}
          </button>
        </div>
        {expanded && (
          <>
            <div className="panel-rule-h" />
            <div className="reaction-extra-grid">
              {EXTRA_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="emoji-btn"
                  aria-label={t(locale, '%@ Reaction', emoji)}
                  onClick={() => onChoose(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
};
