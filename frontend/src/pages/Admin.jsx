import React, { useEffect, useState } from 'react'
import { get, post, put, qs } from '../api.js'
import { ErrorBox, Field, Modal, Select, Spinner, fmt, useApp, useLoad } from '../ui.jsx'

/* ---------- Users & roles (Super Admin) ---------- */
export function Users() {
  const { meta, toast } = useApp()
  const { data, error, loading, reload } = useLoad(() => get('/users'), [])
  const [add, setAdd] = useState(false)
  const [temp, setTemp] = useState(null)
  if (loading) return <Spinner />
  if (error) return <ErrorBox error={error} />
  return (
    <>
      <div className="head"><div><h1>Users & roles</h1><div className="mute">Central data entry operators work for the COE and Super Admin. HOF users are bound to one division.</div></div><button className="btn pri" onClick={() => setAdd(true)}>+ Add user</button></div>
      <div className="card"><div className="scroll"><table className="stack"><thead><tr><th>Name</th><th>Login</th><th>Role</th><th>Status</th><th /></tr></thead>
        <tbody>{data.rows.map((u) => <tr key={u.id}><td><b>{u.name}</b></td><td>{u.login}</td><td>{u.role_label}</td>
          <td>{u.active ? <span className="pill p-ok">Active</span> : <span className="pill p-bad">Inactive</span>}{u.locked && <span className="pill p-warn"> Locked</span>}</td>
          <td><div className="actions"><button className="btn sm" onClick={async () => { try { await post(`/users/${u.id}/toggle`); reload() } catch (e) { toast(e.message) } }}>{u.active ? 'Deactivate' : 'Activate'}</button>
            <button className="btn sm" onClick={async () => { try { const r = await post(`/users/${u.id}/reset-password`); setTemp({ login: u.login, pw: r.temporary_password }); reload() } catch (e) { toast(e.message) } }}>Reset password</button></div></td></tr>)}</tbody></table></div></div>
      {add && <AddUser onClose={() => setAdd(false)} onDone={(login, pw) => { setAdd(false); setTemp({ login, pw }); reload() }} services={meta.services} />}
      {temp && <Modal title="Temporary password" onClose={() => setTemp(null)}>
        <p>Give this password to <b>{temp.login}</b> securely. It is shown only once; the user must change it at first login.</p>
        <div className="temp-pw">{temp.pw}</div>
        <div className="actions" style={{ justifyContent: 'flex-end', marginTop: 14 }}><button className="btn pri" onClick={() => setTemp(null)}>Done</button></div>
      </Modal>}
    </>
  )
}
function AddUser({ onClose, onDone, services }) {
  const [f, setF] = useState({ name: '', login: '', role: 'deo', division: '', mobile: '', email: '' })
  const [err, setErr] = useState('')
  const save = async () => { try { const r = await post('/users', f); onDone(f.login, r.temporary_password) } catch (e) { setErr(e.message) } }
  return (
    <Modal title="Add user" onClose={onClose}>
      <div className="fgrid">
        <Field id="n1" label="Full name" req><input id="n1" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field id="n2" label="Login" req><input id="n2" value={f.login} onChange={(e) => setF({ ...f, login: e.target.value })} /></Field>
        <Field id="n3" label="Role" req><Select id="n3" value={f.role} onChange={(v) => setF({ ...f, role: v })} placeholder={null} options={[['deo', 'Central Data Entry Operator'], ['hof', 'HOF'], ['coe', 'COE'], ['dcci', 'DC&CI'], ['admin', 'Super Admin']]} /></Field>
        <Field id="n4" label="Division (HOF only)"><Select id="n4" value={f.division} onChange={(v) => setF({ ...f, division: v })} options={services} placeholder="—" /></Field>
        <Field id="n5" label="Mobile (for OTP)"><input id="n5" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} /></Field>
        <Field id="n6" label="E-mail"><input id="n6" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      </div>
      {err && <div className="err-box" style={{ marginTop: 8 }}>{err}</div>}
      <div className="actions" style={{ justifyContent: 'flex-end', marginTop: 14 }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn pri" onClick={save}>Create user</button></div>
    </Modal>
  )
}

