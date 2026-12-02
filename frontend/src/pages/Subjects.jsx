import React, { useState } from 'react'
import { del, get, post, put } from '../api.js'
import { ErrorBox, Field, Modal, RemarksDialog, Select, Spinner, useApp, useLoad } from '../ui.jsx'

/** Subject master. Super Admin edits; COE views. Changes flow to marks entry, results and report grades. */
export default function Subjects() {
  const { user, meta, toast } = useApp()
  const admin = user.role === 'admin'
  const { data, error, loading, reload } = useLoad(() => get('/subjects'), [])
  const [edit, setEdit] = useState(null)
  const [delS, setDelS] = useState(null)
  if (loading) return <Spinner />
  if (error) return <ErrorBox error={error} />
  const items = meta.items.filter((i) => i.kind === 'marks')
  const maxFor = (code, cid) => data.rows.filter((s) => s.item === code && s.active && s.courses.some((c) => c.id === cid)).reduce((a, s) => a + s.max, 0)
  return (
    <>
      <div className="head"><div><h1>Subject master</h1><div className="mute">{admin ? 'Subjects added here appear in data entry, marks entry, results and report grades for the selected courses. Records whose final marks are already submitted keep the subject list they were assessed on.' : 'Read-only. Subjects are managed by the Super Admin.'}</div></div>
        {admin && <button className="btn pri" onClick={() => setEdit({})}>+ Add subject</button>}</div>
      {items.map((it) => { const L = data.rows.filter((s) => s.item === it.code); return (
        <div className="card" key={it.code}><h2>{it.section}{it.item_no} {it.label}</h2>
          {L.length ? <div className="scroll"><table className="stack"><thead><tr><th>Subject</th><th className="num">Max</th><th>Semester</th><th>Courses</th><th>Used for</th><th>Status</th>{admin && <th />}</tr></thead>
            <tbody>{L.map((s) => <tr key={s.id}><td><b>{s.name}</b></td><td className="num">{s.max}</td><td>{s.semester}</td><td>{s.courses.map((c) => c.code).join(', ')}</td>
              <td className="small">{s.tac && 'Tac Phase (7.1.1) '}{s.log && 'Logistics (7.1.2)'}</td><td>{s.active ? <span className="pill p-ok">Active</span> : <span className="pill">Inactive</span>}</td>
              {admin && <td><div className="actions"><button className="btn sm" onClick={() => setEdit(s)}>Edit</button>
                <button className="btn sm" onClick={async () => { await post(`/subjects/${s.id}/toggle`); reload() }}>{s.active ? 'Deactivate' : 'Activate'}</button>
                {!s.has_marks && <button className="btn sm bad" onClick={() => setDelS(s)}>Delete</button>}</div></td>}</tr>)}</tbody></table></div> : <p className="mute small">No subjects.</p>}
          <p className="small mute" style={{ margin: '8px 0 0' }}>Item maximum: {meta.courses.map((c) => `${c.code} ${maxFor(it.code, c.id)}`).join(' · ')}</p>
        </div>) })}
      {edit && <SubjectForm s={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); toast('Subject saved – now available in entry, results and reports'); reload() }} />}
      {delS && <RemarksDialog title="Delete subject" body={`Delete “${delS.name}”? No marks exist for it.`} okLabel="Delete" okClass="bad" onClose={() => setDelS(null)} onOk={async () => { await del('/subjects/' + delS.id); reload() }} />}
    </>
  )
}

function SubjectForm({ s, onClose, onSaved }) {
  const { meta } = useApp()
  const isNew = !s.id
  const [f, setF] = useState({ name: s.name || '', max: s.max || '', item: s.item || meta.items.find((i) => i.kind === 'marks').code, semester_id: s.semester_id || meta.semesters[0].id,
    course_ids: s.courses ? s.courses.map((c) => c.id) : meta.courses.filter((c) => +c.active).map((c) => c.id), tac: !!s.tac, log: !!s.log })
  const [err, setErr] = useState('')
  const save = async () => {
    try { isNew ? await post('/subjects', f) : await put('/subjects/' + s.id, f); onSaved() } catch (e) { setErr(e.message) }
  }
  const tick = (id) => setF({ ...f, course_ids: f.course_ids.includes(id) ? f.course_ids.filter((x) => x !== id) : [...f.course_ids, id] })
  return (
    <Modal title={isNew ? 'Add subject' : 'Edit subject'} onClose={onClose}>
      <div className="fgrid">
        <Field id="sn" label="Subject name" req span><input id="sn" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field id="sm" label="Maximum marks" req><input id="sm" inputMode="decimal" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></Field>
        <Field id="si" label="Report item" req><Select id="si" value={f.item} onChange={(v) => setF({ ...f, item: v })} options={meta.items.filter((i) => i.kind === 'marks').map((i) => [i.code, `${i.section}${i.item_no} ${i.label}`])} placeholder={null} /></Field>
        <Field id="se" label="Semester" req><Select id="se" value={f.semester_id} onChange={(v) => setF({ ...f, semester_id: +v })} options={meta.semesters.map((x) => [x.id, x.name])} placeholder={null} /></Field>
      </div>
      <div className="fld" style={{ marginTop: 10 }}><label>Courses *</label>{meta.courses.map((c) => <label key={c.id} style={{ fontWeight: 400, display: 'inline-flex', gap: 6, alignItems: 'center', marginRight: 14 }}><input type="checkbox" checked={f.course_ids.includes(c.id)} onChange={() => tick(c.id)} style={{ width: 20, minHeight: 20 }} />{c.code}</label>)}</div>
      <div className="fld" style={{ marginTop: 10 }}><label>Counts towards</label>
        <label style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={f.tac} onChange={(e) => setF({ ...f, tac: e.target.checked })} style={{ width: 20, minHeight: 20 }} />Tac Phase marks (7.1.1 Operations)</label>
        <label style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={f.log} onChange={(e) => setF({ ...f, log: e.target.checked })} style={{ width: 20, minHeight: 20 }} />Logistics average (7.1.2 Logistics)</label></div>
      {!isNew && s.has_marks && <div className="banner b-warn small">Marks already exist for this subject. Changing the maximum affects records still in marks entry; finalised records keep their frozen subject list.</div>}
      {err && <div className="err-box">{err}</div>}
      <div className="actions" style={{ justifyContent: 'flex-end', marginTop: 14 }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn pri" onClick={save}>Save subject</button></div>
    </Modal>
  )
}
