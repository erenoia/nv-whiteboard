import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  decryptToken,
  getAppBaseUrl,
  isHttpsUrl,
  parseCookies,
  REFRESH_COOKIE_NAME,
  sendJson,
  serializeCookie,
  STATE_COOKIE_NAME,
} from './_shared.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const baseUrl = getAppBaseUrl(req);
  const secure = isHttpsUrl(baseUrl);
  const cookieSecret = process.env.COOKIE_SECRET?.trim();

  if (cookieSecret) {
    const cookies = parseCookies(req);
    const encrypted = cookies[REFRESH_COOKIE_NAME];
    const refreshToken = encrypted ? decryptToken(encrypted, cookieSecret) : null;
    if (refreshToken) {
      try {
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: refreshToken }),
        });
      } catch {
        // Best-effort revocation; still clear cookies cleanly
      }
    }
  }

  const clearRefresh = serializeCookie(REFRESH_COOKIE_NAME, '', {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
  });
  const clearState = serializeCookie(STATE_COOKIE_NAME, '', {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
  });

  sendJson(res, 200, { ok: true }, [clearRefresh, clearState]);
}
