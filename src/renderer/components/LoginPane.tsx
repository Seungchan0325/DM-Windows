import React, { useEffect, useRef } from 'react';
import type { InboxUIState } from '../../shared/types';
import { t } from '../../shared/i18n';
import { IconLock } from '../icons';

interface LoginPaneProps {
  ui: InboxUIState;
  coveredByOverlay: boolean;
}

export const LoginPane: React.FC<LoginPaneProps> = ({ ui, coveredByOverlay }) => {
  const locale = ui.resolvedLocale;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const error = ui.loginView.pageError ?? ui.actionError;

  useEffect(() => {
    const el = hostRef.current;
    if (!el || ui.showingChromiumLogin || coveredByOverlay) {
      void window.instagramDM.setLoginViewBounds(null);
      return;
    }

    const sync = () => {
      const rect = el.getBoundingClientRect();
      void window.instagramDM.setLoginViewBounds({
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
      });
    };

    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    window.addEventListener('resize', sync);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', sync);
      void window.instagramDM.setLoginViewBounds(null);
    };
  }, [ui.showingChromiumLogin, coveredByOverlay, error]);

  return (
    <div className="login-pane">
      <div className="login-header">
        <span style={{ color: 'var(--muted)', display: 'inline-flex' }}>
          <IconLock size={16} />
        </span>
        <div className="login-header-info">
          <div className="login-header-title">{t(locale, 'Log In to Instagram')}</div>
          <div className="login-header-host">{ui.loginView.website}</div>
        </div>
        <div className="thread-spacer" />
        {ui.importingSession && <span className="spinner" />}
        <button
          type="button"
          className="btn-secondary"
          disabled={ui.importingSession || ui.showingChromiumLogin}
          onClick={() => void window.instagramDM.beginChromiumLogin()}
        >
          {t(locale, 'Use a Passkey…')}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={ui.importingSession}
          onClick={() => void window.instagramDM.cancelLogin()}
        >
          {t(locale, 'Cancel')}
        </button>
      </div>
      <div className="panel-rule-h" />

      {error && (
        <>
          <div className="login-error-bar">
            <span>{error}</span>
            <button
              type="button"
              className="btn-secondary"
              disabled={ui.importingSession}
              onClick={() => void window.instagramDM.reloadLoginPage()}
            >
              {t(locale, 'Reload Page')}
            </button>
          </div>
          <div className="panel-rule-h" />
        </>
      )}

      {ui.showingChromiumLogin ? (
        <div className="login-webview-host" style={{ flexDirection: 'column', gap: 12 }}>
          <span className="spinner lg" />
          <span>{t(locale, 'Complete sign-in in the Chromium window.')}</span>
        </div>
      ) : (
        <div ref={hostRef} className="login-webview-host" />
      )}
    </div>
  );
};
