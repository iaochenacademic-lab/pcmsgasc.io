import { useState } from 'react';
import { api, downloadCsv, formatDate, formatTime, textField, useResource } from './api';
import { DataState, Empty, Field, Form, MemberPicker, Modal, Notice, PageHead, Section, Tag, useToast } from './ui';
import { attendanceLabel } from './student';
import type { Actor, ClubClass, LeaveRequest } from './types';

const leaveKinds = ['sick_leave', 'personal_leave', 'official_leave'] as const;
const statusTag: Record<LeaveRequest['status'], [string, 'warning' | 'success' | 'danger' | 'outline']> = {
  pending: ['待審核', 'warning'], approved: ['已批准', 'success'], rejected: ['已駁回', 'danger'], withdrawn: ['已撤回', 'outline'], void: ['已作廢', 'outline'],
};
function LeaveStatus({ item }: { item: LeaveRequest }) { const [label, kind] = statusTag[item.status]; return <Tag kind={kind}>{label}</Tag>; }
function LeaveDay({ item }: { item: LeaveRequest }) { return <>{formatDate(item.classDate)}<br/><span className="muted">{item.classTitle ?? (item.status === 'void' ? '當天沒有課堂' : '課堂尚未公布')}</span></>; }
function KindSelect() { return <Field label="假別"><select name="kind" className="select" required defaultValue=""><option value="" disabled>請選擇假別</option>{leaveKinds.map(kind => <option key={kind} value={kind}>{attendanceLabel[kind]}</option>)}</select></Field>; }

const macauToday = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
// Fridays from today to the end of June of the school year, as the server accepts them.
function fridays(today: string) {
  const year = Number(today.slice(0, 4)); const end = `${Number(today.slice(5, 7)) >= 7 ? year + 1 : year}-07-01`;
  const day = new Date(`${today}T00:00:00Z`); day.setUTCDate(day.getUTCDate() + ((5 - day.getUTCDay() + 7) % 7));
  const result: string[] = [];
  for (; day.toISOString().slice(0, 10) < end; day.setUTCDate(day.getUTCDate() + 7)) result.push(day.toISOString().slice(0, 10));
  return result;
}
// One choice per published class, then each Friday with no class yet. Values are
// "class:<id>" or "date:<YYYY-MM-DD>". Students may pick a past class only on its own day.
function DaySelect({ classes, student }: { classes: ClubClass[]; student: boolean }) {
  const today = macauToday(); const open = classes.filter(item => item.status !== 'cancelled' && (!student || item.date >= today)).sort((a, b) => a.opensAt - b.opensAt);
  const taken = new Set(open.map(item => item.date)); const dates = fridays(today).filter(date => !taken.has(date));
  return <Field label="課堂或日期"><select name="day" className="select" required defaultValue=""><option value="" disabled>請選擇課堂或日期</option>{open.length > 0 && <optgroup label="已公布的課堂">{open.map(item => <option key={item.id} value={`class:${item.id}`}>{formatDate(item.date)} {item.title}</option>)}</optgroup>}{dates.length > 0 && <optgroup label="其他日期（星期五）">{dates.map(date => <option key={date} value={`date:${date}`}>{formatDate(date)}</option>)}</optgroup>}</select></Field>;
}
function dayFields(data: FormData) { const [type, value] = textField(data, 'day').split(/:(.*)/); return type === 'class' ? { classId: value } : { date: value }; }

