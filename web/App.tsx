import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, ClipboardCheck, FileText, House, LayoutDashboard, Menu, Users, type LucideIcon } from 'lucide-react';
import { ApiError, api, errorMessage } from './api';
import type { Actor } from './types';
import { Account, Login } from './auth';
import { DataState, Logo, Modal, ToastContext } from './ui';
import { Checkin, Credits, Dashboard, Events, RankingsPage, Records } from './student';
import { Members } from './members';
import { LeaveAdmin, MyLeave } from './leave';
import { ClassesAdmin } from './classes';
import { EventsAdmin } from './events';
import { Adjustments, Archives, AuditPage, Decisions, Settings } from './governance';

// Only the phone tab bar keeps icons (short labels, small targets); the sidebar is text only.
interface NavItem { id: string; label: string; short?: string; icon?: LucideIcon }
interface NavGroup { label: string; items: NavItem[] }
const studentNav: NavGroup[] = [
  { label: '', items: [{ id: 'dashboard', label: '首頁', short: '首頁', icon: House }, { id: 'checkin', label: '課堂簽到', short: '簽到', icon: ClipboardCheck }, { id: 'events', label: '活動', short: '活動', icon: CalendarDays }, { id: 'record', label: '我的記錄', short: '記錄', icon: FileText }, { id: 'leaderboard', label: '積分排行榜' }, { id: 'leave', label: '請假' }] },
];
const adminNav: NavGroup[] = [
  { label: '日常', items: [{ id: 'dashboard', label: '總覽', short: '總覽', icon: LayoutDashboard }, { id: 'members', label: '成員管理', short: '成員', icon: Users }, { id: 'sessions', label: '課堂與點名', short: '點名', icon: ClipboardCheck }, { id: 'activities', label: '活動管理', short: '活動', icon: CalendarDays }, { id: 'leave', label: '請假審批' }] },
  { label: '積分', items: [{ id: 'leaderboard', label: '積分排行榜' }, { id: 'record', label: '成員積分記錄' }, { id: 'adjustments', label: '分數修正' }] },
  { label: '段末結算', items: [{ id: 'thresholds', label: '門檻與計分' }, { id: 'decisions', label: '截止待審' }, { id: 'archives', label: '封存與新段' }] },
  { label: '系統', items: [{ id: 'logs', label: '操作記錄與導出' }] },
];
const footerPages: NavItem[] = [{ id: 'account', label: '賬號設置' }, { id: 'credits', label: '關於本站' }];
function NavGroups({ groups, active, navigate }: { groups: NavGroup[]; active: string; navigate: (id: string) => void }) {
  return <>{groups.map(group => <div className="nav-group" key={group.label}>{group.label && <span className="nav-group-label">{group.label}</span>}{group.items.map(({ id, label }) => <button key={id} className="nav-button" onClick={() => navigate(id)} aria-current={active === id ? 'page' : undefined}>{label}</button>)}</div>)}</>;
}
const initialPage = () => window.location.hash.slice(1) || (window.location.pathname === '/checkin' ? 'checkin' : 'dashboard');

