import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  decryptToken,
  getAppBaseUrl,
  isHttpsUrl,
  parseCookies,
  REFRESH_COOKIE_NAME,
  sendJson,
  serializeCookie,
} from './_shared.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const cookieSecret = process.env.COOKIE_SECRET?.trim();

  if (!clientId || !clientSecret || !cookieSecret) {
    sendJson(res, 401, { error: 'Server auth not configured' });
    return;
  }

  const baseUrl = getAppBaseUrl(req);
  const secure = isHttpsUrl(baseUrl);
  const clearRefreshCookie = serializeCookie(REFRESH_COOKIE_NAME, '', {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
  });

  const cookies = parseCookies(req);
  const encryptedCookie = cookies[REFRESH_COOKIE_NAME];
  if (!encryptedCookie) {
    sendJson(res, 401, { error: 'Not authenticated' });
    return;
  }

  const refreshToken = decryptToken(encryptedCookie, cookieSecret);
  if (!refreshToken) {
    sendJson(res, 401, { error: 'Invalid session cookie' }, [clearRefreshCookie]);
    return;
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (!tokenRes.ok) {
    if (tokenRes.status === 400 || tokenRes.status === 401) {
      sendJson(res, 401, { error: 'Refresh token revoked or expired' }, [clearRefreshCookie]);
      return;
    }
    sendJson(res, 502, { error: 'Failed to refresh Google access token' });
    return;
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    expires_in?: number;
  };

  if (!tokenData.access_token) {
    sendJson(res, 401, { error: 'No access token returned' }, [clearRefreshCookie]);
    return;
  }

  let user = {
    displayName: 'Google User',
    emailAddress: '',
    photoLink: undefined as string | undefined,
  };

  try {
    const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (profileRes.ok) {
      const profile = (await profileRes.json()) as {
        name?: string;
        email?: string;
        picture?: string;
      };
      user = {
        displayName: profile.name || profile.email || 'Google User',
        emailAddress: profile.email || '',
        photoLink: profile.picture,
      };
    }
  } catch {
    // Non-fatal; basic fallback user still works with Drive sync
  }

  sendJson(res, 200, {
    accessToken: tokenData.access_token,
    expiresIn: tokenData.expires_in ?? 3600,
    user,
  });
}
