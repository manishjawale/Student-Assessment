import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { get, post, setAuthLost, setToken, hasToken } from './api.js'
import { AppCtx, Field, Spinner, navigate } from './ui.jsx'
import Dashboard from './pages/Dashboard.jsx'
import MarksEntry from './pages/MarksEntry.jsx'
import EntryForm from './pages/EntryForm.jsx'
import Records from './pages/Records.jsx'
import RecordDetail from './pages/RecordDetail.jsx'
import Approvals from './pages/Approvals.jsx'
import Results from './pages/Results.jsx'
import { Reports, ReportView } from './pages/Reports.jsx'
import Search from './pages/Search.jsx'
import Subjects from './pages/Subjects.jsx'
import Amendments from './pages/Amendments.jsx'
import { Users, Settings, Audit } from './pages/Admin.jsx'

const NAV = {
  deo: [['/dashboard', 'Dashboard'], ['/marks', 'Marks Entry'], ['/entry/new', 'Enrol / Full Entry'], ['/records', 'All Records'], ['/search', 'Search']],
  hof: [['/dashboard', 'Dashboard'], ['/records', 'Pen Picture Queue'], ['/search', 'Search']],
  coe: [['/dashboard', 'Dashboard'], ['/approvals', 'Approvals'], ['/marks', 'Marks Entry'], ['/entry/new', 'Enrol / Full Entry'], ['/records', 'All Records'], ['/results', 'Results'],
    ['/amendments', 'Corrections'], ['/reports', 'Reports & Print'], ['/search', 'Search'], ['/subjects', 'Subjects'], ['/settings', 'Masters & Templates']],
  dcci: [['/dashboard', 'Dashboard'], ['/approvals', 'Final Approval'], ['/records', 'All Records'], ['/search', 'Search']],
  admin: [['/dashboard', 'Dashboard'], ['/subjects', 'Subjects'], ['/marks', 'Marks Entry'], ['/entry/new', 'Enrol / Full Entry'], ['/records', 'All Records'], ['/results', 'Results'],
    ['/search', 'Search'], ['/amendments', 'Corrections'], ['/users', 'Users & Roles'], ['/settings', 'Masters & Settings'], ['/audit', 'Audit Trail']],
}