export function App() {
  const [user, setUser] = useState<Actor | null>(null); const [ready, setReady] = useState(false); const [error, setError] = useState('');
  const [page, setPage] = useState(initialPage); const [menu, setMenu] = useState(false); const [toast, setToast] = useState(''); const [loggingOut, setLoggingOut] = useState(false);
  const notify = useCallback((message: string) => setToast(message), []);
  const loadUser = useCallback(async () => { setReady(false); setError(''); try { setUser((await api<{ user: Actor }>('/api/auth/me')).user); } catch (failure) { if (!(failure instanceof ApiError && failure.status === 401)) setError(errorMessage(failure)); setUser(null); } finally { setReady(true); } }, []);
  useEffect(() => { void loadUser(); const expired = () => { setUser(null); setToast('登錄已失效，請重新登錄。'); }; window.addEventListener('session-expired', expired); return () => window.removeEventListener('session-expired', expired); }, [loadUser]);
  useEffect(() => { const changed = () => { setPage(initialPage()); setMenu(false); }; window.addEventListener('hashchange', changed); return () => window.removeEventListener('hashchange', changed); }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 6500); return () => clearTimeout(timer); }, [toast]);
  const navigate = (destination: string) => { window.location.hash = destination; setPage(destination); setMenu(false); window.scrollTo({ top: 0 }); requestAnimationFrame(() => document.getElementById('main-content')?.focus()); };
  const logout = async () => { if (loggingOut) return; setLoggingOut(true); try { await api('/api/auth/logout', 'POST', {}); setUser(null); } catch (failure) { notify(errorMessage(failure)); } finally { setLoggingOut(false); } };
  const groups = user?.role === 'admin' ? adminNav : studentNav;
  const nav = [...groups.flatMap(group => group.items), ...footerPages];
  const activePage = (nav.find(item => item.id === page) ?? nav[0]).id;
  const mobileNav = nav.filter(item => item.icon);
  function content() {
    if (!user) return null;
    if (user.mustChangePassword || activePage === 'account') return <Account user={user} onUser={setUser} logout={() => void logout()} forced={user.mustChangePassword}/>;
    switch (activePage) {
      case 'dashboard': return <Dashboard user={user} navigate={navigate}/>;
      case 'checkin': return <Checkin/>;
      case 'events': return <Events/>;
      case 'record': return <Records user={user}/>;
      case 'leaderboard': return <RankingsPage user={user}/>;
      case 'members': return <Members currentUser={user} onUserChanged={loadUser}/>;
      case 'sessions': return <ClassesAdmin/>;
      case 'activities': return <EventsAdmin/>;
      case 'adjustments': return <Adjustments/>;
      case 'thresholds': return <Settings/>;
      case 'decisions': return <Decisions/>;
      case 'archives': return <Archives navigate={navigate}/>;
      case 'logs': return <AuditPage/>;
      case 'leave': return user.role === 'admin' ? <LeaveAdmin/> : <MyLeave/>;
      default: return <Credits/>;
    }
  }
  const forced = !!user?.mustChangePassword;
  const accountLinks = (className: string) => <div className={className}>{!forced && <button className="link-button" onClick={() => navigate('account')}>賬號設置</button>}<button className="link-button" disabled={loggingOut} onClick={() => void logout()}>退出登錄</button>{!forced && <button className="link-button" onClick={() => navigate('credits')}>關於本站</button>}</div>;
  const identity = user && <p className="identity"><strong>{user.name}</strong>{user.role === 'admin' ? '管理員' : user.className}</p>;
  return <ToastContext.Provider value={notify}>{!ready || error ? <main className="startup"><Logo size={48}/><DataState loading={!ready} error={error} retry={() => void loadUser()}><></></DataState></main> : !user ? <Login onUser={setUser}/> : <><a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>跳到正文</a><div className="app-shell"><aside className="sidebar" aria-label="主導航"><div className="brand"><Logo size={36}/><strong>國際議題研習學會</strong></div><nav className="nav-list">{!forced && <NavGroups groups={groups} active={activePage} navigate={navigate}/>}</nav><div className="sidebar-footer">{identity}{accountLinks('account-links')}</div></aside><div className="workspace"><header className="mobile-bar"><Logo size={28}/><span>國際議題研習學會</span>{forced && <button className="link-button" disabled={loggingOut} onClick={() => void logout()}>退出登錄</button>}</header><main id="main-content" tabIndex={-1} key={activePage}>{content()}</main></div>{!forced && <nav className="mobile-nav" aria-label="手機導航">{mobileNav.map(({ id, short, icon: Icon }) => <button key={id} aria-current={id === activePage ? 'page' : undefined} onClick={() => navigate(id)}>{Icon && <Icon/>}{short}</button>)}<button aria-current={mobileNav.some(item => item.id === activePage) ? undefined : 'page'} onClick={() => setMenu(true)} aria-expanded={menu}><Menu/>更多</button></nav>}</div>{menu && <Modal title="全部頁面" onClose={() => setMenu(false)}><nav className="mobile-sheet-list"><NavGroups groups={groups} active={activePage} navigate={navigate}/></nav><div className="sheet-footer">{identity}{accountLinks('account-links')}</div></Modal>}</>}<div className="toast-root" role="status" aria-live="polite" aria-atomic="true">{toast && <div className="toast">{toast}</div>}</div></ToastContext.Provider>;
}
