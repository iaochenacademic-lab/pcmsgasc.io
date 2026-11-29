// Temporary feasibility probe (plan stage 0): can school Google accounts sign in to a
// third-party app? It stores nothing, has no database binding, creates no session and
// shows only yes/no results plus the hd claim. Delete the Worker after the test.
import { EncryptJWT, createRemoteJWKSet, jwtDecrypt, jwtVerify } from 'jose';

export interface ProbeEnv { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string; PROBE_SECRET: string }
type Claims = { nonce?: unknown; hd?: unknown; email?: unknown; email_verified?: unknown };

const SCHOOL_HD = 'g.puiching.edu.mo';
const COOKIE = '__Host-google_probe';
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const GOOGLE_ERRORS = new Set(['access_denied', 'admin_policy_enforced', 'org_internal', 'disallowed_useragent', 'invalid_request', 'unauthorized_client', 'interaction_required', 'consent_required']);

export function schoolEmailFormat(email: string): boolean {
  return /^[0-9]{7}-[0-9a-z]@g\.puiching\.edu\.mo$/.test(email.toLowerCase());
}

export function checkClaims(claims: Claims, expectedNonce: string) {
  if (typeof claims.nonce !== 'string' || claims.nonce !== expectedNonce) throw new Error('nonce mismatch');
  const hd = typeof claims.hd === 'string' ? claims.hd.toLowerCase() : null;
  return {
    hd,
    schoolDomain: hd === SCHOOL_HD,
    emailVerified: claims.email_verified === true,
    emailFormat: typeof claims.email === 'string' && schoolEmailFormat(claims.email),
  };
}

const random = (bytes = 32) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));
function base64url(bytes: Uint8Array): string {
  let text = ''; for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function cookieKey(env: ProbeEnv) {
  if (typeof env.PROBE_SECRET !== 'string' || env.PROBE_SECRET.length < 32) throw new Error('PROBE_SECRET missing');
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.PROBE_SECRET)));
}
const setCookie = (value: string, maxAge: number) => `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
const clearCookie = setCookie('', 0);

function page(title: string, body: string, status = 200, cookie?: string): Response {
  const headers = new Headers({
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
  });
  if (cookie) headers.set('set-cookie', cookie);
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:2rem auto;padding:0 16px;color:#1f2937;background:#faf8f3}
a.button{display:inline-block;background:#1e3a8a;color:#fff;padding:.75rem 1.25rem;border-radius:.5rem;text-decoration:none}
td{padding:.4rem .6rem;border-bottom:1px solid #e5e7eb}.ok{color:#047857}.no{color:#b91c1c}</style></head>
<body><h1>${title}</h1>${body}<p style="color:#6b7280;font-size:.85rem">此測試頁不保存任何資料，測試結束後即刪除。</p></body></html>`;
  return new Response(html, { status, headers });
}
const yesNo = (value: boolean) => value ? '<span class="ok">是</span>' : '<span class="no">否</span>';
const escape = (text: string) => text.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);

async function start(request: Request, env: ProbeEnv): Promise<Response> {
  const state = random(); const nonce = random(); const verifier = random(48);
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const token = await new EncryptJWT({ state, nonce, verifier }).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt().setExpirationTime('5m').encrypt(await cookieKey(env));
  const url = new URL(GOOGLE_AUTH);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: new URL('/callback', request.url).toString(), response_type: 'code',
    scope: 'openid email', state, nonce, code_challenge: challenge, code_challenge_method: 'S256', hd: SCHOOL_HD, prompt: 'select_account',
  }).toString();
  return new Response(null, { status: 302, headers: { location: url.toString(), 'set-cookie': setCookie(token, 300), 'cache-control': 'no-store' } });
}

