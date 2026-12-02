import { describe, expect, it } from 'vitest';
import { canonicalRedirect, checkWriteRequest, protectResponse } from '../worker/http';

describe('canonical host', () => {
  it('permanently redirects www to the bare domain, keeping path and query', () => {
    const response = canonicalRedirect(new Request('https://www.pcmun.org/api/auth/google/start?x=1'));
    expect(response?.status).toBe(301);
    expect(response?.headers.get('location')).toBe('https://pcmun.org/api/auth/google/start?x=1');
  });
  it('leaves the bare domain and other hosts alone', () => {
    for (const url of ['https://pcmun.org/', 'https://pcmsgasc-club.example.workers.dev/', 'http://localhost:8787/', 'http://127.0.0.1:8787/x']) expect(canonicalRedirect(new Request(url))).toBeNull();
  });
  it('upgrades plain http to https (and drops www) in one hop, so sign-in uses the registered https address', () => {
    for (const [from, to] of [
      ['http://pcmun.org/api/auth/google/start', 'https://pcmun.org/api/auth/google/start'],
      ['http://www.pcmun.org/?a=1', 'https://pcmun.org/?a=1'],
      ['http://pcmsgasc-club.example.workers.dev/', 'https://pcmsgasc-club.example.workers.dev/'],
    ]) {
      const response = canonicalRedirect(new Request(from));
      expect(response?.status).toBe(301); expect(response?.headers.get('location')).toBe(to);
    }
  });
});

describe('HTTP boundary', () => {
  it('rejects cross-site writes before any data changes', async () => {
    const req = new Request('https://club.example/api/checkin', { method: 'POST', headers: { Origin: 'https://attacker.example', 'Content-Type': 'application/json' }, body: '{}' });
    await expect(checkWriteRequest(req)).rejects.toMatchObject({ status: 403 });
  });
  it('requires an exact origin even with a similar hostname', async () => {
    const req = new Request('https://club.example/api/checkin', { method: 'POST', headers: { Origin: 'https://club.example.attacker.org', 'Content-Type': 'application/json' }, body: '{}' });
    await expect(checkWriteRequest(req)).rejects.toMatchObject({ status: 403 });
  });
  it('rejects unauthenticated-form content type and missing origin', async () => {
    await expect(checkWriteRequest(new Request('https://club.example/api/checkin', {method:'POST',body:'x=1'}))).rejects.toMatchObject({status:403});
    await expect(checkWriteRequest(new Request('https://club.example/api/checkin', {method:'POST',headers:{Origin:'https://club.example'},body:'x=1'}))).rejects.toMatchObject({status:415});
  });
  it('bounds chunked JSON request bodies without trusting content-length', async () => {
    const req = new Request('https://club.example/api/checkin', {method:'POST',headers:{Origin:'https://club.example','Content-Type':'application/json'},body:'x'.repeat(65537)});
    await expect(checkWriteRequest(req)).rejects.toMatchObject({status:413});
  });
  it('preserves a valid body for the actual route handler', async () => {
    const req = new Request('https://club.example/api/checkin', {method:'POST',headers:{Origin:'https://club.example','Content-Type':'application/json'},body:'{"code":"123456"}'});
    const checked = await checkWriteRequest(req);
    expect(await checked.json()).toEqual({code:'123456'});
  });
  it('makes private responses uncacheable and blocks framing', () => {
    const res = protectResponse(Response.json({ok:true}), true);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });
  it('tells browsers to keep using https for a year', () => {
    expect(protectResponse(new Response('page'), false).headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
  });
});
