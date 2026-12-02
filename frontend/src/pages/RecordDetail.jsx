import React, { useEffect, useState } from 'react'
import { get, post, qs } from '../api.js'
import { DiffTable, ErrorBox, Field, OtpDialog, Pill, RecTable, RemarksDialog, Select, Spinner, Svc, fdate, fmt, n2, navigate, useApp, useLoad } from '../ui.jsx'

const EMP = [['ops', '7.1.1', 'Operations'], ['log', '7.1.2', 'Logistics'], ['intel', '7.1.3', 'Intelligence'], ['trg', '7.1.4', 'Training'], ['adm', '7.1.5', 'Administrative'], ['wks', '7.1.6', 'Works']]

export default function RecordDetail({ id }) {
  const { user, meta, toast } = useApp()
  const { data: r, error, loading, reload } = useLoad(() => get('/assessments/' + id), [id])
  const [dlg, setDlg] = useState(null)
  if (loading) return <Spinner />
  if (error) return <><div className="head"><h1>{error.status === 403 ? 'Access denied' : 'Not found'}</h1></div><ErrorBox error={error} /><button className="btn" onClick={() => history.back()}>Back</button></>
  const d = r.data, A = r.actions, seeTotals = !!r.totals
  const done = (msg) => { toast(msg); setDlg(null); reload() }
  const lastReturn = r.history.find((h) => /returned/i.test(h.remarks || '') || h.status === 'RETURNED')
  const crit = (k) => k === 'ops' ? `Tac Phase marks > ${meta.params.ops_pct}% and in top ${meta.params.ops_top}% of own service`
    : k === 'log' ? `Average of Operations Logistics, Financial, Asset & Project Mgt > ${meta.params.log_pct}% and in top ${meta.params.log_top}% of own service`
      : k === 'intel' ? 'As per the recommendation of respective service HQs' : 'As per the recommendation of HoF'
  return (
    <>
      <div className="head">
        <div><div className="mute small">{r.ref_no} · Version {r.version}</div><h1>{[d.rank, d.first, d.surname].join(' ')}</h1>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}><Pill status={r.status} label={r.status_label} /> <Svc s={d.service} /> <span className="mute small">IC {d.ic} · {r.course} {r.batch}</span></div></div>
        <button className="btn" onClick={() => history.back()}>Back</button>
      </div>
      {r.pending && <><div className="banner b-warn"><b>Correction pending approval</b> – requested by {r.pending.by} on {fmt(r.pending.at)}. Reason: {r.pending.reason}.</div><DiffTable changes={r.pending.changes} /><div style={{ height: 14 }} /></>}
      {(A.includes('hof_inputs') || A.includes('edit')) && lastReturn?.remarks && <div className="banner b-warn"><b>{lastReturn.by}:</b> {lastReturn.remarks}</div>}
      {A.some((a) => a !== 'hof_inputs') && <div className="card actions noprint">
        {A.includes('edit') && <button className="btn pri" onClick={() => navigate('/entry/' + r.id)}>{r.status === 'RETURNED' ? 'Correct entry' : 'Edit / add marks'}</button>}
        {A.includes('submit_final') && <button className="btn ok" onClick={() => setDlg('final')}>Submit final marks to HOF</button>}
        {A.includes('coe_approve') && <><button className="btn ok" onClick={() => setDlg('coe')}>Approve (2FA) → DC&CI</button><button className="btn" onClick={() => setDlg('return')}>Return</button><button className="btn bad" onClick={() => setDlg('reject')}>Reject</button></>}
        {A.includes('dcci_approve') && <><button className="btn ok" onClick={() => setDlg('dcci')}>Final approve</button><button className="btn" onClick={() => setDlg('return')}>Return to COE</button></>}
        {A.includes('amend_decide') && <><button className="btn ok" onClick={() => setDlg('aok')}>Approve correction (2FA)</button><button className="btn bad" onClick={() => setDlg('ano')}>Reject correction</button></>}
        {A.includes('amend_request') && <button className="btn" onClick={() => navigate('/amend/' + r.id)}>Request correction</button>}
        {A.includes('report') && <button className="btn pri" onClick={() => navigate('/reports/' + r.id)}>Report / print</button>}
      </div>}
      {A.includes('hof_inputs') && <HofPanel r={r} onDone={() => { toast('Sent to COE'); navigate('/records') }} />}
      <div className="grid2">
        <div>
          <div className="card"><h2>Student</h2><dl className="kv">
            <dt>IC Number</dt><dd>{d.ic}</dd><dt>Rank / Name</dt><dd>{[d.rank, d.first, d.surname].join(' ')}</dd><dt>Decoration</dt><dd>{d.decoration || '—'}</dd>
            <dt>Regt / Corps / Branch</dt><dd>{d.corps}</dd><dt>Service</dt><dd>{d.service}</dd><dt>Course</dt><dd>{r.course} – {r.batch}</dd><dt>Assessment date</dt><dd>{fdate(d.assessment_date)}</dd>
            <dt>Marks entered</dt><dd>{r.marks_done} of {r.marks_total} subjects</dd>
            {seeTotals ? <><dt>Total marks</dt><dd>{n2(r.totals.got)} / {n2(r.totals.max)}{r.totals.complete && ` (${r.totals.pct}%) · ${r.overall}`}</dd></> : r.overall && <><dt>Overall performance</dt><dd>{r.overall}</dd></>}
          </dl></div>
          {r.items ? <div className="card"><h2>Part I – {seeTotals ? 'Objective assessment' : 'Performance (grades only)'}</h2>
            <div className="scroll"><table><thead><tr><th>Quality</th>{seeTotals && <th className="num">Marks</th>}<th>Grade</th></tr></thead>
              <tbody>{meta.items.map((it) => { const x = r.items[it.code]; return <tr key={it.code}><td>{it.section}{it.item_no} {it.label}</td>{seeTotals && <td className="num small mute">{x.kind === 'dossier' ? 'Dossier' : `${n2(x.got)}/${n2(x.max)}`}</td>}<td><b>{x.grade}</b></td></tr> })}</tbody></table></div></div>
            : <div className="card"><h2>Part I</h2><p className="mute small">Results are hidden from data entry. Subject marks entered so far are listed below.</p></div>}
          {r.subjects.length > 0 && <div className="card"><h2>Subject marks</h2><div className="scroll"><table className="wide"><thead><tr><th>Subject</th><th>Semester</th><th className="num">Marks</th><th className="num">Max</th></tr></thead>
            <tbody>{r.subjects.map((s) => <tr key={s.id}><td>{s.name}</td><td className="small">{s.semester}</td><td className="num">{d.marks?.[s.id] !== undefined ? <b>{n2(d.marks[s.id])}</b> : <span className="mute">pending</span>}</td><td className="num">{s.max}</td></tr>)}</tbody></table></div></div>}
          <div className="card"><h2>Part II – Overall assessment</h2><dl className="kv">
            <dt>Pen picture</dt><dd>{d.pen_picture || '— (HOF adds after final marks)'}</dd><dt>Dissertation</dt><dd>{d.dissertation || '—'}</dd><dt>Instructor</dt><dd>{d.instructor || '—'}</dd>
            <dt>Grading</dt><dd>{d.grading || '—'}</dd>{d.oom !== null && <><dt>Order of merit</dt><dd>{d.oom || '—'}</dd></>}<dt>Fit for</dt><dd>{d.fit_for || '—'}</dd><dt>Adverse remarks communicated</dt><dd>{d.adverse || '—'}</dd>
          </dl></div>
          {r.employment && <div className="card"><h2>7.1 Recommendation for employment</h2><div className="scroll"><table><thead><tr><th>Ser</th><th>Suitability</th><th>Y/N</th><th>Criteria for ‘Y’</th></tr></thead>
            <tbody>{EMP.map(([k, n, l]) => <tr key={k}><td>{n}</td><td>{l}</td><td><b>{r.employment[k].v}</b></td><td className="small">{crit(k)}{['ops', 'log'].includes(k) && <div className="mute">{r.employment[k].basis}</div>}</td></tr>)}</tbody></table></div></div>}
        </div>
        <div>
          <div className="card"><h2>Status & approval history</h2><ul className="tl">{r.history.map((h, i) => <li key={i}><Pill status={h.status} label={h.status_label} /><div className="small"><b>{h.by}</b> · {h.role}</div><div className="small mute">{fmt(h.at)}</div>{h.remarks && <div className="small" style={{ marginTop: 3 }}>“{h.remarks}”</div>}</li>)}</ul></div>
          {r.amendments && <div className="card"><h2>Correction history</h2>{r.amendments.length ? r.amendments.map((m) => <div key={m.id} style={{ marginBottom: 12 }}><div className="small"><b>{m.state}</b> · {m.by} {fmt(m.at)} · decided by {m.decided_by} {fmt(m.decided_at)}</div><div className="small mute">Reason: {m.reason}{m.remarks ? ' · ' + m.remarks : ''}</div><DiffTable changes={m.changes} /></div>) : <p className="mute small">No corrections.</p>}</div>}
          {r.reports && <div className="card"><h2>Generated reports</h2>{r.reports.length ? <table><tbody>{r.reports.map((p) => <tr key={p.id}><td><b>{p.report_no}</b><div className="small mute">Template v{p.template_version} · {p.generated_by}</div></td><td className="small mute">{fmt(p.generated_at)}{p.printed_at && <><br />Printed {fmt(p.printed_at)}</>}</td></tr>)}</tbody></table> : <p className="mute small">No report yet. The COE generates and prints after DC&CI final approval.</p>}</div>}
        </div>
      </div>

      {dlg === 'final' && <RemarksDialog title="Submit final marks" body={`Lock this record for entry and send it to the HOF – ${d.service}?`} okLabel="Submit" okClass="ok" onClose={() => setDlg(null)} onOk={async () => { await post(`/assessments/${r.id}/submit-final`); done('Submitted to HOF') }} />}
      {dlg === 'coe' && <OtpDialog purpose={`partial approval of ${r.ref_no}`} onClose={() => setDlg(null)} onVerified={async (otp_id, code) => { const x = await post('/approvals/coe', { ids: [r.id], otp_id, code }); done(x.approved.length ? 'Forwarded to DC&CI' : 'Not approved: ' + x.skipped.map((s) => s.reason).join(', ')) }} />}
      {dlg === 'dcci' && <RemarksDialog title="Final approval" body="The COE can then generate and print the report." okLabel="Final approve" okClass="ok" optional onClose={() => setDlg(null)} onOk={async (remarks) => { await post('/approvals/dcci', { ids: [r.id], remarks }); done('Final approved') }} />}
      {dlg === 'return' && <RemarksDialog title={user.role === 'coe' ? 'Return for correction' : 'Return to COE'} okLabel="Return" required onClose={() => setDlg(null)}
        extra={user.role === 'coe' ? [['deo', 'Central data entry (marks / details)'], ['hof', 'HOF (pen picture / recommendations)']] : null}
        onOk={async (remarks, target) => { await post('/approvals/return', { ids: [r.id], remarks, target }); toast('Returned'); navigate('/approvals') }} />}
      {dlg === 'reject' && <RemarksDialog title="Reject record" body="Rejected records cannot be resubmitted." okLabel="Reject" okClass="bad" required onClose={() => setDlg(null)} onOk={async (remarks) => { await post(`/assessments/${r.id}/reject`, { remarks }); done('Rejected') }} />}
      {dlg === 'aok' && <OtpDialog purpose={`correction to ${r.ref_no}`} onClose={() => setDlg(null)} onVerified={async (otp_id, code) => { await post(`/amendments/${r.pending.id}/approve`, { otp_id, code }); done('Correction approved – sent to DC&CI') }} />}
      {dlg === 'ano' && <RemarksDialog title="Reject correction" body="The approved values stay unchanged." okLabel="Reject correction" okClass="bad" required onClose={() => setDlg(null)} onOk={async (remarks) => { await post(`/amendments/${r.pending.id}/reject`, { remarks }); done('Correction rejected') }} />}
    </>
  )
}