export function MyLeave() {
  const requests = useResource<{ requests: LeaveRequest[] }>('/api/leave'); const classes = useResource<{ classes: ClubClass[] }>('/api/classes'); const toast = useToast();
  const [version, setVersion] = useState(0);
  return <><PageHead title="請假"/><div className="grid grid-2"><section className="card"><h2 className="form-title">申請請假</h2><DataState loading={classes.loading} error={classes.error} retry={classes.refresh}><Form key={version} submit="提交申請" onSubmit={async data => { await api('/api/leave', 'POST', { ...dayFields(data), kind: textField(data, 'kind'), reason: textField(data, 'reason') }); setVersion(value => value + 1); requests.refresh(); toast('請假申請已提交，請等候管理員審核。'); }}><DaySelect classes={classes.data?.classes ?? []} student/><KindSelect/><Field label="請假理由"><textarea name="reason" className="textarea" rows={3} required maxLength={1000}/></Field></Form></DataState></section><aside className="card card-subtle"><h2>請假須知</h2><dl className="faq">
    <dt>最晚什麼時候要交？</dt><dd>課前隨時交，課後請在課堂當天之內提交。</dd>
    <dt>請假會扣分嗎？</dt><dd>批准後不會扣分。</dd>
    <dt>可以撤回請假嗎？</dt><dd>在管理員審批前，你可以在下面的記錄裡按“撤回”。</dd>
  </dl></aside></div><Section title="我的申請記錄"/><DataState loading={requests.loading} error={requests.error} retry={requests.refresh}>{requests.data?.requests.length ? <div className="table-wrap"><table><thead><tr><th>課堂</th><th>假別</th><th>理由</th><th>狀態</th><th>審核說明</th><th>操作</th></tr></thead><tbody>{requests.data.requests.map(item => <tr key={item.id}><td><LeaveDay item={item}/></td><td>{attendanceLabel[item.kind]}</td><td className="wrap-cell">{item.reason || '—'}{item.source === 'admin' && <><br/><span className="muted">管理員登記</span></>}</td><td><LeaveStatus item={item}/></td><td className="wrap-cell">{item.decisionNote || '—'}</td><td>{item.status === 'pending' ? <button className="button button-small" onClick={async () => { try { await api(`/api/leave/${encodeURIComponent(item.id)}/withdraw`, 'POST', {}); requests.refresh(); toast('申請已撤回。'); } catch (failure) { toast(failure instanceof Error ? failure.message : '撤回失敗，請重試。'); } }}>撤回</button> : '—'}</td></tr>)}</tbody></table></div> : <Empty>還沒有請假記錄。</Empty>}</DataState></>;
}

