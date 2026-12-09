import React, { useEffect, useRef, useState } from 'react';
import type { InboxUIState, Message, MessageAttachment } from '../shared/types';
import { t, type ResolvedLocale } from '../shared/i18n';
import {
  IconAlert,
  IconApp,
  IconChat,
  IconMenu,
  IconPauseCircle,
  IconRefresh,
  IconUser,
  IconWaveform,
} from './icons';
import { ConnectionScreen } from './components/ConnectionScreen';
import { ConnectionStatusPopover } from './components/ConnectionStatusPopover';
import { ConversationPane } from './components/ConversationPane';
import { LanguagePicker } from './components/LanguagePicker';
import { LoginPane } from './components/LoginPane';
import { MediaPreviewModal } from './components/MediaPreviewModal';
import { MessageOptionsModal } from './components/MessageOptionsModal';
import { Sidebar } from './components/Sidebar';

function statusLabel(ui: InboxUIState, locale: ResolvedLocale): string {
  switch (ui.state.kind) {
    case 'needsBrowser':
      return t(locale, 'Chromium Required');
    case 'connecting':
      return t(locale, 'Connecting…');
    case 'loginRequired':
      return t(locale, 'Login Required');
    case 'authenticating':
      return t(locale, 'Logging In…');
    case 'paused':
      return t(locale, 'Paused');
    case 'ready':
      return t(locale, ui.isFocused ? 'Connected' : 'Connected in the Background');
    case 'failed':
      return t(locale, 'Connection Error');
  }
}

