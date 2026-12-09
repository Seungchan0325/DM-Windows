import React, { useEffect, useState } from 'react';
import type { Message, MessageOption, MessageOptionField, MessageOptions } from '../../shared/types';
import { t, type ResolvedLocale } from '../../shared/i18n';
import { IconChevronRight } from '../icons';

interface MessageOptionsModalProps {
  message: Message;
  thread: string;
  locale: ResolvedLocale;
  onClose: () => void;
}

const HANDLED_IN_MENU =
  /^(?:reply(?: to (?:this |the )?message)?|react(?: to (?:this |the )?message)?|답장(?:하기| 보내기)?|반응(?: 추가|하기)?)$/i;

export const MessageOptionsModal: React.FC<MessageOptionsModalProps> = ({
  message,
  thread,
  locale,
  onClose,
}) => {
  const [panel, setPanel] = useState<MessageOptions | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<MessageOption | null>(null);

  const applyPanel = (next: MessageOptions, prev: MessageOptions | null) => {
    const prevMap = new Map((prev?.fields ?? []).map((f) => [f.id, f.value]));
    setValues((current) => {
      const merged: Record<string, string> = {};
      for (const field of next.fields) {
        const local = current[field.id];
        if (local !== undefined && prevMap.get(field.id) !== local && field.value !== local) {
          merged[field.id] = local;
        } else {
          merged[field.id] = field.value;
        }
      }
      return merged;
    });
    setPanel(next);
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const result = await window.instagramDM.openMessageOptions(message.id, thread);
        if (active) applyPanel(result, null);
      } catch (err) {
        if (active) setFailure(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setEditing(false);
      }
    })();

    return () => {
      active = false;
      void window.instagramDM.closeMessageOptions(thread);
    };
  }, [message.id, thread]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmation) setConfirmation(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmation, onClose]);

  const displayLabel = (opt: MessageOption) =>
    opt.savesEdit ? t(locale, 'Save') : opt.label;

  const fieldLabel = (field: MessageOptionField) =>
    field.label ?? t(locale, field.isSearch ? 'Search' : 'Input');

  const updateField = async (field: MessageOptionField) => {
    const val = values[field.id];
    if (editing || val === undefined || val === field.value) return;
    setEditing(true);
    setFailure(null);
    try {
      const updated = await window.instagramDM.updateMessageOptionField(field.id, val, thread);
      if (updated) applyPanel(updated, panel);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : String(err));
    } finally {
      setEditing(false);
    }
  };

  const chooseOption = async (option: MessageOption) => {
    if (editing) return;
    setEditing(true);
    setFailure(null);
    try {
      let currentPanel = panel;
      for (const field of currentPanel?.fields ?? []) {
        const val = values[field.id];
        if (val === undefined || val === field.value) continue;
        const updated = await window.instagramDM.updateMessageOptionField(field.id, val, thread);
        if (updated) {
          applyPanel(updated, currentPanel);
          currentPanel = updated;
        }
      }
      const next = await window.instagramDM.chooseMessageOption(option.id, thread);
      if (next) {
        applyPanel(next, currentPanel);
      } else {
        onClose();
      }
    } catch (err) {
      setFailure(err instanceof Error ? err.message : String(err));
    } finally {
      setEditing(false);
    }
  };

  const title =
    panel?.title ??
    t(locale, panel?.editingMessage ? 'Edit Message' : 'Message Options');
  const additionalOptions = (panel?.options ?? []).filter((o) => !HANDLED_IN_MENU.test(o.label));

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-card options-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={title}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <strong style={{ fontSize: 14 }}>{title}</strong>
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t(locale, 'Close')}
          </button>
        </div>

        {failure && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{failure}</div>}

        {panel ? (
          <div className="options-list">
            {panel.fields.map((field) => {
              const draft = values[field.id] ?? field.value;
              return (
                <div key={field.id} className="option-field-row">
                  {field.multiline ? (
                    <textarea
                      className="option-field-input"
                      rows={2}
                      placeholder={fieldLabel(field)}
                      value={draft}
                      disabled={editing}
                      onChange={(e) =>
                        setValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                      }
                    />
                  ) : (
                    <input
                      className="option-field-input"
                      type="text"
                      placeholder={fieldLabel(field)}
                      value={draft}
                      disabled={editing}
                      onChange={(e) =>
                        setValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void updateField(field);
                      }}
                    />
                  )}
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={editing || draft === field.value}
                    onClick={() => void updateField(field)}
                  >
                    {t(locale, 'Apply')}
                  </button>
                </div>
              );
            })}

            {additionalOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`option-btn ${option.destructive ? 'destructive' : ''}`}
                disabled={editing}
                onClick={() => {
                  if (option.destructive) setConfirmation(option);
                  else void chooseOption(option);
                }}
              >
                <span>{displayLabel(option)}</span>
                <IconChevronRight size={13} />
              </button>
            ))}

            {additionalOptions.length === 0 && panel.fields.length === 0 && (
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {t(locale, 'No additional options to display.')}
              </div>
            )}
          </div>
        ) : (
          editing && (
            <div style={{ padding: '12px 0', display: 'flex', justifyContent: 'center' }}>
              <span className="spinner" />
            </div>
          )
        )}

        {confirmation && (
          <div className="modal-overlay" onClick={() => setConfirmation(null)}>
            <div
              className="modal-card"
              style={{ width: 320, padding: 20, gap: 14 }}
              onClick={(e) => e.stopPropagation()}
            >
              <strong style={{ fontSize: 14 }}>{t(locale, 'Confirm Message Option')}</strong>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)' }}>
                {t(locale, 'Run “%@” in Instagram?', displayLabel(confirmation))}
              </p>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setConfirmation(null)}
                >
                  {t(locale, 'Cancel')}
                </button>
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => {
                    const target = confirmation;
                    setConfirmation(null);
                    void chooseOption(target);
                  }}
                >
                  {displayLabel(confirmation)}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
