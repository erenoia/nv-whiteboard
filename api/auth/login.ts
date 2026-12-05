import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getAppBaseUrl,
  isHttpsUrl,
  redirect,
  sendJson,
  serializeCookie,
  STATE_COOKIE_NAME,
} from './_shared.js';

const OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
].join(' ');

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    sendJson(res, 500, { error: 'GOOGLE_CLIENT_ID is not configured on the server' });
    return;
  }

  const baseUrl = getAppBaseUrl(req);
  const secure = isHttpsUrl(baseUrl);
  const redirectUri = `${baseUrl}/api/auth/callback`;
  const state = crypto.randomBytes(24).toString('base64url');

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', OAUTH_SCOPES);
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('state', state);

  const stateCookie = serializeCookie(STATE_COOKIE_NAME, state, {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/',
    maxAge: 600,
  });

  redirect(res, authUrl.toString(), [stateCookie]);
}