async function readCookie(request: Request, env: ProbeEnv) {
  const match = (request.headers.get('cookie') ?? '').split(';').map(part => part.trim()).find(part => part.startsWith(`${COOKIE}=`));
  if (!match) return null;
  try {
    const { payload } = await jwtDecrypt(match.slice(COOKIE.length + 1), await cookieKey(env), { keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'] });
    const { state, nonce, verifier } = payload;
    return typeof state === 'string' && typeof nonce === 'string' && typeof verifier === 'string' ? { state, nonce, verifier } : null;
  } catch { return null; }
}

async function callback(request: Request, env: ProbeEnv): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const error = params.get('error');
  if (error) {
    const code = GOOGLE_ERRORS.has(error) ? error : '其他錯誤';
    return page('Google 拒絕了這次登入', `<p>Google 回傳的錯誤代碼：<strong>${escape(code)}</strong></p><p>請截圖這一頁，並一併截圖 Google 剛才顯示的畫面。</p><p><a class="button" href="/">再試一次</a></p>`, 200, clearCookie);
  }
  const saved = await readCookie(request, env);
  const state = params.get('state'); const code = params.get('code');
  if (!saved || !state || state !== saved.state || !code) {
    return page('測試已過期', '<p>請回到首頁重新開始（每次測試需在 5 分鐘內完成）。</p><p><a class="button" href="/">重新開始</a></p>', 400, clearCookie);
  }
  try {
    const tokenResponse = await fetch(GOOGLE_TOKEN, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: new URL('/callback', request.url).toString(), grant_type: 'authorization_code', code_verifier: saved.verifier }),
    });
    if (!tokenResponse.ok) throw new Error('token exchange failed');
    const { id_token: idToken } = await tokenResponse.json() as { id_token?: string };
    if (typeof idToken !== 'string') throw new Error('no id token');
    const { payload } = await jwtVerify(idToken, googleKeys, { issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: env.GOOGLE_CLIENT_ID });
    const result = checkClaims(payload as Claims, saved.nonce);
    return page('登入成功', `<table>
<tr><td>Google 回傳的學校網域（hd）</td><td><strong>${result.hd ? escape(result.hd) : '無（非學校組織帳號）'}</strong></td></tr>
<tr><td>是否為 ${SCHOOL_HD}</td><td>${yesNo(result.schoolDomain)}</td></tr>
<tr><td>電郵已由 Google 驗證</td><td>${yesNo(result.emailVerified)}</td></tr>
<tr><td>電郵符合 1234567-8@ 格式</td><td>${yesNo(result.emailFormat)}</td></tr>
</table><p>請截圖此表並告知是用哪一類帳號測試（學生／老師／個人 Gmail）。</p>`, 200, clearCookie);
  } catch {
    return page('驗證失敗', '<p>Google 已回應，但無法完成驗證。請重新測試一次；若仍失敗請截圖告知。</p><p><a class="button" href="/">重新開始</a></p>', 502, clearCookie);
  }
}

export default {
  async fetch(request: Request, env: ProbeEnv): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405 });
    if (pathname === '/start') return start(request, env);
    if (pathname === '/callback') return callback(request, env);
    if (pathname === '/privacy') return page('隱私政策', `<p>本頁面由國際議題研習學會用於測試學校 Google 帳號能否登入。</p>
<p>登入時只向 Google 要求基本身分資料（帳號識別碼、電郵、電郵是否已驗證、所屬學校網域），僅在本次請求中用來顯示「是／否」結果。</p>
<p>我們不會保存、記錄或分享任何個人資料；測試用的暫存 Cookie 在 5 分鐘內或測試完成時即失效。本測試頁會在測試結束後刪除。</p>
<p>如有疑問，請聯絡國際議題研習學會管理員。</p><p><a href="/">返回測試頁</a></p>`);
    if (pathname === '/') return page('學校 Google 登入測試', '<p>國際議題研習學會正在測試能否用學校 Google 帳號登入。按下按鈕後選擇你的學校帳號。</p><p>本頁只顯示「是／否」結果，不會保存你的電郵或任何資料。</p><p><a class="button" href="/start">用學校 Google 帳號測試</a></p><p><a href="/privacy">隱私政策</a></p>');
    return new Response('Not Found', { status: 404 });
  },
};