function useHashPath() {
  const read = () => window.location.hash.replace(/^#/, '') || '/dashboard'
  const [path, setPath] = useState(read)
  useEffect(() => { const f = () => { setPath(read()); window.scrollTo(0, 0) }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }, [])
  return path
}

function Route({ path }) {
  const p = path.split('?')[0].split('/').filter(Boolean)
  const id = p[1] && /^\d+$/.test(p[1]) ? +p[1] : null
  switch (p[0]) {
    case 'dashboard': return <Dashboard />
    case 'marks': return <MarksEntry />
    case 'entry': return <EntryForm key={path} id={id} />
    case 'amend': return <EntryForm key={path} id={id} amend />
    case 'records': return id ? <RecordDetail key={id} id={id} /> : <Records />
    case 'approvals': return <Approvals />
    case 'results': return <Results />
    case 'reports': return id ? <ReportView key={id} id={id} /> : <Reports />
    case 'search': return <Search />
    case 'subjects': return <Subjects />
    case 'amendments': return <Amendments />
    case 'users': return <Users />
    case 'settings': return <Settings />
    case 'audit': return <Audit />
    default: return <div className="banner b-warn">Page not found.</div>
  }
}

export default function App() {
  const [user, setUser] = useState(null)
  const [meta, setMeta] = useState(null)
  const [booting, setBooting] = useState(hasToken())
  const [toastMsg, setToastMsg] = useState(null)
  const path = useHashPath()

  const toast = useCallback((m) => { setToastMsg(m); clearTimeout(window.__toastT); window.__toastT = setTimeout(() => setToastMsg(null), 3800) }, [])
  const loadMeta = useCallback(() => get('/meta').then(setMeta), [])
  const signOut = useCallback(async (reason) => {
    try { if (hasToken()) await post('/auth/logout') } catch { /* already gone */ }
    setToken(null); setUser(null); setMeta(null); if (reason) toast(reason)
  }, [toast])

  useEffect(() => { setAuthLost((msg) => { setToken(null); setUser(null); setMeta(null); toast(msg || 'Signed out') }) }, [toast])
  useEffect(() => {
    if (!hasToken()) return
    get('/auth/me').then(({ user }) => { setUser(user); return loadMeta() }).catch(() => setToken(null)).finally(() => setBooting(false))
  }, [loadMeta])

  // client-side inactivity timeout (the server enforces it too)
  useEffect(() => {
    if (!user || !meta) return
    let last = Date.now()
    const touch = () => { last = Date.now() }
    const evs = ['click', 'keydown', 'input']
    evs.forEach((e) => document.addEventListener(e, touch, true))
    const t = setInterval(() => { if (Date.now() - last > meta.params.session_timeout_min * 60000) signOut(`Session timed out after ${meta.params.session_timeout_min} minutes of inactivity`) }, 20000)
    return () => { clearInterval(t); evs.forEach((e) => document.removeEventListener(e, touch, true)) }
  }, [user, meta, signOut])

  const ctx = useMemo(() => ({ user, meta, toast, reloadMeta: loadMeta }), [user, meta, toast, loadMeta])

  let body
  if (booting) body = <Spinner />
  else if (!user) body = <Login onDone={(u) => { setUser(u); loadMeta(); if (!window.location.hash) navigate('/dashboard') }} />
  else if (user.must_change_password) body = <ChangePassword forced onDone={() => setUser({ ...user, must_change_password: false })} onSignOut={() => signOut()} />
  else if (!meta) body = <Spinner />
  else {
    const nav = NAV[user.role] || []
    const section = '/' + (path.split('?')[0].split('/')[1] || 'dashboard')
    body = (
      <>
        <div className="top">
          <img src="/logo-right.png" alt="" />
          <div><div className="t1">Individual Assessment Report System</div><div className="t2">Military Institute of Technology</div></div>
          <div className="sp" />
          <div className="who"><b>{user.name}</b>{user.role_label}</div>
          <button className="btn sm" onClick={() => signOut()}>Sign out</button>
        </div>
        <div className="shell">
          <nav className="side">
            <div className="role">Signed in as<br /><b>{user.role_label}</b></div>
            {nav.map(([p, l]) => <a key={p} href={'#' + p} className={(p === section || (p === '/entry/new' && section === '/entry')) ? 'on' : ''}>{l}</a>)}
            <a href="#/password" className={section === '/password' ? 'on' : ''}>Change password</a>
          </nav>
          <main>{section === '/password' ? <ChangePassword onDone={() => navigate('/dashboard')} /> : <Route path={path} />}</main>
        </div>
      </>
    )
  }
  return (
    <AppCtx.Provider value={ctx}>
      {body}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </AppCtx.Provider>
  )
}

function Login({ onDone }) {
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { const r = await post('/auth/login', { login, password }); setToken(r.token); onDone(r.user) } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <div className="login">
      <div className="l">
        <div className="logos"><img src="/logo-left.png" alt="Jointness crest" /><img src="/logo-right.png" alt="MIT crest" /></div>
        <div><div style={{ opacity: 0.8, fontWeight: 600 }}>Military Institute of Technology</div><h1>Individual Assessment Report System</h1></div>
        <p style={{ maxWidth: '50ch', opacity: 0.9, margin: 0 }}>Subject master, semester-wise marks entry, HOF pen picture, COE approval with two-factor, DC&CI final approval and report printing by the COE.</p>
        <div className="flow">{['Subject master', 'Semester marks', 'Final marks', 'HOF pen picture', 'COE (2FA)', 'DC&CI', 'Report'].map((s) => <span key={s}>{s}</span>)}</div>
      </div>
      <form className="r" onSubmit={submit}>
        <h2 style={{ margin: 0 }}>Sign in</h2>
        <Field id="lg" label="Login"><input id="lg" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} autoFocus /></Field>
        <Field id="pw" label="Password" error={err}><input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <button className="btn pri" disabled={busy || !login || !password}>Sign in</button>
        <p className="small mute">Accounts are created by the Super Admin. Repeated failed attempts lock the account.</p>
      </form>
    </div>
  )
}

function ChangePassword({ forced, onDone, onSignOut }) {
  const [f, setF] = useState({ current: '', new: '', confirm: '' })
  const [err, setErr] = useState('')
  const [ok, setOk] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setErr('')
    if (f.new !== f.confirm) return setErr('New passwords do not match')
    try { await post('/auth/change-password', { current: f.current, new: f.new }); setOk(true); setTimeout(onDone, 900) } catch (x) { setErr(x.message) }
  }
  const box = (
    <form className="card" onSubmit={submit} style={{ maxWidth: 460, margin: forced ? '60px auto' : 0 }}>
      <h2>{forced ? 'Set a new password' : 'Change password'}</h2>
      {forced && <p className="mute small">Your password must be changed before you continue (first login, reset by the Super Admin, or expired).</p>}
      <div className="fgrid" style={{ gridTemplateColumns: '1fr' }}>
        <Field id="c1" label="Current password"><input id="c1" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
        <Field id="c2" label="New password" hint="At least 12 characters with upper and lower case, a digit and a special character"><input id="c2" type="password" autoComplete="new-password" value={f.new} onChange={(e) => setF({ ...f, new: e.target.value })} /></Field>
        <Field id="c3" label="Confirm new password" error={err}><input id="c3" type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
      </div>
      {ok && <div className="banner b-ok" style={{ marginTop: 12 }}>Password changed.</div>}
      <div className="actions" style={{ marginTop: 12 }}><button className="btn pri">Save password</button>{forced && <button type="button" className="btn" onClick={onSignOut}>Sign out</button>}</div>
    </form>
  )
  return box
}
