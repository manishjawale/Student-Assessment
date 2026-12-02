import React, { useEffect, useState } from 'react'
import { get, qs } from '../api.js'
import { ErrorBox, Pill, RecTable, Select, Spinner, fullName, n2, navigate, useApp, useLoad } from '../ui.jsx'

const CHIPS = {
  deo: [['', 'All'], ['draft', 'Marks entry'], ['ret', 'Returned'], ['hof', 'With HOF'], ['inappr', 'In approval'], ['final', 'Final approved'], ['rej', 'Rejected']],
  hof: [['hof', 'Pen picture pending'], ['inappr', 'With COE / DC&CI'], ['final', 'Final approved'], ['', 'All division records']],
  coe: [['', 'All'], ['coe', 'Pending my approval'], ['dcci', 'Pending DC&CI'], ['final', 'Final approved'], ['amd', 'Corrections'], ['hof', 'With HOF'], ['draft', 'Marks entry'], ['ret', 'Returned']],
  dcci: [['', 'All'], ['dcci', 'Pending final'], ['final', 'Final approved'], ['coe', 'With COE']],
  admin: [['', 'All'], ['draft', 'Marks entry'], ['hof', 'With HOF'], ['coe', 'Pending COE'], ['dcci', 'Pending DC&CI'], ['final', 'Final approved'], ['ret', 'Returned'], ['amd', 'Corrections'], ['rej', 'Rejected']],
}

export default function Records() {
  const { user, meta } = useApp()
  const chips = CHIPS[user.role]
  const initial = new URLSearchParams(window.location.hash.split('?')[1] || '').get('group')
  const [group, setGroup] = useState(initial ?? chips[0][0])
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [course, setCourse] = useState('')
  const [table, setTable] = useState(false)
  useEffect(() => { const t = setTimeout(() => setDq(q), 300); return () => clearTimeout(t) }, [q])
  const { data, error, loading } = useLoad(() => get('/assessments' + qs({ group, q: dq, course_id: course })), [group, dq, course])
  const canTable = ['deo', 'coe', 'admin'].includes(user.role)
  return (
    <>
      <div className="head">
        <div><h1>{user.role === 'hof' ? 'Pen picture queue – ' + user.division : 'All records'}</h1>
          <div className="mute">{{ deo: 'All students across courses (central data entry).', hof: 'Officers whose final marks are submitted. Add pen picture and HoF recommendations, then send to the COE.', coe: 'All courses and divisions.', dcci: 'Records after final marks.', admin: 'All divisions (printing is with the COE).' }[user.role]}</div></div>
        <div className="actions">
          {canTable && <><button className={'btn' + (table ? '' : ' pri')} onClick={() => setTable(false)}>List</button><button className={'btn' + (table ? ' pri' : '')} onClick={() => setTable(true)}>Table view</button></>}
          {canTable && <button className="btn pri" onClick={() => navigate('/entry/new')}>+ Enrol</button>}
        </div>
      </div>
      <div className="qs">
        <input placeholder="Search anything – IC Number, name, corps, record ID…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <Select value={course} onChange={setCourse} options={meta.courses.map((c) => [c.id, c.code])} placeholder="All courses" ariaLabel="Course" />
      </div>
      <div className="chips">{chips.map(([k, l]) => <button key={k} className={'chip' + (group === k ? ' on' : '')} onClick={() => setGroup(k)}>{l}</button>)}</div>
      <div className="card">
        {loading ? <Spinner /> : error ? <ErrorBox error={error} /> : table && canTable ? <WideTable rows={data.rows} courseId={course || data.rows[0]?.course_id} /> : <RecTable rows={data.rows} />}
      </div>
    </>
  )
}

/** Subject-wise marks grid (marks visible to data entry, COE and Super Admin). */
function WideTable({ rows, courseId }) {
  const { user, meta } = useApp()
  const { data } = useLoad(() => courseId ? get('/subjects' + qs({ course_id: courseId })) : Promise.resolve({ rows: [] }), [courseId])
  if (!rows.length) return <p className="mute">No records here.</p>
  const subs = data?.rows || []
  const list = rows.filter((r) => r.course_id === +courseId)
  const totals = ['coe', 'admin'].includes(user.role)
  return (
    <>
      <p className="small mute" style={{ marginTop: 0 }}>Subject columns for <b>{meta.courses.find((c) => c.id === +courseId)?.code}</b>; choose a course above to switch. Blank = not yet entered.</p>
      <div className="scroll"><table className="wide">
        <thead><tr><th>IC Number</th><th>Name</th>{subs.map((s) => <th key={s.id} className="num" title={`${s.name} · ${s.semester}`}>{s.name.split(/[ ,(]/)[0]}<br /><span className="mute">/{s.max}</span></th>)}{totals && <><th className="num">Total</th><th className="num">%</th></>}<th>Status</th></tr></thead>
        <tbody>{list.map((r) => <tr key={r.id} className="click" onClick={() => navigate('/records/' + r.id)}>
          <td><b>{r.ic}</b></td><td>{fullName(r)}</td>
          {subs.map((s) => <td key={s.id} className="num">{r.marks?.[s.id] !== undefined ? n2(r.marks[s.id]) : ''}</td>)}
          {totals && <><td className="num"><b>{r.result}</b></td><td className="num">{r.pct ?? '—'}</td></>}
          <td><Pill status={r.status} label={r.status_label} /></td></tr>)}</tbody>
      </table></div>
    </>
  )
}
