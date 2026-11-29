import { useState } from 'react';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { api } from './api';
import { Field, Form, Logo, Notice, PageHead, useToast } from './ui';
import type { Actor } from './types';

function PasswordInput({ name, autoComplete, minLength }: { name: string; autoComplete: string; minLength?: number }) {
  const [visible, setVisible] = useState(false);
  return <span className="password-input"><input className="input" name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete} minLength={minLength} required/><button type="button" className="password-toggle" aria-label={visible ? '隱藏密碼' : '顯示密碼'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button></span>;
}
const LOGIN_NOTICES: Record<string, { kind: string; text: string }> = {
  denied: { kind: 'error', text: '這個 Google 帳號不能登入學會。請確認使用學校帳號（@g.puiching.edu.mo）；如你是社員仍無法登入，請聯絡管理員。' },
  expired: { kind: 'warning', text: '登入已逾時，請再按一次「使用學校 Google 帳號登入」。' },
  failed: { kind: 'error', text: '暫時無法完成 Google 登入，請稍後再試。' },
  cancelled: { kind: 'warning', text: '已取消 Google 登入。' },
  unavailable: { kind: 'warning', text: 'Google 登入暫時無法使用，請稍後再試或聯絡管理員。' },
};
function takeLoginNotice(): string | null {
  const code = new URLSearchParams(window.location.search).get('login');
  // Drop the one-time code from the address bar so a reload does not repeat it.
  if (code) window.history.replaceState(null, '', window.location.pathname + window.location.hash);
  return code && code in LOGIN_NOTICES ? code : null;
}
function GoogleMark() {
  return <svg className="google-mark" viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>;
}
export function Login({ onUser }: { onUser: (user: Actor) => void }) {
  const [notice] = useState(takeLoginNotice);
  const message = notice ? LOGIN_NOTICES[notice] : null;
  return <main className="auth-page"><section className="auth-panel"><div className="auth-panel-inner"><div className="auth-brand"><Logo size={48}/><span>國際議題研習學會</span></div><h2>登入</h2><p className="muted">社員請使用學校 Google 帳號登入。</p>
    {message && <Notice kind={message.kind}>{message.text}</Notice>}
    <a className="button google-button" href="/api/auth/google/start"><GoogleMark/>使用學校 Google 帳號登入</a>
    <p className="muted auth-hint">請選擇 @g.puiching.edu.mo 結尾的帳號。</p>
    <details className="password-login"><summary>管理員登入</summary>
      <Form submit="登入學會" onSubmit={async data => { const result = await api<{ user: Actor }>('/api/auth/login', 'POST', { studentId: String(data.get('studentId')).trim(), password: String(data.get('password')) }); onUser(result.user); }}><Field label="管理帳號"><input className="input" name="studentId" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={64} required placeholder="請輸入管理帳號"/></Field><Field label="密碼"><PasswordInput name="password" autoComplete="current-password"/></Field></Form>
    </details>
    <div className="auth-help"><ShieldCheck size={20}/><p>只有學會名單內的學校帳號可以登入。<br/>無法登入時，請聯絡指導老師協助。</p></div></div></section></main>;
}
export function PasswordForm({ user, onUser }: { user: Actor; onUser: (user: Actor) => void }) {
  const toast = useToast(); const [version, setVersion] = useState(0);
  return <Form key={version} submit="更新密碼" onSubmit={async data => {
    const password = String(data.get('newPassword') ?? '');
    if (password !== String(data.get('confirmPassword'))) throw new Error('兩次新密碼不一致，請重新確認。');
    if (password.length < 12 || new TextEncoder().encode(password).length > 72) throw new Error('新密碼至少 12 個字元，中文與其他字元合計不可超過 72 位元組。');
    const result = await api<{ user: Actor }>('/api/auth/change-password', 'POST', { currentPassword: String(data.get('currentPassword')), newPassword: password });
    onUser(result.user); setVersion(value => value + 1); toast('密碼已更新，其他裝置的登入已登出。');
  }}><input type="text" autoComplete="username" value={user.studentId} readOnly className="visually-hidden" tabIndex={-1} aria-hidden="true"/><Field label="目前密碼"><PasswordInput name="currentPassword" autoComplete="current-password"/></Field><Field label="新密碼" hint="至少 12 個字元。可使用空白及中文，總長度最多 72 位元組。"><PasswordInput name="newPassword" autoComplete="new-password" minLength={12}/></Field><Field label="再次輸入新密碼"><PasswordInput name="confirmPassword" autoComplete="new-password" minLength={12}/></Field></Form>;
}
export function Account({ user, onUser, logout, forced = false }: { user: Actor; onUser: (user: Actor) => void; logout: () => void; forced?: boolean }) {
  const google = !forced && user.role === 'member';
  return <><PageHead title={forced ? '先設定你的新密碼' : '帳號設定'} description={forced ? '這是首次登入，請先更換初始密碼，即可進入學會。' : google ? '你使用學校 Google 帳號登入學會。' : '管理登入密碼，保護你的個人紀錄。'}/><div className="grid grid-2"><section className="card">{google
    ? <><h2 className="form-title">登入方式</h2><Notice kind="success" title="使用學校 Google 帳號登入">學生帳號不設密碼。此裝置會保持登入，直到你按「登出帳號」。</Notice><p className="muted">在共用電腦上使用後，請記得登出。如需更換綁定的 Google 帳號，請聯絡管理員。</p></>
    : <><SectionTitle/>{forced && <Notice kind="warning">為保護帳號，完成改密前無法使用其他功能。</Notice>}<PasswordForm user={user} onUser={onUser}/></>}</section><aside className="card"><h2>{user.name}</h2><dl className="detail-list"><div><dt>學號／帳號</dt><dd>{user.studentId}</dd></div><div><dt>班別</dt><dd>{user.className || '—'}</dd></div><div><dt>身份</dt><dd>{user.role === 'admin' ? '管理員' : '學生'}</dd></div></dl><p className="muted">密碼更新後，其他裝置需重新登入。姓名或班別需要更正時，請聯絡管理員。</p><button className="button" onClick={logout}>登出帳號</button></aside></div></>;
}
function SectionTitle() { return <h2 className="form-title">變更密碼</h2>; }
