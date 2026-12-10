import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleBusiness } from '../worker/business';
import type { Actor } from '../worker/env';
import { clubDatabase } from './club-db';

interface Leave { id: string; classId: string | null; classDate: string; classTitle: string | null; status: string; kind: string; source: string; memberName: string }

// Leave by date before a class exists, its settlement when the class is published,
// the same-day limit for leave after class, and the leave CSV exports.
describe('leave ahead of a published class', () => {
  let fixture: ReturnType<typeof clubDatabase>;
  let admin: Actor;
  let student: Actor;
  let other: Actor;
  // 2026-10-16 is a Friday; the school year ends before 2027-07-01.
  const at = (when: string) => vi.setSystemTime(new Date(`${when}+08:00`));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); at('2026-10-16T09:00:00');
    fixture = clubDatabase(); admin = fixture.member('admin', { role: 'admin' }); student = fixture.member('a'); other = fixture.member('b');
  });
  afterEach(() => { fixture?.sqlite.close(); vi.useRealTimers(); });
  async function call<T = { request: Leave; requests: Leave[]; class: { id: string } }>(path: string, method = 'GET', body?: object, actor = admin) {
    const request = new Request(`https://club.test${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
    let response: Response | null;
    try { response = await handleBusiness(request, fixture.env, actor, new URL(request.url).pathname); }
    catch (error) { if (!(error instanceof Response)) throw error; response = error; }
    expect(response).not.toBeNull();
    return { status: response!.status, data: await response!.json() as T };
  }
  const ask = (date: string, actor = student, kind = 'official_leave') => call('/api/leave', 'POST', { date, kind, reason: '模聯會議' }, actor);
  const createClass = async (date: string) => (await call('/api/admin/classes', 'POST', { title: '議題討論', date })).data.class.id;
  const attendance = (classId: string, memberId: string) => fixture.sqlite.prepare('SELECT status,note FROM attendance WHERE class_id=? AND member_id=?').get(classId, memberId);
  async function csv(table: string, actor = admin) {
    const request = new Request(`https://club.test/api/admin/export.csv?table=${table}`);
    let response: Response | null;
    try { response = await handleBusiness(request, fixture.env, actor, '/api/admin/export.csv'); }
    catch (error) { if (!(error instanceof Response)) throw error; response = error; }
    return { status: response!.status, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await response!.arrayBuffer()) };
  }

  it('accepts only future Fridays before July of the school year', async () => {
    expect((await ask('2026-10-22')).status).toBe(400);
    expect((await ask('2026-10-09')).status).toBe(400);
    expect((await ask('2027-07-02')).status).toBe(400);
    expect((await ask('2026-10-2')).status).toBe(400);
    const made = await ask('2027-06-25');
    expect(made.status).toBe(201);
    expect(made.data.request).toMatchObject({ classId: null, classDate: '2027-06-25', classTitle: null, status: 'pending' });
    expect((await ask('2027-06-25')).status).toBe(409);
    expect((await call('/api/leave', 'GET', undefined, student)).data.requests).toMatchObject([{ classDate: '2027-06-25' }]);
    expect((await call('/api/admin/leave')).data.requests).toMatchObject([{ memberName: '測試a', classDate: '2027-06-25' }]);
    expect((await call('/api/leave', 'GET', undefined, other)).data.requests).toEqual([]);
  });

  it('settles approved leave when the class for that date is published', async () => {
    const approved = (await ask('2026-10-23')).data.request.id;
    const waiting = (await ask('2026-10-23', other, 'sick_leave')).data.request.id;
    expect((await call(`/api/admin/leave/${approved}/decision`, 'POST', { approve: true })).status).toBe(200);
    expect(fixture.sqlite.prepare('SELECT COUNT(*) n FROM attendance').get()!.n).toBe(0);
    const id = await createClass('2026-10-23');
    expect(attendance(id, 'a')).toEqual({ status: 'official_leave', note: '模聯會議' });
    expect(attendance(id, 'b')).toBeUndefined();
    expect((await call('/api/admin/leave')).data.requests.map(item => item.classId)).toEqual([id, id]);
    expect((await call(`/api/admin/leave/${waiting}/decision`, 'POST', { approve: true })).status).toBe(200);
    expect(attendance(id, 'b')).toEqual({ status: 'sick_leave', note: '模聯會議' });
  });

  it('lets admins record leave by date and attaches a date to an existing class', async () => {
    const made = await call('/api/admin/leave', 'POST', { memberId: 'b', date: '2026-10-30', kind: 'official_leave', note: '校隊比賽' });
    expect(made.status).toBe(201);
    expect(made.data.request).toMatchObject({ status: 'approved', source: 'admin', classId: null });
    const id = await createClass('2026-10-30');
    expect(attendance(id, 'b')).toEqual({ status: 'official_leave', note: '校隊比賽' });
    const direct = await ask('2026-10-30');
    expect(direct.data.request.classId).toBe(id);
  });

  it('voids leave by date when the day passes without a class', async () => {
    const id = (await ask('2026-10-23')).data.request.id;
    await call(`/api/admin/leave/${id}/decision`, 'POST', { approve: true });
    const pending = (await ask('2026-10-23', other)).data.request.id;
    at('2026-10-23T23:59:00');
    expect((await call('/api/leave', 'GET', undefined, student)).data.requests[0].status).toBe('approved');
    at('2026-10-24T00:00:00');
    expect((await call('/api/leave', 'GET', undefined, student)).data.requests[0].status).toBe('void');
    expect((await call(`/api/admin/leave/${pending}/decision`, 'POST', { approve: true })).status).toBe(409);
    expect((await call(`/api/leave/${pending}/withdraw`, 'POST', {}, other)).status).toBe(404);
    const late = await createClass('2026-10-23');
    expect(attendance(late, 'a')).toBeUndefined();
  });

  it('detaches leave by date when its class is cancelled or moved to another day', async () => {
    const id = (await ask('2026-10-23')).data.request.id;
    await call(`/api/admin/leave/${id}/decision`, 'POST', { approve: true });
    const moved = await createClass('2026-10-23');
    expect(attendance(moved, 'a')).toBeTruthy();
    expect((await call(`/api/admin/classes/${moved}`, 'PATCH', { date: '2026-10-30', reason: '改期' })).status).toBe(200);
    expect(attendance(moved, 'a')).toBeUndefined();
    expect((await call('/api/leave', 'GET', undefined, student)).data.requests[0].classId).toBeNull();
    const replacement = await createClass('2026-10-23');
    expect(attendance(replacement, 'a')).toBeTruthy();
    expect((await call(`/api/admin/classes/${replacement}`, 'PATCH', { status: 'cancelled', reason: '停課' })).status).toBe(200);
    expect((await call('/api/leave', 'GET', undefined, student)).data.requests[0].classId).toBeNull();
  });

  it('refuses approval when the class is published between reading and deciding', async () => {
    const id = (await ask('2026-10-23')).data.request.id;
    const realBatch = fixture.env.DB.batch.bind(fixture.env.DB);
    vi.spyOn(fixture.env.DB, 'batch').mockImplementationOnce(async statements => {
      await createClass('2026-10-23');
      return realBatch(statements);
    });
    expect((await call(`/api/admin/leave/${id}/decision`, 'POST', { approve: true })).status).toBe(409);
    expect((await call('/api/leave', 'GET', undefined, student)).data.requests[0].status).toBe('pending');
  });

  it('takes leave after class only until the end of the class day', async () => {
    const id = await createClass('2026-10-16');
    at('2026-10-16T23:59:00');
    expect((await call('/api/leave', 'POST', { classId: id, kind: 'sick_leave', reason: '發燒' }, student)).status).toBe(201);
    at('2026-10-17T00:00:00');
    expect((await call('/api/leave', 'POST', { classId: id, kind: 'sick_leave', reason: '補請' }, other)).status).toBe(409);
    expect((await call('/api/admin/leave', 'POST', { memberId: 'b', classId: id, kind: 'sick_leave', note: '管理員補登' })).status).toBe(201);
  });

  it('exports leave details and a per-member summary', async () => {
    const id = await createClass('2026-10-16');
    const first = (await call('/api/leave', 'POST', { classId: id, kind: 'sick_leave', reason: '發燒' }, student)).data.request.id;
    await call(`/api/admin/leave/${first}/decision`, 'POST', { approve: true });
    await ask('2026-10-23');
    await ask('2026-10-30', other, 'personal_leave');
    const detail = await csv('leave');
    expect(detail.status).toBe(200);
    expect(detail.text.split('\r\n')[0]).toBe('﻿日期,課堂,姓名,學號,班級,假別,理由,狀態,來源,申請時間,審核時間,審核說明');
    expect(detail.text).toContain('2026-10-16,議題討論,測試a,test-a,測試班,病假,發燒,已批准,學生申請,2026-10-16 09:00,2026-10-16 09:00,\r\n');
    expect(detail.text).toContain('2026-10-23,尚未公布,測試a,test-a,測試班,公假,模聯會議,待審核,學生申請,2026-10-16 09:00,,\r\n');
    const summary = await csv('leaveSummary');
    expect(summary.text.split('\r\n')[0]).toBe('﻿姓名,學號,班級,公假,病假,事假,已批准合計,待審核,已駁回');
    expect(summary.text).toContain('測試a,test-a,測試班,0,1,0,1,1,0\r\n');
    expect(summary.text).toContain('測試b,test-b,測試班,0,0,0,0,1,0\r\n');
    expect((await csv('leave', student)).status).toBe(403);
  });
});
