import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { method, credentials: 'same-origin', signal, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new Error('暫時無法連接，請確認網絡後再試。');
  }
  let data: { error?: string };
  try { data = await response.json() as { error?: string }; }
  catch { throw new ApiError('服務器響應無法讀取，請刷新後再試。', response.status); }
  if (!response.ok) {
    if (response.status === 401 && !path.endsWith('/login') && !path.endsWith('/me')) {
      // A wrong current password is also a 401; only invalidate the UI when the session is gone.
      if (path.endsWith('/change-password')) {
        const session = await fetch('/api/auth/me', { credentials: 'same-origin', signal }).catch(() => null);
        if (session?.status === 401) window.dispatchEvent(new Event('session-expired'));
      } else window.dispatchEvent(new Event('session-expired'));
    }
    throw new ApiError(data.error || '操作未能完成，請稍後再試。', response.status);
  }
  return data as T;
}

export function useResource<T>(path: string | null) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ data: T | null; error: string; loading: boolean }>({ data: null, error: '', loading: !!path });
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setState(previous => ({ data: previous.data, error: '', loading: true }));
    api<T>(path, 'GET', undefined, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ data, error: '', loading: false });
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setState({ data: null, error: error.message, loading: false });
    });
    return () => controller.abort();
  }, [path, revision]);
  return { ...state, refresh };
}

export const errorMessage = (error: unknown) => error instanceof Error ? error.message : '操作未能完成，請重試。';
export const query = (cycleId = '', extra: Record<string, string> = {}) => {
  const params = new URLSearchParams(extra);
  if (cycleId) params.set('cycleId', cycleId);
  return params.size ? `?${params}` : '';
};
export const textField = (data: FormData, name: string) => String(data.get(name) ?? '').trim();
export const pointsFromField = (data: FormData, name: string) => {
  const raw = textField(data, name);
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) throw new Error('積分請輸入數字，最多兩位小數。');
  const value = Math.round(Number(raw) * 100);
  if (!Number.isSafeInteger(value)) throw new Error('積分數值過大。');
  return value;
};
export const toTimestamp = (value: string) => {
  if (!value) return null;
  const timestamp = Date.parse(`${value}:00+08:00`);
  if (!Number.isFinite(timestamp)) throw new Error('請輸入有效日期與時間。');
  return timestamp;
};
export const toDateInput = (value: number | null | undefined) => value ? new Date(value + 8 * 3600_000).toISOString().slice(0, 16) : '';
// Dates read like "12月4日" (year only when it is not this year); all times are Macau time (UTC+8).
const macau = (value: number) => new Date(value + 8 * 3600_000);
const monthDay = (year: number, month: number, day: number) => `${year === macau(Date.now()).getUTCFullYear() ? '' : `${year}年`}${month}月${day}日`;
export const formatTime = (value: number | null | undefined, onlyTime = false) => {
  if (!value) return '尚未設置';
  const date = macau(value); const time = date.toISOString().slice(11, 16);
  return onlyTime ? time : `${monthDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())} ${time}`;
};
export const formatDate = (value: string) => { const [year, month, day] = value.split('-').map(Number); return year && month && day ? monthDay(year, month, day) : value; };
export const score = (value: number) => new Intl.NumberFormat('zh-Hant', { maximumFractionDigits: 2 }).format(value / 100);
// Saves an admin CSV export (see worker/club-export.ts) under a dated Chinese file name.
export async function downloadCsv(table: string, label: string, cycleId = '') {
  const response = await fetch(`/api/admin/export.csv${query(cycleId, { table })}`, { credentials: 'same-origin' });
  if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? '導出失敗，請重試。');
  const url = URL.createObjectURL(await response.blob()); const anchor = document.createElement('a');
  anchor.href = url; anchor.download = `${label}-${toDateInput(Date.now()).slice(0, 10)}.csv`; document.body.appendChild(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
