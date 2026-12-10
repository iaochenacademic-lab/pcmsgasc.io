import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey } from 'jose';
import { AccountService, NO_PASSWORD } from '../worker/auth-service';
import { handleAuth, refreshCookie, requireActor } from '../worker/auth';
import { handleGoogle, type GoogleDeps } from '../worker/google-auth';
import type { Env } from '../worker/env';
import { database, PASSWORD, seed } from './auth-helpers';

// Entirely fabricated identities and keys; no Google or production data is used.
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const BASE = 'https://club.example';
const STUDENT_EMAIL = '1234567-8@g.puiching.edu.mo';
let privateKey: CryptoKey; let keys: JWTVerifyGetKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey as CryptoKey;
  keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'test-key', alg: 'RS256' }] });
});

describe('school Google sign-in', () => {
  let fixture: ReturnType<typeof database>; let env: Env; let tokenCalls: number;
  beforeEach(() => {
    fixture = database();
    // Students as migration 0006 leaves them: no usable password, nothing to change.
    seed(fixture.sqlite, { id: 'member-1', student_id: 's12345678', email: STUDENT_EMAIL, password_hash: NO_PASSWORD, must_change_password: 0 });
    seed(fixture.sqlite, { id: 'member-2', student_id: 's76543210', email: '7654321-0@g.puiching.edu.mo', password_hash: NO_PASSWORD, must_change_password: 0 });
    seed(fixture.sqlite, { id: 'admin-1', student_id: 'admin', role: 'admin', must_change_password: 0, email: 'teacher@g.puiching.edu.mo' });
    const services = new Map<string, AccountService>();
    env = { DB: fixture.db, SESSION_SECRET: 'test-only-secret-32-bytes-minimum-long', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: 'test-only-client-secret',
      AUTH: { getByName(name: string) { if (!services.has(name)) services.set(name, new AccountService(fixture.db)); return services.get(name); } } } as unknown as Env;
    tokenCalls = 0;
  });

  function deps(claims: (nonce: string) => Record<string, unknown>, nonceRef: { value: string }): GoogleDeps {
    return {
      keys,
      fetch: (async (_input: RequestInfo | URL, init?: RequestInit) => {
        tokenCalls++;
        const body = new URLSearchParams(String(init?.body));
        expect(body.get('client_secret')).toBe('test-only-client-secret');
        expect(body.get('code_verifier')?.length).toBeGreaterThan(40);
        const idToken = await new SignJWT({ ...claims(nonceRef.value) }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
          .setIssuer('https://accounts.google.com').setAudience(CLIENT_ID).setIssuedAt().setExpirationTime('5m').sign(privateKey);
        return Response.json({ id_token: idToken });
      }) as typeof fetch,
    };
  }
  const school = (sub: string, email = STUDENT_EMAIL, extra: Record<string, unknown> = {}) =>
    (nonce: string) => ({ sub, email, email_verified: true, hd: 'g.puiching.edu.mo', nonce, ...extra });

  async function start() {
    const response = (await handleGoogle(new Request(`${BASE}/api/auth/google/start`), env, '/api/auth/google/start'))!;
    const location = new URL(response.headers.get('location')!);
    const cookie = response.headers.get('set-cookie')!.split(';')[0];
    return { response, location, cookie, state: location.searchParams.get('state')!, nonce: location.searchParams.get('nonce')! };
  }
  async function signIn(claims: (nonce: string) => Record<string, unknown>) {
    const begun = await start(); const ref = { value: begun.nonce };
    const response = (await handleGoogle(new Request(`${BASE}/api/auth/google/callback?code=test-code&state=${begun.state}`, { headers: { cookie: begun.cookie } }),
      env, '/api/auth/google/callback', deps(claims, ref)))!;
    const cookies = response.headers.getSetCookie();
    const session = cookies.find(cookie => cookie.startsWith('__Host-club_session='))?.split(';')[0];
    return { response, location: response.headers.get('location'), cookies, session };
  }
  const member = (id: string) => fixture.sqlite.prepare('SELECT * FROM members WHERE id = ?').get(id) as Record<string, unknown>;
  const audits = (action: string) => fixture.sqlite.prepare('SELECT * FROM account_audit WHERE action = ?').all(action);
  async function passwordLogin(studentId: string) {
    const response = await handleAuth(new Request(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE },
      body: JSON.stringify({ studentId, password: PASSWORD }) }), env, '/api/auth/login');
    return response!;
  }

  it('starts with PKCE, state, nonce, the school hd hint and a short-lived private cookie', async () => {
    const { response, location, cookie, state } = await start();
    expect(response.status).toBe(302);
    expect(location.origin + location.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(location.searchParams)).toMatchObject({ client_id: CLIENT_ID, redirect_uri: `${BASE}/api/auth/google/callback`,
      response_type: 'code', scope: 'openid email', code_challenge_method: 'S256', hd: 'g.puiching.edu.mo', prompt: 'select_account' });
    const header = response.headers.get('set-cookie')!;
    expect(cookie.startsWith('__Host-club_oauth=')).toBe(true);
    for (const flag of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Max-Age=300', 'Path=/']) expect(header).toContain(flag);
    expect(header).not.toContain(state);
  });

  it('sends people back to sign-in when Google login is not configured', async () => {
    delete (env as unknown as Record<string, unknown>).GOOGLE_CLIENT_SECRET;
    const response = (await handleGoogle(new Request(`${BASE}/api/auth/google/start`), env, '/api/auth/google/start'))!;
    expect(response.status).toBe(302); expect(response.headers.get('location')).toBe('/?login=unavailable');
  });

  it('binds a member by school email on first sign-in and keeps the student passwordless', async () => {
    const result = await signIn(school('google-sub-1'));
    expect(result.response.status).toBe(302); expect(result.location).toBe('/');
    expect(result.cookies.some(cookie => cookie.startsWith('__Host-club_oauth=;') && cookie.includes('Max-Age=0'))).toBe(true);
    const actor = await requireActor(new Request(`${BASE}/api/x`, { headers: { cookie: result.session! } }), env);
    expect(actor).toMatchObject({ studentId: 's12345678', mustChangePassword: false });
    expect(member('member-1')).toMatchObject({ google_sub: 'google-sub-1', password_hash: NO_PASSWORD });
    expect(audits('google_link')).toHaveLength(1);
  });

  it('revokes sessions that existed before the first Google binding', async () => {
    fixture.sqlite.prepare("INSERT INTO auth_sessions (id, member_id, session_version, created_at, expires_at) VALUES ('11111111-1111-4111-8111-111111111111', 'member-1', 1, 1, ?)").run(Date.now() + 60_000);
    await signIn(school('google-sub-1'));
    expect(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM auth_sessions WHERE id = '11111111-1111-4111-8111-111111111111'").get()).toEqual({ n: 0 });
  });

  it('keeps students signed in for a year and slides the expiry on use; administrators for 30 days', async () => {
    const result = await signIn(school('google-sub-1'));
    const cookie = result.cookies.find(value => value.startsWith('__Host-club_session='))!;
    expect(cookie).toContain(`Max-Age=${365 * 24 * 60 * 60}`);
    const expires = (fixture.sqlite.prepare("SELECT expires_at FROM auth_sessions WHERE member_id = 'member-1'").get() as { expires_at: number }).expires_at;
    expect(expires - Date.now()).toBeGreaterThan(364 * 24 * 60 * 60 * 1000);
    fixture.sqlite.prepare("UPDATE auth_sessions SET expires_at = ? WHERE member_id = 'member-1'").run(Date.now() + 60_000);
    const refreshed = await refreshCookie(new Request(`${BASE}/api/x`, { headers: { cookie: result.session! } }), env, Response.json({ ok: true }));
    expect(refreshed.headers.get('set-cookie')).toContain(`Max-Age=${365 * 24 * 60 * 60}`);
    expect((fixture.sqlite.prepare("SELECT expires_at FROM auth_sessions WHERE member_id = 'member-1'").get() as { expires_at: number }).expires_at - Date.now())
      .toBeGreaterThan(364 * 24 * 60 * 60 * 1000);
    expect((await passwordLogin('admin')).headers.get('set-cookie')).toContain(`Max-Age=${30 * 24 * 60 * 60}`);
  });

  it('refuses password login for passwordless students even with a guessed value', async () => {
    for (const guess of [NO_PASSWORD, '12345678', PASSWORD]) {
      const response = await handleAuth(new Request(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE },
        body: JSON.stringify({ studentId: 's12345678', password: guess }) }), env, '/api/auth/login');
      expect(response!.status).toBe(401);
    }
  });

  it('tells the signed-in member whether the account uses Google, without exposing the Google ID', async () => {
    const result = await signIn(school('google-sub-1'));
    const me = await handleAuth(new Request(`${BASE}/api/auth/me`, { headers: { cookie: result.session! } }), env, '/api/auth/me');
    const text = await me!.text();
    expect(JSON.parse(text)).toMatchObject({ user: { studentId: 's12345678', googleLinked: true } });
    expect(text).not.toContain('google-sub-1');
  });

  it('recognises a bound member by Google ID even after the email changes, without auditing again', async () => {
    await signIn(school('google-sub-1'));
    const again = await signIn(school('google-sub-1', 'renamed@g.puiching.edu.mo'));
    expect(again.location).toBe('/'); expect(again.session).toBeTruthy();
    expect(audits('google_link')).toHaveLength(1);
  });

  it('ignores password lockouts so failed password guesses cannot block Google sign-in', async () => {
    fixture.sqlite.prepare('UPDATE members SET failure_count = 10, locked_until = ? WHERE id = ?').run(Date.now() + 300_000, 'member-1');
    expect((await signIn(school('google-sub-1'))).location).toBe('/');
  });

  it.each([
    ['a personal account without hd', (nonce: string) => ({ sub: 'p1', email: 'someone@gmail.com', email_verified: true, nonce })],
    ['another school domain', school('x1', STUDENT_EMAIL, { hd: 'other.edu.mo' })],
    ['an unverified email', school('x2', STUDENT_EMAIL, { email_verified: false })],
    ['a school account not on the member list', school('x3', '9999999-9@g.puiching.edu.mo')],
    ['the administrator account', school('x4', 'teacher@g.puiching.edu.mo')],
  ])('refuses %s without creating a session', async (_label, claims) => {
    const result = await signIn(claims);
    expect(result.location).toBe('/?login=denied'); expect(result.session).toBeUndefined();
    expect(fixture.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get()).toEqual({ n: 0 });
    expect(member('admin-1').google_sub).toBeNull();
  });

  it('refuses disabled members and emails already bound to another Google account', async () => {
    fixture.sqlite.prepare('UPDATE members SET active = 0 WHERE id = ?').run('member-2');
    expect((await signIn(school('x5', '7654321-0@g.puiching.edu.mo'))).location).toBe('/?login=denied');
    await signIn(school('google-sub-1'));
    expect((await signIn(school('intruder-sub'))).location).toBe('/?login=denied');
    expect(member('member-1').google_sub).toBe('google-sub-1');
  });

  it('binds only one Google account when two first sign-ins race for the same email', async () => {
    const results = await Promise.all([signIn(school('race-a')), signIn(school('race-b'))]);
    expect(results.filter(result => result.location === '/')).toHaveLength(1);
    expect(['race-a', 'race-b']).toContain(member('member-1').google_sub);
    expect(audits('google_link')).toHaveLength(1);
  });

  it('rejects a callback with a forged or missing state without contacting Google', async () => {
    const begun = await start();
    for (const cookie of [begun.cookie, '']) {
      const response = (await handleGoogle(new Request(`${BASE}/api/auth/google/callback?code=c&state=forged`, { headers: cookie ? { cookie } : {} }),
        env, '/api/auth/google/callback', deps(school('s'), { value: begun.nonce })))!;
      expect(response.headers.get('location')).toBe('/?login=expired');
    }
    expect(tokenCalls).toBe(0);
  });

  it('rejects a token whose nonce does not match this sign-in', async () => {
    const result = await signIn(() => ({ sub: 'n1', email: STUDENT_EMAIL, email_verified: true, hd: 'g.puiching.edu.mo', nonce: 'other-nonce' }));
    expect(result.location).toBe('/?login=failed'); expect(member('member-1').google_sub).toBeNull();
  });

  it('reports a cancelled Google consent without contacting Google', async () => {
    const begun = await start();
    const response = (await handleGoogle(new Request(`${BASE}/api/auth/google/callback?error=access_denied&state=${begun.state}`, { headers: { cookie: begun.cookie } }),
      env, '/api/auth/google/callback', deps(school('s'), { value: begun.nonce })))!;
    expect(response.headers.get('location')).toBe('/?login=cancelled'); expect(tokenCalls).toBe(0);
  });

  describe('administrator management of school emails', () => {
    async function adminCookie() {
      const response = await passwordLogin('admin'); expect(response.status).toBe(200);
      return response.headers.get('set-cookie')!.split(';')[0];
    }
    const call = (path: string, cookie: string, method: string, body?: unknown) => handleAuth(new Request(`${BASE}${path}`, { method,
      headers: { 'content-type': 'application/json', origin: BASE, cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env, path);
    async function status(work: Promise<Response | null>) { try { return (await work)!.status; } catch (error) { return (error as Response).status; } }

    it('lists email and link state but never the Google ID', async () => {
      await signIn(school('google-sub-1'));
      const response = await call('/api/admin/members', await adminCookie(), 'GET');
      const text = await response!.text();
      expect(text).not.toContain('google-sub-1'); expect(text).not.toContain('google_sub');
      const listed = (JSON.parse(text) as { members: { studentId: string; email: string | null; googleLinked: boolean }[] }).members;
      expect(listed.find(item => item.studentId === 's12345678')).toMatchObject({ email: STUDENT_EMAIL, googleLinked: true });
      expect(listed.find(item => item.studentId === 's76543210')).toMatchObject({ googleLinked: false });
    });

    it('edits emails in lower case and rejects invalid or duplicate ones', async () => {
      const cookie = await adminCookie();
      const updated = await call('/api/admin/members/member-2', cookie, 'PATCH', { email: ' 7654321-X@G.PUICHING.EDU.MO ' });
      expect(await updated!.json()).toMatchObject({ member: { email: '7654321-x@g.puiching.edu.mo' } });
      expect(await status(call('/api/admin/members/member-2', cookie, 'PATCH', { email: 'not-an-email' }))).toBe(400);
      expect(await status(call('/api/admin/members/member-2', cookie, 'PATCH', { email: STUDENT_EMAIL }))).toBe(409);
    });

    it('creates students without any password and fills the school email from the student ID', async () => {
      const response = await call('/api/admin/members', await adminCookie(), 'POST', { studentId: 's1111111a', name: '新同學', className: '2B' });
      const body = await response!.json() as Record<string, unknown>;
      expect(body).toMatchObject({ member: { email: '1111111-a@g.puiching.edu.mo', mustChangePassword: false } });
      expect(body.initialPassword).toBeUndefined();
      expect(fixture.sqlite.prepare("SELECT password_hash FROM members WHERE student_id = 's1111111a'").get()).toEqual({ password_hash: NO_PASSWORD });
    });

    it('still gives new administrators a one-time initial password', async () => {
      const response = await call('/api/admin/members', await adminCookie(), 'POST', { studentId: 'teacher2', name: '新老師', className: '', role: 'admin' });
      expect(((await response!.json()) as { initialPassword: string }).initialPassword.length).toBeGreaterThanOrEqual(12);
    });

    it('refuses to give a student a password by reset, and clears it when an administrator becomes a student', async () => {
      const cookie = await adminCookie();
      expect(await status(call('/api/admin/members/member-1/reset-password', cookie, 'POST', {}))).toBe(400);
      expect(member('member-1').password_hash).toBe(NO_PASSWORD);
      seed(fixture.sqlite, { id: 'admin-2', student_id: 'teacher2', role: 'admin', must_change_password: 0 });
      expect((await passwordLogin('teacher2')).status).toBe(200);
      expect((await call('/api/admin/members/admin-2', cookie, 'PATCH', { role: 'member' }))!.status).toBe(200);
      expect(member('admin-2')).toMatchObject({ password_hash: NO_PASSWORD, must_change_password: 0 });
      expect((await passwordLogin('teacher2')).status).toBe(401);
    });

    it('unlinks Google, revokes sessions and audits it; members cannot do it', async () => {
      const linked = await signIn(school('google-sub-1'));
      expect(await status(call('/api/admin/members/member-1/unlink-google', linked.session!, 'POST', {}))).toBe(403);
      const response = await call('/api/admin/members/member-1/unlink-google', await adminCookie(), 'POST', {});
      expect(response!.status).toBe(200);
      expect(member('member-1').google_sub).toBeNull(); expect(audits('google_unlink')).toHaveLength(1);
      await expect(requireActor(new Request(`${BASE}/api/x`, { headers: { cookie: linked.session! } }), env)).rejects.toMatchObject({ status: 401 });
      expect(await status(call('/api/admin/members/member-1/unlink-google', await adminCookie(), 'POST', {}))).toBe(409);
      expect((await signIn(school('google-sub-2'))).location).toBe('/');
    });
  });
});

describe('migration 0006 passwordless students', () => {
  it('removes every student password, clears the first-login gate and ends student sessions; administrators keep theirs', () => {
    const { sqlite } = database(['0001_accounts.sql']);
    seed(sqlite, { id: 'member-1', student_id: 's12345678' });
    seed(sqlite, { id: 'admin-1', student_id: 'admin', role: 'admin', must_change_password: 0 });
    for (const [id, memberId] of [['11111111-1111-4111-8111-111111111111', 'member-1'], ['22222222-2222-4222-8222-222222222222', 'admin-1']]) {
      sqlite.prepare('INSERT INTO auth_sessions (id, member_id, session_version, created_at, expires_at) VALUES (?, ?, 1, 1, 9999999999999)').run(id, memberId);
    }
    const adminHash = (sqlite.prepare("SELECT password_hash FROM members WHERE id = 'admin-1'").get() as { password_hash: string }).password_hash;
    sqlite.exec(readFileSync(new URL('../migrations/0006_google_login.sql', import.meta.url), 'utf8'));
    expect(sqlite.prepare("SELECT password_hash, must_change_password, session_version FROM members WHERE id = 'member-1'").get())
      .toEqual({ password_hash: NO_PASSWORD, must_change_password: 0, session_version: 2 });
    expect(sqlite.prepare("SELECT password_hash FROM members WHERE id = 'admin-1'").get()).toEqual({ password_hash: adminHash });
    expect(sqlite.prepare('SELECT member_id FROM auth_sessions').all()).toEqual([{ member_id: 'admin-1' }]);
  });
});

describe('migration 0006 email backfill', () => {
  it('derives school emails only for student IDs of the expected shape', () => {
    const { sqlite } = database(['0001_accounts.sql']);
    for (const [id, studentId, role] of [['a', 's12345678', 'member'], ['b', 's1234567x', 'member'], ['c', 'admin', 'admin'], ['d', 'ST001', 'member']]) {
      sqlite.prepare("INSERT INTO members (id, student_id, name, role, joined_at, password_hash) VALUES (?, ?, 'n', ?, 1, 'h')").run(id, studentId, role);
    }
    sqlite.exec(readFileSync(new URL('../migrations/0006_google_login.sql', import.meta.url), 'utf8'));
    const emails = Object.fromEntries((sqlite.prepare('SELECT id, email FROM members').all() as { id: string; email: string | null }[]).map(row => [row.id, row.email]));
    expect(emails).toEqual({ a: '1234567-8@g.puiching.edu.mo', b: '1234567-x@g.puiching.edu.mo', c: null, d: null });
  });
});
