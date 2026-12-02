import React from 'react'
import { get } from '../api.js'
import { ErrorBox, RecTable, Spinner, navigate, useApp, useLoad } from '../ui.jsx'

const TILES = {
  admin: [['Total records', 'all'], ['Marks entry in progress', 'draft'], ['With HOF', 'hof'], ['Pending COE', 'coe'], ['Pending DC&CI', 'dcci'], ['Final approved', 'final'], ['Returned', 'ret'], ['Corrections pending', 'amd']],
  coe: [['Pending my approval', 'coe', 1], ['Corrections to approve', 'amd', 1], ['Pending DC&CI', 'dcci'], ['Final approved', 'final'], ['Marks entry in progress', 'draft'], ['With HOF', 'hof'], ['Returned to data entry', 'ret'], ['Total records', 'all']],
  dcci: [['Pending final approval', 'dcci', 1], ['Final approved', 'final'], ['With COE', 'coe'], ['Total in scope', 'all']],
  hof: [['Pen picture pending', 'hof', 1], ['With COE / DC&CI', 'inappr'], ['Final approved', 'final'], ['Division records', 'all']],
  deo: [['Marks entry in progress', 'draft'], ['Returned for correction', 'ret', 1], ['With HOF', 'hof'], ['In approval', 'inappr'], ['Final approved', 'final'], ['Rejected', 'rej']],
}
const TITLE = { hof: 'division – pen pictures', deo: 'Central data entry', coe: 'Controller of Examinations', dcci: 'DC&CI – final approval', admin: 'System overview' }
const NOTE = {
  hof: 'You see records only after final marks are submitted. Grades are shown, subject marks are not.',
  deo: 'Enter marks subject-wise as each semester finishes. Results stay hidden until final approval.',
  dcci: 'Grades only; subject marks are visible to the COE and Super Admin.',
  coe: 'You see all marks and results.', admin: 'You see all marks and results. Printing is with the COE.',
}

export default function Dashboard() {
  const { user, meta } = useApp()
  const { data, error, loading } = useLoad(() => get('/dashboard'), [])
  if (loading) return <Spinner />
  if (error) return <ErrorBox error={error} />
  const count = (g) => g === 'all' ? data.total : (meta.groups[g] || []).reduce((a, s) => a + (data.counts[s] || 0), 0)
  const open = (g) => {
    if ((user.role === 'coe' && g === 'coe') || (user.role === 'dcci' && g === 'dcci')) return navigate('/approvals')
    if (user.role === 'coe' && g === 'amd') return navigate('/amendments')
    navigate('/records?group=' + g)
  }
  return (
    <>
      <div className="head">
        <div><h1>{user.role === 'hof' ? user.division + ' ' + TITLE.hof : TITLE[user.role]}</h1><div className="mute">{NOTE[user.role]}</div></div>
        {['deo', 'coe', 'admin'].includes(user.role) && <div className="actions"><button className="btn pri" onClick={() => navigate('/marks')}>Marks entry</button><button className="btn" onClick={() => navigate('/entry/new')}>+ Enrol student</button></div>}
      </div>
      <div className="tiles">
        {TILES[user.role].map(([l, g, hl]) => { const n = count(g); return <button key={l} className={'tile' + (hl && n ? ' hl' : '')} onClick={() => open(g)}><b>{n}</b><span>{l}</span></button> })}
      </div>
      {data.progress && (
        <div className="card"><h2>Semester-wise marks entry progress</h2>
          <div className="scroll"><table className="wide"><thead><tr><th>Course</th>{meta.semesters.map((s) => <th key={s.id}>{s.name}</th>)}<th>Students in entry</th></tr></thead>
            <tbody>{data.progress.map((c) => <tr key={c.course}><td><b>{c.course}</b></td>
              {c.semesters.map((s) => <td key={s.name}>{s.total ? <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><div style={{ flex: 1, minWidth: 60, background: 'var(--soft)', borderRadius: 4, height: 10 }}><div style={{ width: (s.done / s.total * 100) + '%', background: 'var(--gold)', height: '100%', borderRadius: 4 }} /></div><span className="small">{s.done}/{s.total}</span></div> : <span className="mute small">—</span>}</td>)}
              <td>{c.students}</td></tr>)}</tbody></table></div>
          <p className="small mute">Subject marks entered for students still in the marks-entry stage.</p>
        </div>)}
      <div className="card"><h2>Recently updated</h2><RecTable rows={data.recent} /></div>
    </>
  )
}
