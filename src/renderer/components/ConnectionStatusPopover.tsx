import React from 'react';
import type { InboxUIState } from '../../shared/types';
import { t } from '../../shared/i18n';

interface ConnectionStatusPopoverProps {
  ui: InboxUIState;
  statusText: string;
  anchorRect: DOMRect;
  onClose: () => void;
  onLogin: () => void;
}

export const ConnectionStatusPopover: React.FC<ConnectionStatusPopoverProps> = ({
  ui,
  statusText,
  anchorRect,
  onClose,
  onLogin,
}) => {
  const locale = ui.resolvedLocale;
  const formatter = new Intl.NumberFormat(locale === 'ko' ? 'ko-KR' : 'en-US');

  const notificationText =
    ui.notificationsAllowed === null
      ? t(locale, 'Checking…')
      : ui.notificationsAllowed
        ? t(locale, 'On')
        : t(locale, 'Not Supported');

  const top = anchorRect.bottom + 8;
  const right = Math.max(12, window.innerWidth - anchorRect.right);

  return (
    <>
      <div className="popover-backdrop" onClick={onClose} />
      <div
        className="popover-card status-popover"
        style={{ top, right }}
        role="dialog"
        aria-label={t(locale, 'Connection Status')}
      >
        <h3>{t(locale, 'Connection Status')}</h3>
        <p className="status-popover-sub">{statusText}</p>
        <div className="status-kv">
          <span className="status-kv-label">{t(locale, 'Windows Notifications')}</span>
          <span className="status-kv-value">{notificationText}</span>
        </div>
        <div className="status-kv">
          <span className="status-kv-label">{t(locale, 'DM Responses')}</span>
          <span className="status-kv-value">{formatter.format(ui.network.responses)}</span>
        </div>
        <div className="status-kv">
          <span className="status-kv-label">{t(locale, 'WebSocket Frames Received')}</span>
          <span className="status-kv-value">{formatter.format(ui.network.incomingFrames)}</span>
        </div>
        <button
          type="button"
          className="btn-secondary"
          disabled={ui.state.kind === 'needsBrowser' || ui.state.kind === 'authenticating'}
          onClick={() => {
            onClose();
            onLogin();
          }}
        >
          {t(locale, 'Log In to Instagram')}
        </button>
      </div>
    </>
  );
};
