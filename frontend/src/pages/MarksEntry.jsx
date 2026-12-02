import React, { useEffect, useMemo, useState } from 'react'
import { get, post, put, qs } from '../api.js'
import { ErrorBox, Field, Pill, RemarksDialog, Select, Spinner, Svc, navigate, useApp, useLoad } from '../ui.jsx'

/** Subject-wise (semester-wise) marks entry for a whole course and batch. */
export default function MarksEntry() {
  const { meta, toast } = useApp()
  const [course, setCourse] = useState(String(meta.courses.find((c) => +c.active)?.id || ''))
  const [batch, setBatch] = useState(meta.batches[0] || 'I')
  const [sem, setSem] = useState(meta.semesters[0]?.name || '')
  const [subjectId, setSubjectId] = useState('')
  const [vals, setVals] = useState({})
  const [rowErr, setRowErr] = useState({})
  const [confirm, setConfirm] = useState(false)

  const subjects = useLoad(() => get('/subjects' + qs({ course_id: course })), [course])
  const list = useMemo(() => (subjects.data?.rows || []).filter((s) => s.semester === sem), [subjects.data, sem])
  useEffect(() => { if (!list.some((s) => String(s.id) === subjectId)) setSubjectId(list[0] ? String(list[0].id) : '') }, [list]) // eslint-disable-line
  const sheet = useLoad(() => subjectId ? get('/marks/sheet' + qs({ course_id: course, batch, subject_id: subjectId })) : Promise.resolve(null), [course, batch, subjectId])
  const ready = useLoad(() => get('/marks/readiness' + qs({ course_id: course, batch })), [course, batch])
  useEffect(() => { setVals(Object.fromEntries((sheet.data?.rows || []).map((r) => [r.id, r.marks]))); setRowErr({}) }, [sheet.data])

  const save = async () => {
    const entries = sheet.data.rows.filter((r) => r.editable && String(vals[r.id] ?? '') !== String(r.marks)).map((r) => ({ id: r.id, marks: vals[r.id] ?? '' }))
    if (!entries.length) return toast('No changes')
    try {
      const r = await put('/marks/sheet', { course_id: +course, batch, subject_id: +subjectId, entries })
      toast(`${r.changed} mark(s) saved`); sheet.reload(); ready.reload()
    } catch (e) {
      setRowErr(Object.fromEntries((e.data.row_errors || []).map((x) => [x.id, x.message]))); toast(e.message)
    }
  }
  const readyRows = (ready.data?.rows || []).filter((r) => r.ready)
  const subj = sheet.data?.subject
  return (
    <>
      <div className="head"><div><h1>Marks entry – subject-wise</h1><div className="mute">Pick the semester and subject, enter marks for the whole course and save. Come back next semester for the remaining subjects. Subjects come from the subject master.</div></div></div>
      <div className="card">
        <div className="fgrid">
          <Field id="mco" label="Course"><Select id="mco" value={course} onChange={setCourse} options={meta.courses.filter((c) => +c.active).map((c) => [c.id, c.code])} placeholder={null} /></Field>
          <Field id="mba" label="Batch"><Select id="mba" value={batch} onChange={setBatch} options={meta.batches} placeholder={null} /></Field>
          <Field id="mse" label="Semester"><Select id="mse" value={sem} onChange={setSem} options={meta.semesters.map((s) => s.name)} placeholder={null} /></Field>
          <Field id="msu" label="Subject">{list.length ? <Select id="msu" value={subjectId} onChange={setSubjectId} options={list.map((s) => [s.id, `${s.name} (max ${s.max})`])} placeholder={null} /> : <div className="mute small" style={{ paddingTop: 10 }}>No active subject for this course and semester.</div>}</Field>
        </div>
      </div>
      {subjectId && (
        <div className="card">
          {sheet.loading ? <Spinner /> : sheet.error ? <ErrorBox error={sheet.error} /> : sheet.data && <>
            <h2>{subj.name} – max {subj.max} marks</h2>
            {sheet.data.rows.length ? <div className="scroll"><table className="stack"><thead><tr><th>IC Number</th><th>Name</th><th>Service</th><th>Status</th><th>Marks / {subj.max}</th></tr></thead>
              <tbody>{sheet.data.rows.map((r) => <tr key={r.id}>
                <td><b>{r.ic}</b></td><td>{r.name}</td><td><Svc s={r.service} /></td><td><Pill status={r.status} label={r.status_label} /></td>
                <td>{!r.applicable ? <span className="small mute">Not applicable – finalised before this subject was added</span>
                  : r.editable ? <div className={'fld' + (rowErr[r.id] ? ' err' : '')} style={{ maxWidth: 160 }}><input inputMode="decimal" aria-label={'Marks for ' + r.ic} value={vals[r.id] ?? ''} onChange={(e) => setVals({ ...vals, [r.id]: e.target.value })} />{rowErr[r.id] && <div className="em">{rowErr[r.id]}</div>}</div>
                  : <span>{r.marks || '—'} <span className="small mute">locked – use Corrections</span></span>}</td></tr>)}</tbody></table></div>
              : <p className="mute">No students enrolled for this course and batch. Use “Enrol / Full Entry”.</p>}
            <div className="actions" style={{ marginTop: 12 }}><button className="btn pri" onClick={save}>Save marks</button><span className="small mute" style={{ alignSelf: 'center' }}>Blank = not yet entered. Steps of 0.5 allowed.</span></div>
          </>}
        </div>)}
      <div className="card">
        <h2>Submit final marks</h2>
        <p className="small mute" style={{ marginTop: -6 }}>A record goes to the HOF only when every subject, the dossier grades and Part II are complete. Until then only the COE and Super Admin can see results.</p>
        <button className="btn ok" disabled={!readyRows.length} onClick={() => setConfirm(true)}>Submit final marks for {readyRows.length} complete record(s)</button>
        {ready.data?.rows.length > 0 && <div className="scroll" style={{ marginTop: 10 }}><table className="wide"><thead><tr><th>IC Number</th><th>Name</th>{ready.data.semesters.map((s) => <th key={s}>{s}</th>)}<th>Dossier & Part II</th><th>Status</th></tr></thead>
          <tbody>{ready.data.rows.map((r) => <tr key={r.id} className="click" onClick={() => navigate('/records/' + r.id)}>
            <td>{r.ic}</td><td>{r.name}</td>
            {ready.data.semesters.map((s) => <td key={s}>{r.semesters[s].done === r.semesters[s].total ? <span className="pill p-ok">Complete</span> : `${r.semesters[s].done}/${r.semesters[s].total}`}</td>)}
            <td>{r.other_pending ? <span className="pill p-warn">{r.other_pending} pending</span> : <span className="pill p-ok">Complete</span>}</td>
            <td>{r.ready ? <span className="pill p-ok">Ready</span> : <span className="small mute">{r.errors} item(s)</span>}</td></tr>)}</tbody></table></div>}
      </div>
      {confirm && <RemarksDialog title="Submit final marks" body={`${readyRows.length} record(s) will be locked for entry and sent to the HOF of each officer's division for the pen picture. Later changes need COE approval.`} okLabel="Submit final marks" okClass="ok" onClose={() => setConfirm(false)}
        onOk={async () => { const r = await post('/assessments/submit-final-bulk', { ids: readyRows.map((x) => x.id) }); toast(`${r.submitted.length} record(s) submitted to HOF`); ready.reload(); sheet.reload() }} />}
    </>
  )
}
