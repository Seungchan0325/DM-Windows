import fs from 'node:fs';
import path from 'node:path';
import { app, type Cookie } from 'electron';
import type { Fields } from './devTools';

const KNOWN_SEGMENTS = new Set([
  'accounts',
  'accounts_center',
  'auth_platform',
  'challenge',
  'checkpoint',
  'code',
  'confirm',
  'direct',
  'email',
  'inbox',
  'login',
  'onetap',
  'passkey',
  'passkeys',
  'password',
  'reauth',
  'reset',
  'select_method',
  'two_factor',
  'two_factor_authentication',
  'verify',
]);

function normalizedDomain(domain: string): string {
  return (domain.startsWith('.') ? domain.slice(1) : domain).toLowerCase();
}

export const LoginSession = {
  trace(message: string): void {
    try {
      const logDir = path.join(app.getPath('userData'), 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      const line = `${new Date().toISOString()} [LoginFlow] ${message}\n`;
      fs.appendFileSync(path.join(logDir, 'login-flow.log'), line, 'utf8');
    } catch {
      // best-effort logging only
    }
  },

  allowsNavigation(host: string): boolean {
    const lower = host.toLowerCase();
    return ['instagram.com', 'facebook.com'].some(
      (allowed) => lower === allowed || lower.endsWith('.' + allowed),
    );
  },

  routeForLogging(rawUrl: string): string | null {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || !this.allowsNavigation(url.hostname)) return null;
    const segments = url.pathname.split('/').filter(Boolean);
    const sanitized = segments.map((seg) => (KNOWN_SEGMENTS.has(seg) ? seg : '…')).join('/');
    const site =
      url.hostname === 'instagram.com' || url.hostname.endsWith('.instagram.com')
        ? 'instagram.com'
        : 'facebook.com';
    return `${site}/${sanitized}`;
  },

  instagramCookies(cookies: Cookie[]): Cookie[] {
    const nowSec = Date.now() / 1000;
    return cookies.filter((cookie) => {
      if (!cookie.domain) return false;
      const domain = normalizedDomain(cookie.domain);
      const validDomain = domain === 'instagram.com' || domain === 'www.instagram.com';
      const notExpired =
        cookie.expirationDate === undefined || cookie.expirationDate > nowSec;
      return validDomain && notExpired;
    });
  },

  containsSession(cookies: Cookie[]): boolean {
    return cookies.some((c) => c.name === 'sessionid' && c.value.length > 0);
  },

  chromiumCookie(cookie: Cookie): Fields | null {
    if (!cookie.domain) return null;
    const host = normalizedDomain(cookie.domain);
    const cookiePath = cookie.path && cookie.path.startsWith('/') ? cookie.path : '/';
    let scopeURL: string;
    try {
      const u = new URL(`https://${host}${cookiePath}`);
      scopeURL = u.toString();
    } catch {
      return null;
    }

    const params: Fields = {
      name: cookie.name,
      value: cookie.value,
      url: scopeURL,
      path: cookiePath,
      secure: !!cookie.secure,
      httpOnly: !!cookie.httpOnly,
    };

    if (cookie.domain.startsWith('.')) {
      params.domain = cookie.domain;
    }
    if (!cookie.session && cookie.expirationDate !== undefined && cookie.expirationDate > 0) {
      params.expires = cookie.expirationDate;
    }
    const sameSiteMap: Record<string, string> = {
      strict: 'Strict',
      lax: 'Lax',
      no_restriction: 'None',
      none: 'None',
    };
    const mapped = cookie.sameSite ? sameSiteMap[cookie.sameSite.toLowerCase()] : undefined;
    if (mapped) {
      params.sameSite = mapped;
    }
    return params;
  },

  instagramCookieParameters(cookies: Fields[]): Fields[] {
    const nowSec = Date.now() / 1000;
    const out: Fields[] = [];
    for (const cookie of cookies) {
      const domain = typeof cookie.domain === 'string' ? cookie.domain : null;
      const cookiePath = typeof cookie.path === 'string' ? cookie.path : null;
      const name = typeof cookie.name === 'string' ? cookie.name : null;
      const value = typeof cookie.value === 'string' ? cookie.value : null;
      if (!domain || !cookiePath || !cookiePath.startsWith('/') || !name || value === null) {
        continue;
      }
      if (cookie.partitionKey !== undefined && cookie.partitionKey !== null) continue;
      const host = normalizedDomain(domain);
      if (host !== 'instagram.com' && host !== 'www.instagram.com') continue;

      let scopeURL: string;
      try {
        scopeURL = new URL(`https://${host}${cookiePath}`).toString();
      } catch {
        continue;
      }

      const params: Fields = {
        name,
        value,
        url: scopeURL,
        path: cookiePath,
      };
      if (domain.startsWith('.')) params.domain = domain;
      if (typeof cookie.secure === 'boolean') params.secure = cookie.secure;
      if (typeof cookie.httpOnly === 'boolean') params.httpOnly = cookie.httpOnly;
      if (
        typeof cookie.sameSite === 'string' &&
        ['Strict', 'Lax', 'None'].includes(cookie.sameSite)
      ) {
        params.sameSite = cookie.sameSite;
      }
      if (typeof cookie.expires === 'number' && cookie.expires > 0) {
        if (cookie.expires <= nowSec) continue;
        params.expires = cookie.expires;
      }
      out.push(params);
    }
    return out;
  },
};
