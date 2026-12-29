import { useEffect, useState, createContext, useContext } from 'react';
import { Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom';
import { api, post } from './api.js';
import { Dashboard, History, Detail, Upload, Timeline, SiteData, AdminDashboard } from './pages.jsx';
import { LiveMonitor, Overview, Alarms, DataAvailability, DemoControls, LiveTopbarMeta } from './monitoring.jsx';

const Auth = createContext(null);
export const useAuth = () => useContext(Auth);

function AuthScreen({ setUser }) {
  const [mode, setMode] = useState('login'), [f, setF] = useState({ name: '', email: '', password: '', confirm: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [show, setShow] = useState(false);
  const signup = mode === 'signup';
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const go = async (e) => {
    e.preventDefault();
    if (busy) return;
    setErr(''); setBusy(true);
    try {
      if (signup && f.password !== f.confirm) throw new Error('Passwords do not match');
      const body = signup ? { name: f.name.trim(), email: f.email.trim(), password: f.password } : { email: f.email.trim(), password: f.password };
      setUser(await post(signup ? '/auth/signup' : '/auth/login', body));
    } catch (x) {
      if (signup) setErr(x.message);
      else setErr(x.status === 429 ? 'Too many attempts, please try again later' : 'Invalid email or password');
      setF((prev) => ({ ...prev, password: '', confirm: '' }));
      setBusy(false);
    }
  };
  const swap = () => { setErr(''); setF((prev) => ({ ...prev, password: '', confirm: '' })); setMode(signup ? 'login' : 'signup'); };
  return (
    <div className="auth">
      <main className="auth-main">
        <form className="auth-card" onSubmit={go} method="post" noValidate>
          <header className="auth-head">
            <div className="auth-brand">
              <b>DPR Portal</b>
            </div>
            <p>{signup ? 'Create an account to continue to DPR Portal' : 'Sign in to continue to DPR Portal'}</p>
          </header>
          {signup && <label className="auth-field">
            <span className="sr-only">Full name</span>
            <input name="name" value={f.name} onChange={set('name')} placeholder="Full name" autoFocus autoComplete="name" autoCapitalize="words" aria-label="Full name" />
          </label>}
          <label className="auth-field">
            <span className="sr-only">Email</span>
            <input name="email" type={signup ? 'email' : 'text'} inputMode="email" value={f.email} onChange={set('email')} placeholder="Email" autoFocus={!signup} autoComplete={signup ? 'email' : 'username'} autoCapitalize="none" spellCheck={false} aria-label="Email" />
          </label>
          <label className="auth-field">
            <span className="sr-only">Password</span>
            <div className="auth-input-wrap">
              <input name="password" type={show ? 'text' : 'password'} value={f.password} onChange={set('password')} placeholder="Password" autoComplete={signup ? 'new-password' : 'current-password'} aria-label="Password" />
              <button type="button" className="auth-eye" onClick={() => setShow(!show)} aria-label="Toggle password visibility"><span className="material-symbols-outlined" aria-hidden="true">{show ? 'visibility_off' : 'visibility'}</span></button>
            </div>
          </label>
          {signup && <label className="auth-field">
            <span className="sr-only">Confirm password</span>
            <input name="confirm" type={show ? 'text' : 'password'} value={f.confirm} onChange={set('confirm')} placeholder="Confirm password" autoComplete="new-password" aria-label="Confirm password" />
          </label>}
          {err && <div className="error" role="alert">{err}</div>}
          <button type="submit" className="auth-submit" disabled={busy} aria-busy={busy}>
            {busy ? 'Please wait…' : signup ? 'Create account' : 'Continue'}
          </button>
        </form>
        <p className="auth-swap">
          {signup ? 'Already registered? ' : "Don't have an account? "}
          <button type="button" className="toggle" onClick={swap}>{signup ? 'Sign in' : 'Sign up'}</button>
        </p>
      </main>
      <footer className="auth-footer">Upper Assam Asset · ICT Operations</footer>
    </div>
  );
}

const DASHBOARD = { to: '/', label: 'Dashboard', icon: 'space_dashboard', end: true };
const MON_ITEMS = [
  { to: '/overview', label: 'Overview', icon: 'monitor_heart' },
  { to: '/live', label: 'Live Monitor', icon: 'sensors' },
  { to: '/alarms', label: 'Alarms', icon: 'notifications_active' },
  { to: '/availability', label: 'Data Availability', icon: 'cloud_done' },
];
const DPR_ITEMS = [
  { to: '/upload', label: 'Upload DPR', icon: 'upload_file' },
  { to: '/history', label: 'History', icon: 'history' },
  { to: '/my-uploads', label: 'My uploads', icon: 'folder_shared' },
  { to: '/timeline', label: 'Timeline', icon: 'timeline' },
];
const GROUP_PATHS = {
  monitoring: ['/overview', '/live', '/alarms', '/availability', '/demo'],
  dpr: ['/upload', '/history', '/my-uploads', '/timeline'],
};

const TITLES = {
  '/': ['Dashboard', 'Production and drilling performance at a glance'],
  '/overview': ['Overview', 'Live monitoring health, alarms and site status (DEMO)'],
  '/live': ['Live Monitor', 'Real-time sensor data across 23 sites'],
  '/alarms': ['Alarms', 'Active, acknowledged and cleared monitoring alarms (DEMO)'],
  '/availability': ['Data Availability', 'Rig RTDMMA and SCADA group data availability'],
  '/demo': ['Demo controls', 'ADMIN-only simulator, fault injection and speed controls'],
  '/upload': ['Upload DPR', 'Submit a new daily progress report workbook'],
  '/history': ['DPR history', 'Every report version, permanently archived'],
  '/my-uploads': ['My uploads', 'Reports submitted from your account'],
  '/timeline': ['Timeline', 'Recent upload and version activity'],
  '/sites': ['Site data', 'Admin editor for production and drilling site data'],
  '/admin': ['Admin dashboard', 'Employee access, activity monitoring and administration'],
};

function pageMeta(pathname) {
  if (pathname.startsWith('/dprs/')) return ['Report detail', 'Immutable record and version history'];
  return TITLES[pathname] || TITLES['/'];
}

function Shell({ user, out }) {
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const isDev = !!user.isDeveloper;
  const isMonitoring = ['/overview', '/live', '/alarms', '/availability'].includes(loc.pathname);
  const groups = [
    { key: 'monitoring', label: 'Live Monitoring', icon: 'sensors', items: [
      ...MON_ITEMS,
      ...(user.role === 'ADMIN' ? [{ to: '/demo', label: 'Demo controls', icon: 'science' }] : []),
    ] },
    { key: 'dpr', label: 'Daily Progress Report', icon: 'description', items: DPR_ITEMS },
  ];
  const inGroup = (paths) => paths.some((p) => loc.pathname === p || loc.pathname.startsWith(p + '/'));
  const [expanded, setExpanded] = useState(() => {
    const init = {};
    for (const [k, paths] of Object.entries(GROUP_PATHS)) if (inGroup(paths)) init[k] = true;
    return init;
  });
  useEffect(() => {
    const key = Object.keys(GROUP_PATHS).find((k) => inGroup(GROUP_PATHS[k]));
    if (key) setExpanded((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, [loc.pathname]);
  const [title, subtitle] = pageMeta(loc.pathname);
  const initials = (user.name || user.employeeId || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const active = (item) => item.end ? loc.pathname === item.to : loc.pathname === item.to || loc.pathname.startsWith(item.to + '/');
  const close = () => setOpen(false);
  const toggle = (key) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  return (
    <div className="app-shell">
      <aside className={'sidebar' + (open ? ' open' : '')}>
        <div className="sidebar-brand">
          <span className="material-symbols-outlined brand-mark" aria-hidden="true">oil_barrel</span>
          <div>
            <b>DPR Portal</b>
            <span>Daily Progress Report</span>
          </div>
        </div>
        <nav className="side-nav">
          <p className="side-label">Workspace</p>
          <NavLink to={DASHBOARD.to} end={DASHBOARD.end} onClick={close}
            className={'nav-item' + (active(DASHBOARD) ? ' active' : '')}>
            <span className="material-symbols-outlined nav-icon" aria-hidden="true">{DASHBOARD.icon}</span>
            <span>{DASHBOARD.label}</span>
          </NavLink>
          {groups.map((g) => {
            const isOpen = !!expanded[g.key];
            const gActive = g.items.some(active);
            return (
              <div className="nav-group" key={g.key}>
                <button type="button" className={'nav-item nav-group-head' + (gActive ? ' active' : '')}
                  onClick={() => toggle(g.key)} aria-expanded={isOpen}>
                  <span className="material-symbols-outlined nav-icon" aria-hidden="true">{g.icon}</span>
                  <span>{g.label}</span>
                  <span className="material-symbols-outlined nav-caret" aria-hidden="true">expand_more</span>
                </button>
                {isOpen && (
                  <div className="nav-sub">
                    {g.items.map((item) => (
                      <NavLink key={item.to} to={item.to} onClick={close}
                        className={'nav-item nav-subitem' + (active(item) ? ' active' : '')}>
                        <span className="material-symbols-outlined nav-icon" aria-hidden="true">{item.icon}</span>
                        <span>{item.label}</span>
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {isDev && (
            <>
              <p className="side-label">Administration</p>
              <NavLink to="/admin" onClick={close}
                className={'nav-item' + (active({ to: '/admin' }) ? ' active' : '')}>
                <span className="material-symbols-outlined nav-icon" aria-hidden="true">admin_panel_settings</span>
                <span>Admin dashboard</span>
                <span className="nav-tag">ADMIN</span>
              </NavLink>
              <NavLink to="/sites" onClick={close}
                className={'nav-item' + (active({ to: '/sites' }) ? ' active' : '')}>
                <span className="material-symbols-outlined nav-icon" aria-hidden="true">database</span>
                <span>Site data</span>
                <span className="nav-tag">ADMIN</span>
              </NavLink>
            </>
          )}
        </nav>
        <div className="side-foot">
          <div className="side-note">
            <span className="material-symbols-outlined" aria-hidden="true">verified_user</span>
            <p>Reports are immutable. Corrections are stored as new versions.</p>
          </div>
          <div className="user-box">
            <span className="avatar">{initials}</span>
            <div className="user-meta">
              <b>{user.name}</b>
              <span>{isDev ? 'Admin' : user.role}</span>
            </div>
            <button className="icon-btn" onClick={out} title="Log out" aria-label="Log out">
              <span className="material-symbols-outlined" aria-hidden="true">logout</span>
            </button>
          </div>
        </div>
      </aside>
      {open && <button className="scrim" aria-label="Close menu" onClick={close} />}
      <div className="app-body">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(!open)} aria-label="Toggle navigation">
            <span className="material-symbols-outlined" aria-hidden="true">menu</span>
          </button>
          <div className="topbar-title">
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
          <div className="topbar-right">
            {isMonitoring ? <LiveTopbarMeta /> : (
              <>
                <span className="topbar-date">
                  <span className="material-symbols-outlined" aria-hidden="true">calendar_today</span>
                  {new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
                <span className="user-chip"><span className="avatar sm">{initials}</span>{user.name}</span>
              </>
            )}
          </div>
        </header>
        <main className="app-main">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/overview" element={<Overview />} />
            <Route path="/live" element={<LiveMonitor user={user} />} />
            <Route path="/alarms" element={<Alarms user={user} />} />
            <Route path="/availability" element={<DataAvailability />} />
            <Route path="/demo" element={(isDev || ['ADMIN', 'DEVELOPER'].includes(user.role)) ? <DemoControls user={user} /> : <Navigate to="/" />} />
            <Route path="/history" element={<History />} />
            <Route path="/my-uploads" element={<History mine />} />
            <Route path="/dprs/:id" element={<Detail />} />
            <Route path="/upload" element={<Upload />} />
            <Route path="/timeline" element={<Timeline />} />
            <Route path="/sites" element={isDev ? <SiteData /> : <Navigate to="/" />} />
            <Route path="/admin" element={isDev ? <AdminDashboard /> : <Navigate to="/" />} />
            <Route path="/employees" element={isDev ? <Navigate to="/admin" replace /> : <Navigate to="/" />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(undefined);
  useEffect(() => { api('/auth/me').then(setUser).catch(() => setUser(null)); }, []);
  if (user === undefined) return <div className="splash"><span className="material-symbols-outlined" aria-hidden="true">oil_barrel</span><p>Loading DPR Portal…</p></div>;
  if (!user) return <AuthScreen setUser={setUser} />;
  const out = async () => { await post('/auth/logout'); setUser(null); };
  return (
    <Auth.Provider value={user}>
      <Shell user={user} out={out} />
    </Auth.Provider>
  );
}
