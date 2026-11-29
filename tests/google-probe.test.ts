import { describe, expect, it } from 'vitest';
import probe, { checkClaims, schoolEmailFormat } from '../probes/google-login/index';

const env = { GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'not-a-real-secret', PROBE_SECRET: 'x'.repeat(48) };
const base = 'https://probe.example.workers.dev';

describe('school email format', () => {
  it('accepts seven digits, a dash and a final digit or letter on the school domain', () => {
    expect(schoolEmailFormat('1234567-8@g.puiching.edu.mo')).toBe(true);
    expect(schoolEmailFormat('1234567-x@g.puiching.edu.mo')).toBe(true);
    expect(schoolEmailFormat('1234567-X@G.PUICHING.EDU.MO')).toBe(true);
  });
  it('rejects other shapes and domains', () => {
    expect(schoolEmailFormat('s12345678@g.puiching.edu.mo')).toBe(false);
    expect(schoolEmailFormat('1234567-8@gmail.com')).toBe(false);
    expect(schoolEmailFormat('1234567-8@g.puiching.edu.mo.evil.com')).toBe(false);
  });
});

describe('ID token claim checks', () => {
  const good = { nonce: 'n1', hd: 'g.puiching.edu.mo', email: '1234567-8@g.puiching.edu.mo', email_verified: true };
  it('reports a school account', () => {
    expect(checkClaims(good, 'n1')).toEqual({ hd: 'g.puiching.edu.mo', schoolDomain: true, emailVerified: true, emailFormat: true });
  });
  it('throws when the nonce does not match', () => {
    expect(() => checkClaims(good, 'other')).toThrow();
    expect(() => checkClaims({ ...good, nonce: undefined }, 'n1')).toThrow();
  });
  it('reports a personal account without hd', () => {
    expect(checkClaims({ nonce: 'n1', email: 'someone@gmail.com', email_verified: true }, 'n1'))
      .toEqual({ hd: null, schoolDomain: false, emailVerified: true, emailFormat: false });
  });
  it('does not trust an unverified email or a non-string hd', () => {
    expect(checkClaims({ ...good, email_verified: false, hd: 42 }, 'n1'))
      .toEqual({ hd: null, schoolDomain: false, emailVerified: false, emailFormat: true });
  });
});

describe('probe HTTP flow', () => {
  it('starts Google sign-in with PKCE, state, nonce and a short-lived private cookie', async () => {
    const response = await probe.fetch(new Request(`${base}/start`), env);
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get('location')!);
    expect(location.origin + location.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(location.searchParams.get('client_id')).toBe(env.GOOGLE_CLIENT_ID);
    expect(location.searchParams.get('redirect_uri')).toBe(`${base}/callback`);
    expect(location.searchParams.get('scope')).toBe('openid email');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('hd')).toBe('g.puiching.edu.mo');
    for (const name of ['state', 'nonce', 'code_challenge']) expect(location.searchParams.get(name)?.length).toBeGreaterThan(20);
    const cookie = response.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^__Host-google_probe=/);
    expect(cookie).toContain('Secure'); expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('SameSite=Lax'); expect(cookie).toContain('Max-Age=300');
    expect(cookie).not.toContain(location.searchParams.get('state')!);
  });
  it('rejects a callback without the matching state cookie and clears the cookie', async () => {
    const response = await probe.fetch(new Request(`${base}/callback?code=abc&state=forged`), env);
    expect(response.status).toBe(400);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
  });
  it('shows a whitelisted Google error code without echoing other input', async () => {
    const response = await probe.fetch(new Request(`${base}/callback?error=admin_policy_enforced`), env);
    expect(await response.text()).toContain('admin_policy_enforced');
    const hostile = await probe.fetch(new Request(`${base}/callback?error=%3Cscript%3E`), env);
    expect(await hostile.text()).not.toContain('<script>');
  });
  it('serves a privacy policy page for the Google branding settings', async () => {
    const response = await probe.fetch(new Request(`${base}/privacy`), env);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('隱私');
    expect(text).toContain('不會保存');
  });
  it('sends strict security headers on pages', async () => {
    const response = await probe.fetch(new Request(`${base}/`), env);
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
