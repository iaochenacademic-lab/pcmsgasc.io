import { createContext, useContext, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { X, LoaderCircle } from 'lucide-react';
import { errorMessage, textField, useResource } from './api';
import type { Cycle } from './types';

export const ToastContext = createContext<(message: string) => void>(() => {});
const openModals: symbol[] = [];
let beforeModalOverflow = '';
export const useToast = () => useContext(ToastContext);
// Club emblem. Decorative (empty alt) because the club name is always printed beside it or on the page.
export function Logo({ size }: { size: number }) { return <img className="logo" src="/brand/logo-128.png" srcSet="/brand/logo-64.png 64w, /brand/logo-128.png 128w" sizes={`${size}px`} width={size} height={size} alt=""/>; }
export function PageHead({ title, description, children }: { title: string; description?: string; children?: ReactNode }) { return <header className="page-head"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children && <div className="page-actions">{children}</div>}</header>; }
export function Tag({ children, kind = 'outline' }: { children: ReactNode; kind?: 'outline' | 'success' | 'warning' | 'danger' }) { return <span className={`tag tag-${kind}`}>{children}</span>; }
export function Notice({ children, kind = '', title }: { children: ReactNode; kind?: string; title?: string }) { return <div className={`notice ${kind ? `notice-${kind}` : ''}`} role={kind === 'error' ? 'alert' : undefined}>{title && <strong>{title}</strong>}{children}</div>; }
export function Empty({ children = '沒有記錄。' }: { children?: ReactNode }) { return <div className="empty-state"><p>{children}</p></div>; }
export function Loading() { return <div className="loading-state" role="status"><LoaderCircle className="spinner" size={22}/>正在加載…</div>; }
export function DataState({ loading, error, retry, children }: { loading: boolean; error: string; retry?: () => void; children: ReactNode }) { return loading ? <Loading/> : error ? <Notice kind="error"><p>{error}</p>{retry && <button className="button" onClick={retry}>重新加載</button>}</Notice> : <>{children}</>; }
export function Metric({ label, value, note }: { label: string; value: ReactNode; note?: string }) { return <article className="card metric"><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong>{note && <span className="metric-delta">{note}</span>}</article>; }
export function Section({ title, children }: { title: string; children?: ReactNode }) { return <div className="section-heading"><h2>{title}</h2>{children}</div>; }
export function Field({ label, children, hint, full = false }: { label: string; children: ReactNode; hint?: string; full?: boolean }) { return <label className={`field ${full ? 'field-full' : ''}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>; }
export function Form({ onSubmit, children, submit = '保存', className = 'stack', danger = false, disabled = false }: { onSubmit: (data: FormData) => Promise<void>; children: ReactNode; submit?: string; className?: string; danger?: boolean; disabled?: boolean }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const lock = useRef(false);
  async function handle(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (lock.current || disabled) return; const data = new FormData(event.currentTarget); lock.current = true; setBusy(true); setError(''); try { await onSubmit(data); } catch (failure) { setError(errorMessage(failure)); } finally { setBusy(false); lock.current = false; } }
  return <form onSubmit={handle} className={className} aria-busy={busy}><fieldset disabled={busy} className="form-fieldset">{children}</fieldset>{error && <Notice kind="error">{error}</Notice>}<button type="submit" className={`button ${danger ? 'button-danger' : 'button-primary'}`} disabled={busy || disabled}>{busy ? <><LoaderCircle size={16} className="spinner"/>處理中…</> : submit}</button></form>;
}
export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null); const closeRef = useRef(onClose); closeRef.current = onClose; const id = useId();
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null; const token = Symbol('modal'); if (!openModals.length) beforeModalOverflow = document.body.style.overflow; openModals.push(token); document.body.style.overflow = 'hidden';
    const focusable = () => Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]') ?? []).filter(element => element.getClientRects().length > 0);
    (focusable()[0] ?? panel.current)?.focus();
    function key(event: KeyboardEvent) {
      if (openModals.at(-1) !== token) return;
      if (event.key === 'Escape' && !panel.current?.querySelector('[aria-busy="true"]')) closeRef.current();
      if (event.key === 'Tab') { const elements = focusable(); const first = elements[0]; const last = elements[elements.length - 1]; if (!first) { event.preventDefault(); panel.current?.focus(); } else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } }
    }
    document.addEventListener('keydown', key); return () => { document.removeEventListener('keydown', key); const wasTop = openModals.at(-1) === token; openModals.splice(openModals.indexOf(token), 1); if (!openModals.length) document.body.style.overflow = beforeModalOverflow; if (wasTop && before?.isConnected) before.focus(); };
  }, []);
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !panel.current?.querySelector('[aria-busy="true"]')) onClose(); }}><div ref={panel} className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}><div className="modal-head"><h2 id={id}>{title}</h2><button className="icon-button" aria-label="關閉窗口" onClick={() => { if (!panel.current?.querySelector('[aria-busy="true"]')) onClose(); }}><X size={18}/></button></div>{children}</div></div>;
}
export function Confirm({ title, description, onClose, onConfirm, reason = true, submit = '確認' }: { title: string; description: string; onClose: () => void; onConfirm: (reason: string) => Promise<void>; reason?: boolean; submit?: string }) { return <Modal title={title} onClose={onClose}><Form danger submit={submit} onSubmit={async data => { await onConfirm(textField(data, 'reason')); onClose(); }}><Notice kind="warning">{description}</Notice>{reason && <Field label="原因"><textarea className="textarea" name="reason" required minLength={2} maxLength={1000} rows={3}/></Field>}</Form></Modal>; }
// Name of the cycle in progress (第一段, 第二段 or 第三段), for labels that used to say 今段.
export function useActiveCycleName() { return useResource<{ cycles: Cycle[] }>('/api/cycles').data?.cycles.find(cycle => cycle.status === 'active')?.name ?? '本段'; }
export function CyclePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const resource = useResource<{ cycles: Cycle[] }>('/api/cycles');
  return <Field label="查看"><select className="select" value={value} onChange={event => onChange(event.target.value)} disabled={resource.loading}><option value="">{resource.data?.cycles.find(cycle => cycle.status === 'active')?.name ?? '本段'}</option>{resource.data?.cycles.filter(cycle => cycle.status === 'archived').map(cycle => <option key={cycle.id} value={cycle.id}>{cycle.name}（已封存）</option>)}</select>{resource.error && <small role="alert">段列表無法加載。<button type="button" className="link-button" onClick={resource.refresh}>重試</button></small>}</Field>;
}
export function ReasonField({ hint }: { hint?: string }) { return <Field label="原因" hint={hint}><textarea name="reason" className="textarea" required minLength={2} maxLength={1000} rows={2}/></Field>; }
// Student picker: a dropdown whose panel starts with a search box (name, class or account).
export interface PickerMember { id: string; name: string; className: string; studentId?: string; active?: boolean }
export function MemberPicker({ label, members, value, onChange, placeholder = '請選擇學生' }: { label: string; members: PickerMember[]; value: string; onChange: (id: string) => void; placeholder?: string }) {
  const [open, setOpen] = useState(false); const [search, setSearch] = useState(''); const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null); const button = useRef<HTMLButtonElement>(null); const listId = useId();
  const describe = (member: PickerMember) => `${member.name}（${member.className || '—'}）${member.active === false ? '，已停用' : ''}`;
  const term = search.trim().toLowerCase();
  const shown = term ? members.filter(member => [member.name, member.className, member.studentId ?? ''].some(text => text.toLowerCase().includes(term))) : members;
  const selected = members.find(member => member.id === value);
  useEffect(() => {
    if (!open) return;
    function outside(event: MouseEvent) { if (!box.current?.contains(event.target as Node)) setOpen(false); }
    document.addEventListener('mousedown', outside); return () => document.removeEventListener('mousedown', outside);
  }, [open]);
  function toggle() { setSearch(''); setActive(Math.max(0, members.findIndex(member => member.id === value))); setOpen(!open); }
  function choose(member: PickerMember) { onChange(member.id); setOpen(false); button.current?.focus(); }
  function key(event: ReactKeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.min(Math.max(index + (event.key === 'ArrowDown' ? 1 : -1), 0), Math.max(shown.length - 1, 0))); }
    else if (event.key === 'Enter') { event.preventDefault(); if (shown[active]) choose(shown[active]); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); }
  }
  return <div className="field picker" ref={box}><span>{label}</span><button type="button" ref={button} className="select picker-button" aria-haspopup="listbox" aria-expanded={open} onClick={toggle}>{selected ? describe(selected) : <span className="muted">{placeholder}</span>}</button>{open && <div className="picker-panel" onKeyDown={key}><input className="input" autoFocus placeholder="搜索姓名或班級" aria-label={`搜索${label}`} aria-controls={listId} value={search} onChange={event => { setSearch(event.target.value); setActive(0); }}/><ul className="picker-list" role="listbox" id={listId} aria-label={label}>{shown.length ? shown.map((member, index) => <li key={member.id} role="option" aria-selected={member.id === value} className={index === active ? 'picker-active' : undefined} onMouseEnter={() => setActive(index)} onMouseDown={event => { event.preventDefault(); choose(member); }}>{describe(member)}</li>) : <li className="picker-empty">沒有符合的學生</li>}</ul></div>}</div>;
}
