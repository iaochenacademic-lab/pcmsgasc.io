// School Google sign-in: server-side authorization code flow with PKCE, state and
// nonce. No Google JavaScript runs in the page, so the strict CSP stays unchanged.
import { EncryptJWT, createRemoteJWKSet, jwtDecrypt, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Env } from './env';
import { SCHOOL_DOMAIN, normalizeEmail } from './auth-service';
import { sessionSetCookie } from './auth';

export interface GoogleDeps { fetch: typeof fetch; keys: JWTVerifyGetKey }
type Outcome = 'denied' | 'expired' | 'failed' | 'cancelled' | 'unavailable';

const START = '/api/auth/google/start';
const CALLBACK = '/api/auth/google/callback';
const OAUTH_COOKIE = '__Host-club_oauth';
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const defaults: GoogleDeps = {
  fetch: (input, init) => fetch(input, init),
  keys: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
};

const oauthCookie = (value: string, maxAge: number) => `${OAUTH_COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
const clearOauth = oauthCookie('', 0);
function back(outcome: Outcome | null, cookies: string[]): Response {
  const headers = new Headers({ location: outcome ? `/?login=${outcome}` : '/', 'cache-control': 'no-store' });
  for (const cookie of cookies) headers.append('set-cookie', cookie);
  return new Response(null, { status: 302, headers });
}
function base64url(bytes: Uint8Array): string {
  let text = ''; for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const random = (bytes = 32) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));
async function oauthKey(env: Env): Promise<Uint8Array> {
  if (typeof env.SESSION_SECRET !== 'string' || new TextEncoder().encode(env.SESSION_SECRET).length < 32) throw new Error('SESSION_SECRET must contain at least 32 bytes');
  // Domain-separated from the session cookie key derived from the same secret.
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`google-oauth\u0000${env.SESSION_SECRET}`)));
}
const callbackUrl = (request: Request) => new URL(CALLBACK, request.url).toString();

async function start(request: Request, env: Env, clientId: string): Promise<Response> {
  const state = random(); const nonce = random(); const verifier = random(48);
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const sealed = await new EncryptJWT({ state, nonce, verifier }).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt().setExpirationTime('5m').encrypt(await oauthKey(env));
  const url = new URL(GOOGLE_AUTH);
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: callbackUrl(request), response_type: 'code', scope: 'openid email',
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256', hd: SCHOOL_DOMAIN, prompt: 'select_account' }).toString();
  const headers = new Headers({ location: url.toString(), 'cache-control': 'no-store' });
  headers.append('set-cookie', oauthCookie(sealed, 300));
  return new Response(null, { status: 302, headers });
}

async function savedFlow(request: Request, env: Env) {
  const cookies = (request.headers.get('cookie') ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith(`${OAUTH_COOKIE}=`));
  if (cookies.length !== 1) return null;
  const token = cookies[0].slice(OAUTH_COOKIE.length + 1); if (!token || token.length > 4096) return null;
  try {
    const { payload } = await jwtDecrypt(token, await oauthKey(env), { keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'] });
    const { state, nonce, verifier } = payload;
    return typeof state === 'string' && typeof nonce === 'string' && typeof verifier === 'string' ? { state, nonce, verifier } : null;
  } catch { return null; }
}

async function verifiedIdentity(request: Request, env: Env, clientId: string, clientSecret: string, code: string, saved: { nonce: string; verifier: string }, deps: GoogleDeps) {
  const response = await deps.fetch(GOOGLE_TOKEN, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: callbackUrl(request),
      grant_type: 'authorization_code', code_verifier: saved.verifier }).toString(),
  });
  if (!response.ok) throw new Error('token exchange failed');
  const { id_token: idToken } = await response.json() as { id_token?: unknown };
  if (typeof idToken !== 'string') throw new Error('missing id token');
  const { payload } = await jwtVerify(idToken, deps.keys, { issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: clientId, algorithms: ['RS256'], clockTolerance: 60 });
  if (typeof payload.nonce !== 'string' || payload.nonce !== saved.nonce) throw new Error('nonce mismatch');
  // Google: restrict organisations with the signed hd claim, never the email suffix.
  const email = normalizeEmail(payload.email);
  if (payload.hd !== SCHOOL_DOMAIN || payload.email_verified !== true || typeof payload.sub !== 'string' || !payload.sub || !email) return null;
  return { sub: payload.sub, email };
}

async function callback(request: Request, env: Env, clientId: string, clientSecret: string, deps: GoogleDeps): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const saved = await savedFlow(request, env); const state = params.get('state');
  if (!saved || !state || state !== saved.state) return back('expired', [clearOauth]);
  if (params.get('error')) return back('cancelled', [clearOauth]);
  const code = params.get('code'); if (!code || code.length > 2048) return back('expired', [clearOauth]);
  let identity: { sub: string; email: string } | null;
  try { identity = await verifiedIdentity(request, env, clientId, clientSecret, code, saved, deps); } catch { return back('failed', [clearOauth]); }
  if (!identity) return back('denied', [clearOauth]);
  const member = await env.DB.prepare('SELECT student_id FROM members WHERE google_sub = ?').bind(identity.sub).first<{ student_id: string }>()
    ?? await env.DB.prepare('SELECT student_id FROM members WHERE email = ? AND google_sub IS NULL').bind(identity.email).first<{ student_id: string }>();
  if (!member) return back('denied', [clearOauth]);
  const result = await env.AUTH.getByName(member.student_id).googleLogin(member.student_id, identity.sub, identity.email);
  if (!result.ok) return back('denied', [clearOauth]);
  return back(null, [clearOauth, await sessionSetCookie(result, env)]);
}

export async function handleGoogle(request: Request, env: Env, path: string, deps: GoogleDeps = defaults): Promise<Response | null> {
  if (path !== START && path !== CALLBACK) return null;
  if (request.method !== 'GET') return Response.json({ error: '此操作僅接受 GET。' }, { status: 405 });
  const clientId = env.GOOGLE_CLIENT_ID; const clientSecret = env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return back('unavailable', [clearOauth]);
  return path === START ? start(request, env, clientId) : callback(request, env, clientId, clientSecret, deps);
}