export const App: React.FC = () => {
  const [ui, setUi] = useState<InboxUIState | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(266);
  const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null);
  const [statusAnchor, setStatusAnchor] = useState<DOMRect | null>(null);
  const [showingLanguage, setShowingLanguage] = useState(false);
  const [openedAttachment, setOpenedAttachment] = useState<MessageAttachment | null>(null);
  const [optionsRequest, setOptionsRequest] = useState<{
    message: Message;
    thread: string;
  } | null>(null);

  const draggingRef = useRef(false);

  useEffect(() => {
    void window.instagramDM.getState().then(setUi);
    return window.instagramDM.onStateChange(setUi);
  }, []);

  // Global Ctrl+R / F5 refresh shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey && e.key.toLowerCase() === 'r') || e.key === 'F5') {
        e.preventDefault();
        if (ui?.language != null) {
          void window.instagramDM.reload();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ui?.language]);

  // Sidebar resize drag
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      setSidebarWidth(Math.min(310, Math.max(228, e.clientX)));
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  if (!ui) return null;

  const locale = ui.resolvedLocale;
  const isConnectingOnLaunch = ui.state.kind === 'connecting' && ui.openingInbox;
  const isLoadingConversation =
    ui.state.kind === 'connecting' && ui.selected !== null && !ui.hasCurrentTranscript;
  const showConversation =
    isLoadingConversation ||
    ((ui.state.kind === 'ready' ||
      ui.state.kind === 'paused' ||
      ui.state.kind === 'connecting') &&
      ui.hasCurrentTranscript);

  const coveredByOverlay =
    menuAnchor !== null ||
    statusAnchor !== null ||
    showingLanguage ||
    openedAttachment !== null ||
    optionsRequest !== null;

  const statusText = statusLabel(ui, locale);

  if (ui.language === null) {
    return (
      <div className="app-shell">
        <div className="window-header">
          <div className="header-left">
            <span className="app-title">InstagramDM</span>
          </div>
        </div>
        <div className="panel-rule-h" />
        <LanguagePicker
          initialSelection="system"
          isFirstLaunch={true}
          onApply={(choice) => void window.instagramDM.setLanguage(choice)}
        />
      </div>
    );
  }

  const renderPlaceholder = () => {
    let icon: React.ReactNode;
    let heading: string;
    let subtitle: string;

    switch (ui.state.kind) {
      case 'needsBrowser':
        icon = <IconApp size={30} />;
        heading = t(locale, 'Connect Chromium');
        subtitle = t(locale, 'Choose an installed Chromium, Chrome, or Edge app.');
        break;
      case 'loginRequired':
        icon = <IconUser size={30} />;
        heading = t(locale, 'Log In to Instagram');
        subtitle = t(locale, 'Complete sign-in and any additional verification in InstagramDM.');
        break;
      case 'paused':
        icon = <IconPauseCircle size={30} />;
        heading = t(locale, 'Connection Paused');
        subtitle = t(locale, 'Conversations will reload when you return to InstagramDM.');
        break;
      case 'connecting':
        icon = <IconRefresh size={30} />;
        heading = t(locale, 'Loading Conversations…');
        subtitle = '';
        break;
      case 'ready':
        icon = <IconChat size={30} />;
        heading = t(locale, 'Select a Conversation');
        subtitle = t(locale, 'Choose a conversation from your inbox.');
        break;
      case 'failed':
        icon = <IconAlert size={30} />;
        heading = t(locale, 'Connection Error');
        subtitle = ui.state.message;
        break;
      default:
        icon = <IconUser size={30} />;
        heading = t(locale, 'Log In to Instagram');
        subtitle = '';
    }

    return (
      <div className="placeholder-view">
        <div className="placeholder-icon">{icon}</div>
        <h2 className="placeholder-title">{heading}</h2>
        {subtitle && <p className="placeholder-subtitle">{subtitle}</p>}
        {ui.state.kind === 'needsBrowser' && (
          <button
            type="button"
            className="btn-primary"
            onClick={() => void window.instagramDM.chooseBrowser()}
          >
            {t(locale, 'Choose Chromium…')}
          </button>
        )}
        {ui.state.kind === 'loginRequired' && (
          <button
            type="button"
            className="btn-primary"
            onClick={() => void window.instagramDM.login()}
          >
            {t(locale, 'Log In to Instagram')}
          </button>
        )}
        {ui.state.kind === 'failed' && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void window.instagramDM.reload()}
          >
            {t(locale, 'Reconnect')}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="app-shell">
      <header className="window-header">
        <div className="header-left">
          <button
            type="button"
            className={`header-icon-btn ${menuAnchor ? 'active' : ''}`}
            title={t(locale, 'Menu')}
            aria-label={t(locale, 'Menu')}
            onClick={(e) => {
              setStatusAnchor(null);
              if (menuAnchor) setMenuAnchor(null);
              else setMenuAnchor(e.currentTarget.getBoundingClientRect());
            }}
          >
            <IconMenu size={14} />
          </button>
          <span className="app-title">InstagramDM</span>
        </div>

        <div className="header-right">
          {!isConnectingOnLaunch && (
            <button
              type="button"
              className={`header-icon-btn ${statusAnchor ? 'active' : ''}`}
              title={t(locale, 'Connection Status')}
              aria-label={t(locale, 'Connection Status')}
              onClick={(e) => {
                setMenuAnchor(null);
                if (statusAnchor) setStatusAnchor(null);
                else setStatusAnchor(e.currentTarget.getBoundingClientRect());
              }}
            >
              <IconWaveform size={14} />
            </button>
          )}
        </div>
      </header>

      {isConnectingOnLaunch ? (
        <ConnectionScreen locale={locale} />
      ) : (
        <>
          <div className="panel-rule-h" />
          <div className="split-view">
            <Sidebar ui={ui} width={sidebarWidth} statusText={statusText} />
            <div
              className="split-divider"
              onMouseDown={() => {
                draggingRef.current = true;
              }}
            />
            <main className="detail-pane">
              {ui.state.kind === 'authenticating' ? (
                <LoginPane ui={ui} coveredByOverlay={coveredByOverlay} />
              ) : showConversation ? (
                <ConversationPane
                  key={ui.selected ?? 'none'}
                  ui={ui}
                  onOpenAttachmentPreview={setOpenedAttachment}
                  onOpenMessageOptions={(message, thread) =>
                    setOptionsRequest({ message, thread })
                  }
                />
              ) : (
                renderPlaceholder()
              )}
            </main>
          </div>
        </>
      )}

      {menuAnchor && (
        <>
          <div className="popover-backdrop" onClick={() => setMenuAnchor(null)} />
          <div
            className="popover-card dropdown-menu"
            style={{ top: menuAnchor.bottom + 6, left: menuAnchor.left }}
          >
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setMenuAnchor(null);
                setShowingLanguage(true);
              }}
            >
              <span>{t(locale, 'Language…')}</span>
            </button>
            <button
              type="button"
              className="menu-item"
              disabled={ui.state.kind === 'needsBrowser' || ui.state.kind === 'authenticating'}
              onClick={() => {
                setMenuAnchor(null);
                void window.instagramDM.login();
              }}
            >
              <span>{t(locale, 'Log In to Instagram')}</span>
            </button>
            <button
              type="button"
              className="menu-item"
              disabled={ui.state.kind === 'authenticating'}
              onClick={() => {
                setMenuAnchor(null);
                void window.instagramDM.chooseBrowser();
              }}
            >
              <span>{t(locale, 'Choose Chromium…')}</span>
            </button>
            {ui.canUseBundledChromium && (
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  setMenuAnchor(null);
                  void window.instagramDM.useBundledChromium();
                }}
              >
                <span>{t(locale, 'Use Built-In Chromium')}</span>
              </button>
            )}
            <div className="menu-sep" />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setMenuAnchor(null);
                void window.instagramDM.reload();
              }}
            >
              <span>{t(locale, 'Refresh')}</span>
              <span className="menu-item-shortcut">Ctrl+R</span>
            </button>
            <div className="menu-sep" />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setMenuAnchor(null);
                void window.instagramDM.quit();
              }}
            >
              <span>{t(locale, 'Quit')}</span>
            </button>
          </div>
        </>
      )}

      {statusAnchor && (
        <ConnectionStatusPopover
          ui={ui}
          statusText={statusText}
          anchorRect={statusAnchor}
          onClose={() => setStatusAnchor(null)}
          onLogin={() => void window.instagramDM.login()}
        />
      )}

      {showingLanguage && (
        <LanguagePicker
          initialSelection={ui.language}
          isFirstLaunch={false}
          onApply={(choice) => {
            setShowingLanguage(false);
            void window.instagramDM.setLanguage(choice);
          }}
          onCancel={() => setShowingLanguage(false)}
        />
      )}

      {openedAttachment && (
        <MediaPreviewModal
          attachment={openedAttachment}
          locale={locale}
          onClose={() => setOpenedAttachment(null)}
        />
      )}

      {optionsRequest && (
        <MessageOptionsModal
          message={optionsRequest.message}
          thread={optionsRequest.thread}
          locale={locale}
          onClose={() => setOptionsRequest(null)}
        />
      )}
    </div>
  );
};