/** HOF: choose one of three pen picture drafts, edit, and give Y/N for Training, Administrative, Works. */
function HofPanel({ r, onDone }) {
  const [band, setBand] = useState('')
  const drafts = useLoad(() => get(`/assessments/${r.id}/pen-drafts` + qs({ band })), [band])
  const [pen, setPen] = useState(r.data.pen_picture || '')
  const [pick, setPick] = useState(null)
  const [yn, setYn] = useState({ trg: r.data.trg || '', adm: r.data.adm || '', wks: r.data.wks || '' })
  const [errs, setErrs] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => setPick(null), [band])
  const send = async () => {
    setBusy(true)
    try { await post(`/assessments/${r.id}/hof-inputs`, { pen_picture: pen, ...yn }); onDone() }
    catch (e) { setErrs(Object.fromEntries((e.errors || []).map((x) => [x.field, x.message]))); setBusy(false) }
  }
  const e = r.employment
  return (
    <div className="card">
      <h2>HOF inputs</h2>
      <p className="small mute" style={{ marginTop: -6 }}>Overall performance: <b>{r.overall}</b>. Choose a pen picture draft, edit if needed, give your Y/N recommendations and send to the COE.</p>
      <h3>5. Pen picture</h3>
      {drafts.data && <div className="chips">{['Excellent', 'Good', 'Average'].map((b) => <button key={b} className={'chip' + (drafts.data.band === b ? ' on' : '')} onClick={() => setBand(b)}>{b}{b === drafts.data.suggested ? ' (suggested)' : ''}</button>)}</div>}
      <div className="drafts">{drafts.loading ? <Spinner /> : drafts.data?.drafts.map((t, i) => (
        <label key={i} className={'draft' + (pick === i ? ' on' : '')}><input type="radio" name="dr" checked={pick === i} onChange={() => { setPick(i); setPen(t) }} /><span><b className="small">Draft {i + 1}</b><br />{t}</span></label>))}</div>
      <Field id="pp" label="Pen picture (editable)" req error={errs.pen_picture}><textarea id="pp" style={{ minHeight: 120 }} value={pen} onChange={(ev) => setPen(ev.target.value)} /></Field>
      <h3 style={{ marginTop: 14 }}>7.1 Recommendation for employment</h3>
      <p className="small mute" style={{ marginTop: -4 }}>Operations: <b>{e.ops.v}</b> · Logistics: <b>{e.log.v}</b> (calculated) · Intelligence: <b>{e.intel.v}</b> (service HQ)</p>
      <div className="fgrid">{[['trg', '7.1.4 Training'], ['adm', '7.1.5 Administrative'], ['wks', '7.1.6 Works']].map(([k, l]) =>
        <Field key={k} id={'h' + k} label={l} req error={errs[k]}><Select id={'h' + k} value={yn[k]} onChange={(v) => setYn({ ...yn, [k]: v })} options={['Y', 'N']} /></Field>)}</div>
      <div className="actions" style={{ marginTop: 12 }}><button className="btn pri" disabled={busy} onClick={send}>Send to COE</button></div>
    </div>
  )
}