/* ---------- Masters, criteria, templates, parameters ---------- */
export function Settings() {
  const { user, meta, toast, reloadMeta } = useApp()
  const admin = user.role === 'admin'
  const lines = (a) => (a || []).join('\n')
  const split = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean)
  const [m, setM] = useState(() => ({ batches: lines(meta.batches), semesters: lines(meta.semesters.map((s) => s.name)),
    ...Object.fromEntries(meta.services.flatMap((s) => [['ranks:' + s, lines(meta.ranks[s])], ['corps:' + s, lines(meta.corps[s])]])) }))
  const [courses, setCourses] = useState(meta.courses.map((c) => ({ ...c, active: !!+c.active })))
  const [newCourse, setNewCourse] = useState({ code: '', name: '', copy: '' })
  const params = useLoad(() => get('/settings'), [])
  const [p, setP] = useState(null)
  useEffect(() => { if (params.data) setP(params.data) }, [params.data])
  const pen = useLoad(() => get('/pen-templates'), [])
  const [pt, setPt] = useState(null)
  useEffect(() => { if (pen.data) setPt(pen.data) }, [pen.data])
  const tpl = useLoad(() => get('/report-template'), [])
  const [t, setT] = useState(null)
  useEffect(() => { if (tpl.data) setT(tpl.data) }, [tpl.data])
  const run = (fn, msg) => async () => { try { await fn(); toast(msg); reloadMeta() } catch (e) { toast(e.message) } }

  const saveMasters = run(() => put('/masters', {
    courses: [...courses, ...(newCourse.code ? [{ code: newCourse.code, name: newCourse.name || newCourse.code, active: true, copy_subjects_from: newCourse.copy || null }] : [])],
    batches: split(m.batches), semesters: split(m.semesters),
    ranks: Object.fromEntries(meta.services.map((s) => [s, split(m['ranks:' + s])])), corps: Object.fromEntries(meta.services.map((s) => [s, split(m['corps:' + s])])),
  }).then(() => setNewCourse({ code: '', name: '', copy: '' })), 'Master data saved')

  const num = (k, l) => <Field key={k} id={'p-' + k} label={l}><input id={'p-' + k} inputMode="numeric" value={p?.[k] ?? ''} onChange={(e) => setP({ ...p, [k]: e.target.value })} /></Field>
  return (
    <>
      <div className="head"><div><h1>{admin ? 'Masters & settings' : 'Masters & templates'}</h1><div className="mute">Subjects are managed on the Subjects page.</div></div></div>
      <div className="card"><h2>Courses</h2>
        <div className="scroll"><table><thead><tr><th>Code</th><th>Name</th><th>Active</th></tr></thead><tbody>{courses.map((c, i) => <tr key={c.id}><td><b>{c.code}</b></td>
          <td><input aria-label={'Name of ' + c.code} value={c.name} onChange={(e) => setCourses(courses.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></td>
          <td><input type="checkbox" aria-label={'Active ' + c.code} checked={c.active} onChange={(e) => setCourses(courses.map((x, j) => j === i ? { ...x, active: e.target.checked } : x))} style={{ width: 22, minHeight: 22 }} /></td></tr>)}</tbody></table></div>
        <div className="fgrid" style={{ marginTop: 10 }}>
          <Field id="nc1" label="New course code"><input id="nc1" value={newCourse.code} onChange={(e) => setNewCourse({ ...newCourse, code: e.target.value.toUpperCase() })} /></Field>
          <Field id="nc2" label="New course name"><input id="nc2" value={newCourse.name} onChange={(e) => setNewCourse({ ...newCourse, name: e.target.value })} /></Field>
          <Field id="nc3" label="Copy subjects from"><Select id="nc3" value={newCourse.copy} onChange={(v) => setNewCourse({ ...newCourse, copy: v })} options={meta.courses.map((c) => [c.id, c.code])} placeholder="— none —" /></Field>
        </div>
      </div>
      <div className="card"><h2>Other master data</h2><div className="fgrid">
        {Object.keys(m).map((k) => <Field key={k} id={'m-' + k} label={k.replace(':', ' – ')} hint="One per line"><textarea id={'m-' + k} value={m[k]} onChange={(e) => setM({ ...m, [k]: e.target.value })} /></Field>)}
      </div><div className="actions" style={{ marginTop: 12 }}><button className="btn pri" onClick={saveMasters}>Save master data</button></div></div>

      {p && <div className="card"><h2>7.1 Employment criteria</h2><div className="fgrid">
        {num('ops_pct', 'Operations: Tac Phase above (%)')}{num('ops_top', 'Operations: within top (%) of service')}{num('log_pct', 'Logistics: average above (%)')}{num('log_top', 'Logistics: within top (%) of service')}
      </div><p className="small mute">Which subjects count is set per subject in the subject master.</p>
        <button className="btn pri" onClick={run(() => put('/settings', { ops_pct: p.ops_pct, ops_top: p.ops_top, log_pct: p.log_pct, log_top: p.log_top }), 'Criteria saved')}>Save criteria</button></div>}

      {pt && <div className="card"><h2>Pen picture templates</h2><p className="small mute" style={{ marginTop: -6 }}>Placeholders: {'{rank} {name} {surname} {service} {course} {employment} {dissertation} {s1} {s2}'} (strongest) {'{w1} {w2}'} (weakest).</p>
        {['Excellent', 'Good', 'Average'].map((b) => <React.Fragment key={b}><h3 style={{ marginTop: 12 }}>{b}</h3>{pt[b].map((x, i) => <Field key={i} id={`pt-${b}-${i}`} label={`Draft ${i + 1}`}><textarea id={`pt-${b}-${i}`} value={x} onChange={(e) => setPt({ ...pt, [b]: pt[b].map((y, j) => j === i ? e.target.value : y) })} /></Field>)}</React.Fragment>)}
        <div className="actions" style={{ marginTop: 12 }}><button className="btn pri" onClick={run(() => put('/pen-templates', pt), 'Templates saved')}>Save templates</button></div></div>}

      {admin && t && <div className="card"><h2>Report template</h2><p className="small mute" style={{ marginTop: -6 }}>Current: v{t.version}. Saving creates a new version; issued reports keep the version they were made with.</p>
        <div className="fgrid">
          <Field id="t1" label="Institute heading"><input id="t1" value={t.institute} onChange={(e) => setT({ ...t, institute: e.target.value })} /></Field>
          <Field id="t2" label="Report title"><input id="t2" value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} /></Field>
          <Field id="t3" label="Signatories (comma separated)"><input id="t3" value={t.signatories} onChange={(e) => setT({ ...t, signatories: e.target.value })} /></Field>
          <Field id="t4" label="Signature date"><input id="t4" type="date" value={t.signature_date || ''} onChange={(e) => setT({ ...t, signature_date: e.target.value })} /></Field>
          <Field id="t5" label="Footer marking"><input id="t5" value={t.footer || ''} onChange={(e) => setT({ ...t, footer: e.target.value })} /></Field>
          <Field id="t6" label="Show logos"><Select id="t6" value={+t.show_logos ? '1' : '0'} onChange={(v) => setT({ ...t, show_logos: v === '1' })} options={[['1', 'Yes'], ['0', 'No']]} placeholder={null} /></Field>
        </div><div className="actions" style={{ marginTop: 12 }}><button className="btn pri" onClick={run(async () => setT(await post('/report-template', t)), 'Template saved as new version')}>Save as v{+t.version + 1}</button></div></div>}

      {admin && p && <div className="card"><h2>System parameters</h2><div className="fgrid">
        <Field id="p-ic" label="IC Number pattern (regex)"><input id="p-ic" value={p.ic_pattern} onChange={(e) => setP({ ...p, ic_pattern: e.target.value })} /></Field>
        <Field id="p-ih" label="IC format hint"><input id="p-ih" value={p.ic_hint} onChange={(e) => setP({ ...p, ic_hint: e.target.value })} /></Field>
        {num('session_timeout_min', 'Session timeout (minutes)')}{num('password_min_length', 'Minimum password length')}{num('password_expiry_days', 'Password expiry (days)')}
        {num('lockout_attempts', 'Lockout after failed attempts')}{num('lockout_minutes', 'Lockout duration (minutes)')}{num('otp_expiry_min', 'OTP validity (minutes)')}
        <Field id="p-otp" label="Two-factor for COE approvals"><Select id="p-otp" value={p.otp_enabled} onChange={(v) => setP({ ...p, otp_enabled: v })} options={[['1', 'Enabled'], ['0', 'Disabled']]} placeholder={null} /></Field>
      </div><div className="actions" style={{ marginTop: 12 }}><button className="btn pri" onClick={run(() => put('/settings', p), 'Parameters saved')}>Save parameters</button></div></div>}

      {admin && <div className="card"><h2>Backup</h2><p className="small mute" style={{ marginTop: -6 }}>Exports business data as JSON. Full database backup and restore are done with mysqldump (see README) and need a second authorisation.</p>
        <button className="btn" onClick={run(async () => { const b = await get('/backup'); const url = URL.createObjectURL(new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = `iar-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(url) }, 'Backup downloaded')}>Download backup (JSON)</button></div>}
    </>
  )
}

/* ---------- Audit trail (Super Admin) ---------- */
export function Audit() {
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  useEffect(() => { const t = setTimeout(() => setDq(q), 300); return () => clearTimeout(t) }, [q])
  const { data, error, loading } = useLoad(() => get('/audit' + qs({ q: dq })), [dq])
  return (
    <>
      <div className="head"><div><h1>Audit trail</h1><div className="mute">Append-only: the database rejects any update or delete on this table.</div></div></div>
      <div className="card"><div className="qs"><input placeholder="Filter by user, IC Number, activity…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter audit" /></div>
        {loading ? <Spinner /> : error ? <ErrorBox error={error} /> : <div className="scroll"><table className="stack"><thead><tr><th>Date / time</th><th>User</th><th>Role</th><th>Activity</th><th>Record / IC</th><th>Status</th><th>Remarks / IP</th></tr></thead>
          <tbody>{data.rows.map((a) => <tr key={a.id}><td className="small">{fmt(a.created_at)}</td><td>{a.user_name}</td><td className="small">{a.role}</td><td>{a.activity}</td><td className="small">{a.ref}</td>
            <td><span className={'pill ' + (a.status === 'Success' ? 'p-ok' : 'p-bad')}>{a.status}</span></td><td className="small mute">{a.remarks}{a.remarks ? ' · ' : ''}{a.ip}</td></tr>)}</tbody></table></div>}</div>
    </>
  )
}
