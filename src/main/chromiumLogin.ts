import { DevTools, SessionError, sleep, type Fields } from './devTools';
import { LoginSession } from './loginSession';
import { INSTAGRAM_ORIGIN } from './instagramBrowser';

export class ChromiumLogin {
  private readonly devTools = new DevTools();

  async authenticate(
    executable: string,
    profileDir: string,
    signal?: AbortSignal,
  ): Promise<Fields[] | null> {
    const inbox = `${INSTAGRAM_ORIGIN}/direct/inbox/`;
    this.devTools.start(executable, profileDir, inbox);
    try {
      const cookies = await this.waitForInbox(inbox, signal);
      await this.devTools.stop();
      return cookies;
    } catch (error) {
      await this.devTools.stop();
      throw error;
    }
  }

  private async waitForInbox(inbox: string, signal?: AbortSignal): Promise<Fields[] | null> {
    const inboxHost = new URL(inbox).hostname;
    let sawWindow = false;
    const requestedInbox = new Set<string>();
    const deadline = Date.now() + 15_000;

    while (this.devTools.connected) {
      if (signal?.aborted) return null;
      const response = await this.devTools.call('Target.getTargets');
      const targets = Array.isArray(response.targetInfos) ? (response.targetInfos as Fields[]) : [];
      const pages = targets.filter((t) => t.type === 'page');

      if (pages.length === 0) {
        if (sawWindow) return null;
        if (Date.now() >= deadline) {
          throw new SessionError('unavailable', 'Could not open the Chromium login window.');
        }
      } else {
        sawWindow = true;
      }

      for (const page of pages) {
        const target = typeof page.targetId === 'string' ? page.targetId : null;
        const address = typeof page.url === 'string' ? page.url : null;
        if (!target || !address) continue;
        let parsed: URL;
        try {
          parsed = new URL(address);
        } catch {
          continue;
        }
        if (parsed.protocol !== 'https:' || parsed.hostname !== inboxHost) continue;

        const onInbox = parsed.pathname === '/direct/inbox' || parsed.pathname === '/direct/inbox/';
        const onLanding =
          parsed.pathname === '/' ||
          parsed.pathname === '/accounts/onetap' ||
          parsed.pathname === '/accounts/onetap/';

        if (!onInbox && !(onLanding && !requestedInbox.has(target))) continue;

        const cookies = await this.sessionCookies(target, inbox, onLanding);
        if (cookies) {
          if (onInbox) return cookies;
          requestedInbox.add(target);
        }
      }

      await sleep(600, signal);
    }

    return null;
  }

  private async sessionCookies(
    target: string,
    inbox: string,
    redirect: boolean,
  ): Promise<Fields[] | null> {
    const attached = await this.devTools.call('Target.attachToTarget', {
      targetId: target,
      flatten: true,
    });
    const session = typeof attached.sessionId === 'string' ? attached.sessionId : null;
    if (!session) return null;

    try {
      const response = await this.devTools.call(
        'Network.getCookies',
        { urls: [inbox] },
        session,
      );
      const rawCookies = Array.isArray(response.cookies) ? (response.cookies as Fields[]) : [];
      const cookies = LoginSession.instagramCookieParameters(rawCookies);
      const hasSession = cookies.some(
        (c) => c.name === 'sessionid' && typeof c.value === 'string' && c.value.length > 0,
      );
      if (!hasSession) return null;

      if (redirect) {
        await this.devTools.call('Page.navigate', { url: inbox }, session);
      }
      return cookies;
    } finally {
      this.devTools.post('Target.detachFromTarget', { sessionId: session });
    }
  }
}
