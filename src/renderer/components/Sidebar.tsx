import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { InboxUIState } from '../../shared/types';
import { t } from '../../shared/i18n';
import { IconRefresh, IconSearch } from '../icons';
import { Avatar } from './Avatar';

interface SidebarProps {
  ui: InboxUIState;
  width: number;
  statusText: string;
}

const InboxWireframe: React.FC<{ count: number; label: string }> = ({ count, label }) => (
  <div className="wireframe-list" aria-label={label}>
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="wireframe-row"
        style={{ animationDelay: `${idx * 45}ms` }}
      >
        <div className="wireframe-circle" />
        <div className="wireframe-lines">
          <div className="wireframe-bar" style={{ width: idx % 2 === 0 ? 74 : 94 }} />
          <div className="wireframe-bar sub" style={{ width: idx % 3 === 0 ? 104 : 125 }} />
        </div>
      </div>
    ))}
  </div>
);

export const Sidebar: React.FC<SidebarProps> = ({ ui, width, statusText }) => {
  const locale = ui.resolvedLocale;
  const [search, setSearch] = useState('');
  const lastAutoPageRef = useRef<string | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const isLoadingInbox = ui.state.kind === 'connecting' && ui.snapshot === null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ui.conversations;
    return ui.conversations.filter(
      (c) => c.name.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q),
    );
  }, [search, ui.conversations]);

  const tailId = ui.conversations[ui.conversations.length - 1]?.id ?? null;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (
      !sentinel ||
      search.trim().length > 0 ||
      !ui.canLoadMore ||
      ui.loadingMore ||
      ui.state.kind !== 'ready' ||
      !ui.isFocused
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && tailId && tailId !== lastAutoPageRef.current) {
          lastAutoPageRef.current = tailId;
          void window.instagramDM.loadMore();
        }
      },
      { threshold: 0.1 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [search, ui.canLoadMore, ui.loadingMore, ui.state.kind, ui.isFocused, tailId]);

  return (
    <aside className="sidebar" style={{ width }}>
      <div className="sidebar-top">
        <h1 className="sidebar-heading">{t(locale, 'Inbox')}</h1>
        <div className="search-box">
          <span style={{ color: 'var(--muted)', display: 'inline-flex' }}>
            <IconSearch size={14} />
          </span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(locale, 'Search Conversations')}
            aria-label={t(locale, 'Search Conversations')}
          />
        </div>
      </div>

      <div className="conversation-list">
        {filtered.map((conv) => {
          const isSelected = ui.selected === conv.id;
          return (
            <button
              key={conv.id}
              type="button"
              className={`conversation-row ${isSelected ? 'selected' : ''}`}
              disabled={ui.state.kind !== 'ready'}
              aria-selected={isSelected}
              onClick={() => void window.instagramDM.selectConversation(conv.id)}
            >
              <Avatar title={conv.name} url={conv.avatarURL} size={35} />
              <div className="conversation-row-text">
                <div className={`conversation-name ${conv.unread ? 'unread' : ''}`}>
                  {conv.name}
                </div>
                {conv.preview && <div className="conversation-preview">{conv.preview}</div>}
              </div>
              {conv.unread && (
                <span className="unread-dot" aria-label={t(locale, 'Unread')} />
              )}
            </button>
          );
        })}

        {isLoadingInbox && ui.conversations.length === 0 ? (
          <InboxWireframe count={7} label={t(locale, 'Loading Conversations…')} />
        ) : search.trim().length === 0 ? (
          ui.loadingMore ? (
            <InboxWireframe count={3} label={t(locale, 'Loading Conversations…')} />
          ) : ui.canLoadMore ? (
            <div ref={sentinelRef}>
              <button
                type="button"
                className="load-more-btn"
                disabled={ui.state.kind !== 'ready'}
                onClick={() => void window.instagramDM.loadMore()}
              >
                {t(locale, 'Load More Conversations')}
              </button>
            </div>
          ) : null
        ) : null}

        {filtered.length === 0 && ui.state.kind === 'ready' && (
          <div className="sidebar-empty">
            {t(locale, search ? 'No search results' : 'No conversations to display')}
          </div>
        )}
      </div>

      <div className="panel-rule-h" />
      <div className="sidebar-footer">
        <span className={`status-dot ${ui.state.kind === 'ready' ? 'connected' : ''}`} />
        <span className="status-label">{statusText}</span>
        <button
          type="button"
          className="icon-btn"
          title={t(locale, 'Refresh')}
          aria-label={t(locale, 'Refresh')}
          onClick={() => void window.instagramDM.reload()}
        >
          <IconRefresh size={13} />
        </button>
      </div>
    </aside>
  );
};
