import React, { useState } from 'react'
import { download, get, qs } from '../api.js'
import { ErrorBox, Pill, Select, Spinner, Svc, fullName, n2, navigate, useApp, useLoad } from '../ui.jsx'

const EMP = ['ops', 'log', 'intel', 'trg', 'adm', 'wks']

/** Course result sheet – same layout as the Masterdata sheet of the workbook. COE and Super Admin only. */
export default function Results() {
  const { meta, toast } = useApp()
  const [course, setCourse] = useState(String(meta.courses[0]?.id || ''))
  const [batch, setBatch] = useState(meta.batches[0] || 'I')
  const [detail, setDetail] = useState(false)
  const { data, error, loading } = useLoad(() => get('/results' + qs({ course_id: course, batch })), [course, batch])
  const code = meta.courses.find((c) => String(c.id) === course)?.code
  return (
    <>
      <div className="head"><div><h1>Results – {code} {batch}</h1><div className="mute">Course result sheet. Subjects come from the subject master. Visible to the COE and Super Admin only.</div></div>
        <button className="btn" onClick={() => download('/results/csv' + qs({ course_id: course, batch }), `Results_${code}_${batch}.csv`).catch((e) => toast(e.message))}>Download CSV</button></div>
      <div className="qs">
        <Select value={course} onChange={setCourse} options={meta.courses.map((c) => [c.id, c.code])} placeholder={null} ariaLabel="Course" />
        <Select value={batch} onChange={setBatch} options={meta.batches} placeholder={null} ariaLabel="Batch" />
        <button className={'btn' + (detail ? ' pri' : '')} onClick={() => setDetail(!detail)}>{detail ? 'Hide' : 'Show'} subject-wise marks</button>
      </div>
      <div className="card">{loading ? <Spinner /> : error ? <ErrorBox error={error} /> : !data.rows.length ? <p className="mute">No students in this course and batch.</p> : <>
        <div className="scroll"><table className="wide">
          <thead><tr><th>IC Number</th><th>Rank & name</th><th>Svc</th>
            {data.items.map((it) => it.kind === 'dossier' ? <th key={it.code} title={it.label}>{it.section}{it.item_no}</th> : <React.Fragment key={it.code}>
              {detail && data.subjects.filter((s) => s.item === it.code).map((s) => <th key={s.id} className="num" title={s.name}>{s.name.split(/[ ,(]/)[0]}<br /><span className="mute">/{s.max}</span></th>)}
              <th className="num" title={it.label}>{it.section}{it.item_no} %</th><th title={it.label}>{it.section}{it.item_no} grade</th></React.Fragment>)}
            <th className="num">Total</th><th className="num">%</th><th className="num">Computed rank</th><th className="num">OoM</th>{EMP.map((e, i) => <th key={e}>7.1.{i + 1}</th>)}<th>Status</th></tr></thead>
          <tbody>{data.rows.map((x) => <tr key={x.id} className="click" onClick={() => navigate('/records/' + x.id)}>
            <td><b>{x.ic}</b></td><td>{fullName(x)}</td><td><Svc s={x.service} /></td>
            {data.items.map((it) => { const v = x.items[it.code]; return it.kind === 'dossier' ? <td key={it.code}>{v.grade}</td> : <React.Fragment key={it.code}>
              {detail && data.subjects.filter((s) => s.item === it.code).map((s) => <td key={s.id} className="num">{x.marks[s.id] !== undefined ? n2(x.marks[s.id]) : ''}</td>)}
              <td className="num">{v.complete ? v.pct.toFixed(1) : '—'}</td><td>{v.grade}</td></React.Fragment> })}
            <td className="num"><b>{n2(x.totals.got)}</b></td><td className="num">{x.totals.complete ? x.totals.pct.toFixed(2) : '—'}</td><td className="num">{x.computed_rank ?? '—'}</td><td className="num">{x.data.oom || '—'}</td>
            {EMP.map((e) => <td key={e}>{x.employment[e]}</td>)}<td><Pill status={x.status} label={x.status_label} /></td></tr>)}</tbody>
        </table></div>
        <p className="small mute">Grades: ≥75% Excellent · ≥70% Very Good · ≥65% Good · otherwise Satisfactory. Computed rank is by total marks among students with complete marks; OoM is the value entered. 7.1.1 and 7.1.2 are calculated within each service.</p>
      </>}</div>
    </>
  )
}
