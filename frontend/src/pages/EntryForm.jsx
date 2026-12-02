import React, { useEffect, useMemo, useState } from 'react'
import { ApiError, get, post, put, qs } from '../api.js'
import { DiffTable, ErrorBox, Field, Modal, Pill, Select, Spinner, navigate, useApp } from '../ui.jsx'

const PERS = ['ic', 'service', 'rank', 'first', 'surname', 'decoration', 'corps', 'course_id', 'batch', 'assessment_date']
const P2 = ['dissertation', 'intel', 'instructor', 'grading', 'oom', 'fit_for', 'adverse']
const HOFF = ['pen_picture', 'trg', 'adm', 'wks']
const SECS = { 1: 'Personal Qualities', 2: 'Intellectual Strengths', 3: 'Domain Strength and Contemporary Knowledge', 4: 'Tri-Services Domain Awareness' }

/** Enrol / full entry wizard; also used for correction requests (amend). */
export default function EntryForm({ id, amend }) {
  const { user, meta, toast } = useApp()
  const [rec, setRec] = useState(null)
  const [d, setD] = useState(null)
  const [subjects, setSubjects] = useState([])
  const [step, setStep] = useState(0)
  const [errs, setErrs] = useState([])
  const [shown, setShown] = useState(new Set())
  const [preview, setPreview] = useState(null)
  const [reason, setReason] = useState('')
  const [loadErr, setLoadErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const hofEdit = amend && ['coe', 'admin'].includes(user.role)

  useEffect(() => {
    if (id) get('/assessments/' + id).then((r) => { setRec(r); setD(r.data); setSubjects(r.subjects) }, setLoadErr)
    else setD({ course_id: meta.courses.find((c) => +c.active)?.id, batch: meta.batches[0], decoration: '-', assessment_date: new Date().toISOString().slice(0, 10), marks: {} })
  }, [id]) // eslint-disable-line
  useEffect(() => { // live subject master for records not yet frozen
    if (!d || (rec && rec.frozen)) return
    get('/subjects' + qs({ course_id: d.course_id })).then((r) => setSubjects(r.rows))
  }, [d?.course_id, rec?.frozen]) // eslint-disable-line

  const steps = useMemo(() => {
    const s = [{ t: 'Student details', f: PERS }]
    ;[1, 2, 3, 4].forEach((n) => s.push({ t: `${n}. ${SECS[n].split(' and ')[0]}`, n, f: meta.items.filter((i) => i.section === n).flatMap((it) => it.kind === 'dossier' ? [it.code] : subjects.filter((x) => x.item === it.code).map((x) => 'm_' + x.id)) }))
    s.push({ t: 'Part II – Overall', f: [...P2, ...HOFF] })
    return s
  }, [subjects, meta.items])
  const stepOf = (f) => steps.findIndex((s) => s.f.includes(f))

  if (loadErr) return <ErrorBox error={loadErr} />
  if (!d) return <Spinner />
  if (rec && !amend && !rec.actions.includes('edit')) return <div className="banner b-warn">This record is “{rec.status_label}” and is locked for entry. Corrections to approved records need COE approval.</div>
  if (amend && rec && !rec.actions.includes('amend_request')) return <div className="banner b-warn">A correction can only be requested on a final-approved record with no pending correction.</div>

  const set = (k) => (v) => setD((x) => k.startsWith('m_') ? { ...x, marks: { ...x.marks, [k.slice(2)]: v } } : { ...x, [k]: v })
  const val = (k) => k.startsWith('m_') ? d.marks?.[k.slice(2)] ?? '' : d[k] ?? ''
  const errFor = (k) => { const e = errs.find((x) => x.field === k && (x.type !== 'missing' || preview !== null || shown.has('final'))); return e && shown.has(stepOf(k)) ? e.message : null }
  const validate = (stage) => post('/assessments/validate', { id: id || undefined, stage, data: d })

  const next = async () => {
    if (step === steps.length - 1) return openPreview()
    const r = await validate('save')
    setErrs(r.errors); setShown(new Set([...shown, step]))
    const here = r.errors.filter((e) => stepOf(e.field) === step)
    if (here.length) return toast(`Correct ${here.length} invalid value(s) on this step`)
    setStep(step + 1); window.scrollTo(0, 0)
  }
  const saveProgress = async () => {
    setBusy(true)
    try {
      const r = id ? await put('/assessments/' + id, d) : await post('/assessments', d)
      toast(`Saved – ${r.ref_no}. Subject marks entered: ${r.marks_done}/${r.marks_total}`)
      if (!id) navigate('/entry/' + r.id); else { setRec(r); setErrs([]) }
    } catch (e) { if (e instanceof ApiError && e.errors.length) { setErrs(e.errors); setShown(new Set(steps.map((_, i) => i))); setStep(stepOf(e.errors[0].field)) } toast(e.message) }
    setBusy(false)
  }
  const openPreview = async () => {
    const r = await validate(amend ? 'full' : 'deo')
    setErrs(r.errors); setShown(new Set([...steps.map((_, i) => i), 'final'])); setPreview(r)
  }
  const submitFinal = async () => {
    setBusy(true)
    try {
      const saved = id ? await put('/assessments/' + id, d) : await post('/assessments', d)
      await post(`/assessments/${saved.id}/submit-final`)
      toast('Final marks submitted · routed to HOF – ' + d.service); navigate('/records/' + saved.id)
    } catch (e) { toast(e.message); if (e.errors?.length) setErrs(e.errors) }
    setBusy(false)
  }
  const submitAmend = async () => {
    setBusy(true)
    try { await post(`/assessments/${id}/amendments`, { reason, data: d }); toast('Correction submitted for COE approval'); navigate('/records/' + id) }
    catch (e) { toast(e.message); if (e.errors?.length) setErrs(e.errors) }
    setBusy(false)
  }
  const changes = amend && rec ? diff(rec.data, d, subjects) : []

  const inp = (k, label, opts = {}) => {
    const c = opts.options
      ? <Select id={'f-' + k} value={val(k)} onChange={set(k)} options={opts.options} placeholder={opts.placeholder ?? 'Select…'} />
      : opts.ta ? <textarea id={'f-' + k} value={val(k)} onChange={(e) => set(k)(e.target.value)} maxLength={2000} />
        : <input id={'f-' + k} type={opts.type || 'text'} value={val(k)} readOnly={opts.ro} inputMode={opts.num ? 'decimal' : undefined} placeholder={opts.ph} onChange={(e) => set(k)(k === 'ic' ? e.target.value.toUpperCase() : e.target.value)} />
    return <Field key={k} id={'f-' + k} label={label} req={opts.req !== false} error={errFor(k)} hint={opts.hint} span={opts.span}>{c}</Field>
  }
  const ranks = meta.ranks[d.service] || [], corps = meta.corps[d.service] || []
  const done = subjects.filter((s) => (d.marks?.[s.id] ?? '') !== '').length

  return (
    <>
      <div className="head">
        <div><h1>{amend ? 'Correction request' : rec ? 'Edit student entry' : 'Enrol student / full entry'}</h1>
          <div className="mute">{rec ? <>{rec.ref_no} · <Pill status={rec.status} label={rec.status_label} /></> : 'Enter details now; subject marks can be left blank and added later, semester by semester, here or in Marks Entry.'}</div></div>
        <button className="btn" onClick={() => navigate(rec ? '/records/' + rec.id : '/dashboard')}>Cancel</button>
      </div>
      {rec?.status === 'RETURNED' && rec.history.find((h) => h.status === 'RETURNED') && <div className="banner b-warn"><b>Returned by {rec.history.find((h) => h.status === 'RETURNED').by}:</b> {rec.history.find((h) => h.status === 'RETURNED').remarks}</div>}
      {amend && <div className="banner b-info">Final-approved record. Your correction is held as <b>Correction Pending Approval</b>; the COE approves it with two-factor and the DC&CI re-approves before a revised report can be printed.</div>}
      <ol className="stepper">{steps.map((s, i) => {
        const ne = errs.filter((e) => stepOf(e.field) === i && e.type !== 'missing').length
        const miss = errs.filter((e) => stepOf(e.field) === i && e.type === 'missing').length
        const cls = i === step ? 'on' : shown.has(i) ? (ne ? 'bad' : miss ? '' : 'done') : ''
        return <li key={i}><button type="button" className={cls} onClick={() => setStep(i)}><span className="dot">{shown.has(i) ? (ne || (miss ? '…' : '✓')) : i + 1}</span>{s.t}</button></li>
      })}</ol>
      <form className="card" onSubmit={(e) => e.preventDefault()}>
        {step === 0 && <><div className="sec">Student details</div><div className="fgrid">
          {inp('ic', 'IC Number', { ph: 'IC12345K', hint: meta.params.ic_hint, ro: !!rec })}
          {inp('service', 'Service / Division', { options: meta.services })}
          {inp('rank', 'Rank', { options: ranks, placeholder: d.service ? 'Select…' : 'Select service first' })}
          {inp('first', 'First Name')}{inp('surname', 'Surname')}
          {inp('decoration', 'Decoration', { req: false, hint: 'Use “-” if none' })}
          {inp('corps', 'Regiment / Corps / Branch', { options: corps, placeholder: d.service ? 'Select…' : 'Select service first' })}
          {inp('course_id', 'Course', { options: meta.courses.filter((c) => +c.active || c.id === d.course_id).map((c) => [c.id, c.code]), hint: rec?.frozen ? 'Subject list frozen at final submission' : 'Subjects follow this course' })}
          {inp('batch', 'Serial / Batch', { options: meta.batches })}
          {inp('assessment_date', 'Assessment Date', { type: 'date' })}
        </div></>}
        {step >= 1 && step <= 4 && <>
          <div className="sec">{step}. {SECS[step]}</div>
          <p className="small mute" style={{ marginTop: -6 }}>Subjects and maximum marks come from the subject master. Leave a subject blank if its semester is not over yet.</p>
          {meta.items.filter((i) => i.section === step).map((it) => {
            const ss = subjects.filter((s) => s.item === it.code)
            return <div className="item" key={it.code}>
              <div className="item-h"><b>{it.item_no} {it.label}</b>{it.kind === 'marks' && <span className="calc">{ss.filter((s) => (d.marks?.[s.id] ?? '') !== '').length}/{ss.length} entered</span>}</div>
              <div className="fgrid">{it.kind === 'dossier' ? inp(it.code, 'Input from student dossier', { options: meta.dossier })
                : ss.length ? ss.map((s) => inp('m_' + s.id, `${s.name} (max ${s.max})`, { num: true, hint: s.semester })) : <p className="small mute">No subject mapped to this item for this course.</p>}</div>
            </div>
          })}
        </>}
        {step === 5 && <>
          <div className="sec">Part II – Overall assessment</div>
          <div className="fgrid">
            {inp('dissertation', '6. Research Topic (Dissertation)', { span: true })}
            {inp('intel', '7.1.3 Intelligence – service HQ recommendation', { options: ['Y', 'N'] })}
            {inp('instructor', "7.2 Recommended to be an 'Instructor'", { options: [['R', 'R – Recommended'], ['NR', 'NR – Not recommended']] })}
            {inp('grading', '8. Grading', { options: meta.gradings })}
            {inp('oom', '9. Order of Merit', { num: true })}
            {inp('fit_for', '10. Fit for Grade 1 Staff Appointments', { options: meta.fit_for })}
            {inp('adverse', '11. Adverse / advisory remarks communicated', { options: ['Yes', 'Not applicable'] })}
          </div>
          <div className="banner b-info small" style={{ marginTop: 14 }}>7.1.1 Operations and 7.1.2 Logistics are calculated from marks. 5. Pen Picture and 7.1.4–7.1.6 are given by the HOF after final marks.</div>
          {hofEdit && <div className="fgrid">{inp('pen_picture', '5. Pen Picture', { ta: true, span: true })}{inp('trg', '7.1.4 Training', { options: ['Y', 'N'] })}{inp('adm', '7.1.5 Administrative', { options: ['Y', 'N'] })}{inp('wks', '7.1.6 Works', { options: ['Y', 'N'] })}</div>}
          {amend && <Field id="rsn" label="Reason for correction" req><textarea id="rsn" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
        </>}
        <div className="sticky">
          <div className="tot">Step {step + 1} of {steps.length} · Marks entered <b>{done}/{subjects.length}</b></div>
          <button type="button" className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>← Back</button>
          {!amend && <button type="button" className="btn" disabled={busy} onClick={saveProgress}>Save progress</button>}
          <button type="button" className="btn pri" onClick={next}>{step === steps.length - 1 ? (amend ? 'Review & submit correction' : 'Review & submit final marks') : 'Next →'}</button>
        </div>
      </form>

      {preview && <Modal title={amend ? 'Review correction' : 'Review before final submission'} onClose={() => setPreview(null)} wide>
        <p className="mute small">{[d.rank, d.first, d.surname].join(' ')} · {d.ic} · {d.service}</p>
        <table><tbody>{[['Total fields', preview.summary.total_fields], ['Mandatory fields completed', `${preview.summary.mandatory_done} of ${preview.summary.mandatory}`], ['Subject marks entered', `${preview.summary.marks_done} of ${preview.summary.marks_total}`],
          ['Validation errors', preview.summary.errors], ['Duplicate IC Number', preview.summary.duplicate], ['Missing mandatory fields', preview.summary.missing], ['Invalid values', preview.summary.invalid], ['Submission status', preview.summary.status]]
          .map(([a, b]) => <tr key={a}><td>{a}</td><td className="num"><b>{b}</b></td></tr>)}</tbody></table>
        {preview.errors.length > 0 && <><h3 style={{ marginTop: 14 }}>Pending items – tap to go there</h3>
          <ul style={{ paddingLeft: 18, margin: 0, maxHeight: 220, overflow: 'auto' }}>{preview.errors.map((e, i) => <li key={i}><button className="link" onClick={() => { setPreview(null); setStep(Math.max(0, stepOf(e.field))) }}>{e.label}</button>: {e.message}</li>)}</ul>
          {!amend && <p className="small mute">You can save progress and finish the remaining subjects next semester.</p>}</>}
        {amend && <><h3 style={{ marginTop: 14 }}>Changes ({changes.length})</h3>{changes.length ? <DiffTable changes={changes} /> : <p className="mute">No fields changed yet.</p>}</>}
        <div className="actions" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button className="btn" onClick={() => setPreview(null)}>Back to form</button>
          {!amend && <button className="btn" onClick={() => { setPreview(null); saveProgress() }}>Save progress</button>}
          {amend ? <button className="btn pri" disabled={busy || preview.errors.length > 0 || !changes.length || !reason.trim()} onClick={submitAmend}>Submit correction for approval</button>
            : <button className="btn pri" disabled={busy || preview.errors.length > 0} onClick={submitFinal}>Submit final marks to HOF – {d.service}</button>}
        </div>
      </Modal>}
    </>
  )
}

const LABELS = { rank: 'Rank', first: 'First Name', surname: 'Surname', decoration: 'Decoration', corps: 'Regiment / Corps / Branch', assessment_date: 'Assessment Date', attitude: 'Attitude', integrity: 'Integrity',
  stress: 'Ability to Withstand Stress', critical: 'Critical and Innovative Thinking', dissertation: 'Dissertation', intel: '7.1.3 Intelligence', instructor: 'Instructor', grading: 'Grading', oom: 'Order of Merit',
  fit_for: 'Fit for', adverse: 'Adverse remarks', pen_picture: 'Pen Picture', trg: '7.1.4 Training', adm: '7.1.5 Administrative', wks: '7.1.6 Works' }
function diff(a, b, subjects) {
  const out = []
  for (const k in LABELS) if (String(a[k] ?? '').trim() !== String(b[k] ?? '').trim()) out.push({ label: LABELS[k], old_value: a[k], new_value: b[k] })
  for (const s of subjects) { const o = String(a.marks?.[s.id] ?? ''), n = String(b.marks?.[s.id] ?? ''); if (o !== '' && n !== '' ? +o !== +n : o !== n) out.push({ label: `${s.name} (${s.max})`, old_value: o, new_value: n }) }
  return out
}
