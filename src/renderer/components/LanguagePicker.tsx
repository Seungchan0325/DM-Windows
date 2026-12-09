import React, { useEffect, useState } from 'react';
import type { AppLanguage } from '../../shared/types';
import { resolveLocale, t } from '../../shared/i18n';

interface LanguagePickerProps {
  initialSelection: AppLanguage;
  isFirstLaunch: boolean;
  onApply: (choice: AppLanguage) => void;
  onCancel?: () => void;
}

export const LanguagePicker: React.FC<LanguagePickerProps> = ({
  initialSelection,
  isFirstLaunch,
  onApply,
  onCancel,
}) => {
  const [selection, setSelection] = useState<AppLanguage>(initialSelection);
  const previewLocale = resolveLocale(selection, navigator.language || 'en');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isFirstLaunch && onCancel) {
        onCancel();
      } else if (e.key === 'Enter') {
        onApply(selection);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFirstLaunch, onApply, onCancel, selection]);

  const card = (
    <div className="modal-card language-card" onClick={(e) => e.stopPropagation()}>
      <h2>{t(previewLocale, 'Choose a Language')}</h2>
      <div className="radio-group" role="radiogroup" aria-label={t(previewLocale, 'App Language')}>
        <label className="radio-option">
          <input
            type="radio"
            name="app-language"
            checked={selection === 'system'}
            onChange={() => setSelection('system')}
          />
          <span>{t(previewLocale, 'System Language')}</span>
        </label>
        <label className="radio-option">
          <input
            type="radio"
            name="app-language"
            checked={selection === 'ko'}
            onChange={() => setSelection('ko')}
          />
          <span>한국어</span>
        </label>
        <label className="radio-option">
          <input
            type="radio"
            name="app-language"
            checked={selection === 'en'}
            onChange={() => setSelection('en')}
          />
          <span>English</span>
        </label>
      </div>
      <div className="modal-footer">
        {!isFirstLaunch && onCancel && (
          <button type="button" className="btn-secondary" onClick={onCancel}>
            {t(previewLocale, 'Cancel')}
          </button>
        )}
        <button type="button" className="btn-primary" onClick={() => onApply(selection)}>
          {t(previewLocale, isFirstLaunch ? 'Continue' : 'Save')}
        </button>
      </div>
    </div>
  );

  if (isFirstLaunch) {
    return <div className="language-screen">{card}</div>;
  }

  return (
    <div className="modal-overlay" onClick={onCancel}>
      {card}
    </div>
  );
};
