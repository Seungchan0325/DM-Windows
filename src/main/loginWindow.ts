import { randomUUID } from 'node:crypto';
import {
  BrowserWindow,
  WebContentsView,
  session,
  type Cookie,
  type Session,
} from 'electron';
import type { BoundsRect } from '../shared/types';
import { t, type ResolvedLocale } from '../shared/i18n';
import { INSTAGRAM_ORIGIN } from './instagramBrowser';
import { LoginSession } from './loginSession';

export interface LoginViewCallbacks {
  getLocale: () => ResolvedLocale;
  onSession: (cookies: Cookie[]) => Promise<boolean>;
  onFailure: (message: string | null) => void;
  onHost: (host: string) => void;
}

export class LoginViewManager {
  private view: WebContentsView | null = null;
  private ephemeralSession: Session | null = null;
  private parentWindow: BrowserWindow | null = null;
  private lastBounds: BoundsRect | null = null;
  private active = false;
  private importing = false;
  private lastRoute: string | null = null;
  private requestedInboxAfterLogin = false;

  constructor(private readonly callbacks: LoginViewCallbacks) {}

  attach(window: BrowserWindow): void {
    this.parentWindow = window;
  }

  open(): void {
    this.destroy();
    if (!this.parentWindow || this.parentWindow.isDestroyed()) return;

    this.active = true;
    this.importing = false;
    this.lastRoute = null;
    this.requestedInboxAfterLogin = false;
    this.callbacks.onFailure(null);
    this.callbacks.onHost('www.instagram.com');

    // No "persist:" prefix -> purely in-memory non-persistent session, mirroring WKWebsiteDataStore.nonPersistent().
    const partition = `instagramdm-login-${randomUUID()}`;
    const loginSession = session.fromPartition(partition, { cache: false });
    this.ephemeralSession = loginSession;

    const view = new WebContentsView({
      webPreferences: {
        session: loginSession,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    this.view = view;
    this.parentWindow.contentView.addChildView(view);
    if (this.lastBounds) {
      this.applyBounds(this.lastBounds);
    } else {
      view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    }

    const wc = view.webContents;

    wc.setWindowOpenHandler(({ url }) => {
      if (this.isAllowedUrl(url)) {
        void wc.loadURL(url);
      } else {
        this.callbacks.onFailure(
          t(
            this.callbacks.getLocale(),
            'This window can only open Instagram and Meta login pages.',
          ),
        );
      }
      return { action: 'deny' };
    });

    wc.on('will-navigate', (event, url) => {
      if (!this.isAllowedUrl(url)) {
        event.preventDefault();
        this.callbacks.onFailure(
          t(
            this.callbacks.getLocale(),
            'This window can only open Instagram and Meta login pages.',
          ),
        );
      }
    });

    wc.on('will-redirect', (event, url, _isInPlace, isMainFrame) => {
      if (!isMainFrame) return;
      if (!this.isAllowedUrl(url)) {
        event.preventDefault();
        this.callbacks.onFailure(
          t(
            this.callbacks.getLocale(),
            'This window can only open Instagram and Meta login pages.',
          ),
        );
      }
    });

    wc.on('did-navigate', (_event, url) => {
      this.handleUrlChange(url);
    });

    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isMainFrame) return;
      this.handleUrlChange(url);
      void this.checkSession(url);
    });

    wc.on('did-finish-load', () => {
      const current = wc.getURL();
      this.handleUrlChange(current);
      void this.checkSession(current);
    });

    wc.on('did-fail-load', (_event, errorCode, _errorDescription, _validatedURL, isMainFrame) => {
      if (!this.active || !isMainFrame) return;
      // Ignore ERR_ABORTED (-3) caused by redirects/cancellations
      if (errorCode === -3) return;
      this.callbacks.onFailure(
        t(this.callbacks.getLocale(), 'Could not load the Instagram login page.'),
      );
    });

    const start = `${INSTAGRAM_ORIGIN}/direct/inbox/`;
    const route = LoginSession.routeForLogging(start);
    if (route) LoginSession.trace(`Login started: ${route}`);
    void wc.loadURL(start);
  }

  reload(): void {
    if (!this.active) return;
    this.open();
  }

  setBounds(bounds: BoundsRect | null): void {
    this.lastBounds = bounds;
    if (!this.view) return;
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
      this.view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      return;
    }
    this.applyBounds(bounds);
  }

  destroy(): void {
    this.active = false;
    this.importing = false;
    const view = this.view;
    this.view = null;
    if (view) {
      try {
        if (this.parentWindow && !this.parentWindow.isDestroyed()) {
          this.parentWindow.contentView.removeChildView(view);
        }
      } catch {
        // ignore
      }
      try {
        view.webContents.stop();
        view.webContents.close();
      } catch {
        // ignore
      }
    }
    const sess = this.ephemeralSession;
    this.ephemeralSession = null;
    if (sess) {
      void sess.clearStorageData().catch(() => {});
    }
  }

  private applyBounds(bounds: BoundsRect): void {
    if (!this.view) return;
    this.view.setBounds({
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height)),
    });
  }

  private isAllowedUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      return parsed.protocol === 'https:' && LoginSession.allowsNavigation(parsed.hostname);
    } catch {
      return false;
    }
  }

  private handleUrlChange(rawUrl: string): void {
    if (!this.active) return;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.hostname) this.callbacks.onHost(parsed.hostname);
    } catch {
      // ignore
    }
    const route = LoginSession.routeForLogging(rawUrl);
    if (route && route !== this.lastRoute) {
      this.lastRoute = route;
      LoginSession.trace(`Page route: ${route}`);
    }
  }

  private async checkSession(rawUrl: string): Promise<void> {
    if (!this.active || this.importing || !this.view || !this.ephemeralSession) return;
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return;
    }
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'www.instagram.com') return;

    const inbox = `${INSTAGRAM_ORIGIN}/direct/inbox/`;
    const isInbox =
      parsed.pathname === '/direct/inbox' || parsed.pathname === '/direct/inbox/';
    const isPostLoginLanding =
      parsed.pathname === '/' ||
      parsed.pathname === '/accounts/onetap' ||
      parsed.pathname.startsWith('/accounts/onetap/');

    if (!isInbox && !(isPostLoginLanding && !this.requestedInboxAfterLogin)) return;

    this.importing = true;
    try {
      const allCookies = await this.ephemeralSession.cookies.get({});
      if (!this.active || !this.view || this.view.webContents.getURL() !== rawUrl) return;
      const instagram = LoginSession.instagramCookies(allCookies);
      if (!LoginSession.containsSession(instagram)) return;

      if (!isInbox) {
        this.requestedInboxAfterLogin = true;
        void this.view.webContents.loadURL(inbox);
        return;
      }

      LoginSession.trace('Authenticated inbox reached in in-app browser');
      const accepted = await this.callbacks.onSession(instagram);
      if (accepted) {
        LoginSession.trace('Instagram session accepted by Chromium cookie store');
      }
    } finally {
      this.importing = false;
    }
  }
}