export function LeaveAdmin() {
  const requests = useResource<{ requests: LeaveRequest[] }>('/api/admin/leave'); const toast = useToast();
  const [creating, setCreating] = useState(false); const [rejecting, setRejecting] = useState<LeaveRequest | null>(null); const [busy, setBusy] = useState('');
  const pending = requests.data?.requests.filter(item => item.status === 'pending') ?? []; const decided = requests.data?.requests.filter(item => item.status !== 'pending') ?? [];
  async function approve(item: LeaveRequest) {
    if (busy) return; setBusy(item.id);
    try { await api(`/api/admin/leave/${encodeURIComponent(item.id)}/decision`, 'POST', { approve: true }); requests.refresh(); toast(`已批准 ${item.memberName} 的${attendanceLabel[item.kind]}。`); }
    catch (failure) { toast(failure instanceof Error ? failure.message : '批准失敗，請重試。'); } finally { setBusy(''); }
  }
  async function exportCsv(table: string, label: string) {
    if (busy) return; setBusy(table);
    try { await downloadCsv(table, label); toast(`${label}已下載。`); }
    catch (failure) { toast(failure instanceof Error ? failure.message : '導出失敗，請重試。'); } finally { setBusy(''); }
  }
  return <><PageHead title="請假審批"><button className="button" disabled={!!busy} onClick={() => void exportCsv('leave', '請假明細')}>下載請假明細</button><button className="button" disabled={!!busy} onClick={() => void exportCsv('leaveSummary', '請假統計')}>下載請假統計</button><button className="button button-primary" onClick={() => setCreating(true)}>登記請假</button></PageHead><DataState loading={requests.loading} error={requests.error} retry={requests.refresh}><Section title="待審核"><p>{pending.length} 份</p></Section>{pending.length ? <div className="table-wrap"><table><thead><tr><th>學生</th><th>課堂</th><th>假別</th><th>理由</th><th>申請時間</th><th>操作</th></tr></thead><tbody>{pending.map(item => <tr key={item.id}><td>{item.memberName}<br/><span className="muted">{item.className}</span></td><td><LeaveDay item={item}/></td><td>{attendanceLabel[item.kind]}</td><td className="wrap-cell">{item.reason}</td><td className="nowrap">{formatTime(item.createdAt)}</td><td><div className="page-actions"><button className="button button-primary button-small" disabled={!!busy} onClick={() => void approve(item)}>{busy === item.id ? '處理中…' : '批准'}</button><button className="button button-danger button-small" disabled={!!busy} onClick={() => setRejecting(item)}>駁回</button></div></td></tr>)}</tbody></table></div> : <Empty>沒有待審核的請假申請。</Empty>}<Section title="已處理"/>{decided.length ? <div className="table-wrap"><table><thead><tr><th>學生</th><th>課堂</th><th>假別</th><th>理由</th><th>狀態</th><th>處理時間</th></tr></thead><tbody>{decided.map(item => <tr key={item.id}><td>{item.memberName}<br/><span className="muted">{item.className}</span></td><td><LeaveDay item={item}/></td><td>{attendanceLabel[item.kind]}</td><td className="wrap-cell">{item.reason || '—'}{item.decisionNote && <><br/><span className="muted">審核：{item.decisionNote}</span></>}</td><td><LeaveStatus item={item}/>{item.source === 'admin' && <><br/><span className="muted">管理員登記</span></>}</td><td className="nowrap">{item.decidedAt ? formatTime(item.decidedAt) : '—'}</td></tr>)}</tbody></table></div> : <Empty>尚無已處理的請假。</Empty>}</DataState>{creating && <CreateLeave onClose={() => setCreating(false)} onSaved={name => { setCreating(false); requests.refresh(); toast(`已登記 ${name} 的請假。`); }}/>}{rejecting && <Modal title={`駁回 ${rejecting.memberName} 的申請`} onClose={() => setRejecting(null)}><Form danger submit="駁回申請" onSubmit={async data => { await api(`/api/admin/leave/${encodeURIComponent(rejecting.id)}/decision`, 'POST', { approve: false, note: textField(data, 'note') }); setRejecting(null); requests.refresh(); toast('申請已駁回。'); }}><Notice>{formatDate(rejecting.classDate)} {rejecting.classTitle ?? '課堂尚未公布'}，{attendanceLabel[rejecting.kind]}：{rejecting.reason}</Notice><Field label="駁回說明" hint="學生會看到這段說明。"><textarea name="note" className="textarea" rows={3} required minLength={2} maxLength={1000}/></Field></Form></Modal>}</>;
}

function CreateLeave({ onClose, onSaved }: { onClose: () => void; onSaved: (name: string) => void }) {
  const members = useResource<{ members: Actor[] }>('/api/admin/members'); const classes = useResource<{ classes: ClubClass[] }>('/api/admin/classes');
  const students = members.data?.members.filter(member => member.role === 'member' && member.active) ?? []; const [memberId, setMemberId] = useState('');
  return <Modal title="登記請假" onClose={onClose}><DataState loading={members.loading || classes.loading} error={members.error || classes.error} retry={() => { members.refresh(); classes.refresh(); }}><Form submit="登記請假" onSubmit={async data => { if (!memberId) throw new Error('請選擇學生。'); await api('/api/admin/leave', 'POST', { memberId, ...dayFields(data), kind: textField(data, 'kind'), note: textField(data, 'note') }); onSaved(students.find(member => member.id === memberId)?.name ?? '學生'); }}><Notice>用於學生以其他方式請假的情況。課堂已公布的，登記後直接記入出勤；課堂尚未公布的，在課堂公布時記入。</Notice><MemberPicker label="學生" members={students} value={memberId} onChange={setMemberId}/><DaySelect classes={classes.data?.classes ?? []} student={false}/><KindSelect/><Field label="請假說明（選填）"><textarea name="note" className="textarea" rows={2} maxLength={1000}/></Field></Form></DataState></Modal>;
}
