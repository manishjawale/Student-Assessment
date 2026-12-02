import React, { useState } from 'react'
import { get, post } from '../api.js'
import { ErrorBox, Pill, RemarksDialog, Spinner, fdate, fmt, navigate, useApp, useLoad } from '../ui.jsx'

const SECS = { 1: 'Personal Qualities', 2: 'Intellectual Strengths', 3: 'Domain Strength and Contemporary Knowledge', 4: 'Tri-Services Domain Awareness' }
const EMP = [['ops', '7.1.1', 'Operations'], ['log', '7.1.2', 'Logistics'], ['intel', '7.1.3', 'Intelligence'], ['trg', '7.1.4', 'Training'], ['adm', '7.1.5', 'Administrative'], ['wks', '7.1.6', 'Works']]

export function Reports() {
  const { data, error, loading } = useLoad(() => get('/reports'), [])
  return (
    <>
      <div className="head"><div><h1>Reports & printing</h1><div className="mute">Only the COE generates and prints reports, after DC&CI final approval.</div></div></div>
      <div className="card">{loading ? <Spinner /> : error ? <ErrorBox error={error} /> : !data.rows.length ? <p className="mute">No final-approved records yet.</p> :
        <div className="scroll"><table className="stack"><thead><tr><th>IC Number</th><th>Name</th><th>Course</th><th>Status</th><th>Latest report</th><th></th></tr></thead>
          <tbody>{data.rows.map((r) => <tr key={r.id}><td><b>{r.ic}</b></td><td>{r.name}</td><td>{r.course} {r.batch}</td><td><Pill status={r.status} label={r.status_label} /></td>
            <td className="small">{r.latest ? <>{r.latest.report_no}<br /><span className="mute">{fmt(r.latest.generated_at)}</span></> : <span className="mute">Not generated</span>}</td>
            <td>{r.locked ? <span className="small mute">Locked – correction pending</span> : <button className="btn sm pri" onClick={() => navigate('/reports/' + r.id)}>{r.latest ? 'Open' : 'Generate'}</button>}</td></tr>)}</tbody></table></div>}</div>
    </>
  )
}

/** A4 certificate in the ReportGenerator layout. Print uses the browser dialog (choose “Save as PDF” for a PDF). */
export function ReportView({ id }) {
  const { toast } = useApp()
  const { data, error, loading, reload } = useLoad(() => get(`/assessments/${id}/report`), [id])
  const [confirm, setConfirm] = useState(false)
  if (loading) return <Spinner />
  if (error) return <ErrorBox error={error} />
  const { data: d, template: T, report: rep, grades, employment: e, items, assessment: a } = data
  const generate = async () => { await post(`/assessments/${id}/report`); toast('Report generated'); reload() }
  const print = async () => {
    window.print()
    try { await post(`/reports/${rep.id}/printed`); reload() } catch (x) { toast(x.message) }
  }
  return (
    <>
      <div className="head">
        <div><div className="mute small">{a.ref_no} · version {a.version}</div><h1>Assessment report – {[d.rank, d.first, d.surname].join(' ')}</h1>
          <div className="mute small">{rep ? `Issued ${rep.report_no} on ${fmt(rep.generated_at)}` : 'Preview. Generate to issue a report number.'}</div></div>
        <div className="actions noprint">
          <button className="btn" onClick={() => navigate('/records/' + id)}>Back</button>
          {rep ? <><button className="btn" onClick={() => setConfirm(true)}>Regenerate</button><button className="btn pri" onClick={print}>Print / Save as PDF</button></> : <button className="btn pri" onClick={generate}>Generate report</button>}
        </div>
      </div>
      <div className="banner b-info noprint small">Subject master → marks → grades → report template v{T.version} → print. Layout follows the ReportGenerator sheet; 7.1 shows the six employment rows with Y/N.</div>
      <div className="sheet-wrap"><div className="sheet">
        {!rep && <div className="wm">PREVIEW – NOT VALID</div>}
        <div className="hdr">{T.show_logos ? <img src="/logo-left.png" alt="" /> : <span />}<div className="c"><div className="inst">{T.institute}</div><div className="rt">{T.title} : {a.course} – {a.batch}</div></div>{T.show_logos ? <img src="/logo-right.png" alt="" /> : <span />}</div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>
          <tr><td className="lbl">NUMBER</td><td>{d.ic}</td><td className="lbl">RANK</td><td>{d.rank}</td></tr>
          <tr><td className="lbl">SURNAME</td><td>{d.surname}</td><td className="lbl">FIRST NAME</td><td>{d.first}</td></tr>
          <tr><td className="lbl">DECORATION</td><td>{d.decoration || '-'}</td><td className="lbl">REGIMENT / CORPS / BRANCH</td><td>{d.corps}</td></tr>
        </tbody></table>
        <div className="part">PART – I&nbsp;&nbsp;INDIVIDUAL OBJECTIVE ASSESSMENT</div>
        {[1, 2, 3, 4].map((s) => <React.Fragment key={s}><div className="grp">{s}.&nbsp;&nbsp;{SECS[s]}</div>
          <div className="p1">{items.filter((i) => i.section === s).map((it) => <React.Fragment key={it.code}><div>{it.item_no} {it.label}</div><div className="gb">{grades[it.code]}</div></React.Fragment>)}</div></React.Fragment>)}
        <div className="part">PART – II&nbsp;&nbsp;OVERALL ASSESSMENT</div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>
          <tr><td style={{ width: '6%', fontWeight: 700 }}>5.</td><td colSpan={2}><b>Pen Picture.</b> {d.pen_picture}</td></tr>
          <Row n="6." l="Research Topic (Dissertation)." v={d.dissertation} />
          <tr><td style={{ fontWeight: 700 }}>7.</td><td colSpan={2}><b>Recommendation for Employment.</b> 7.1 Most suitable for:
            <div className="emp">{EMP.map(([k, n, l]) => <React.Fragment key={k}><span>{n} {l}</span><b>{e[k]}</b></React.Fragment>)}</div></td></tr>
          <Row n="7.2" l="Recommended to be an 'Instructor'" v={d.instructor} />
          <Row n="8." l="Grading" v={d.grading} />
          <Row n="9." l="Order of Merit" v={d.oom} />
          <Row n="10." l="Fit for Challenging / Demanding / Important / Routine Grade 1 Staff Appointments at applicable level" v={d.fit_for} />
          <Row n="11." l="All adverse and advisory remarks as applicable have been communicated to the Student Officer" v={d.adverse} />
        </tbody></table>
        <div className="sig">{T.signatories.map((s) => <React.Fragment key={s}><div style={{ paddingTop: 22 }}>Date: {fdate(T.signature_date)}</div><div style={{ paddingTop: 22 }}>(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)<br /><b>{s}</b></div></React.Fragment>)}</div>
        <div className="foot"><span>Ref: {rep ? rep.report_no : '(not issued)'}</span><span>{T.footer}</span><span>Page 1 of 1</span></div>
      </div></div>
      {confirm && <RemarksDialog title="Regenerate report" body="A new reference number is issued and logged. Earlier copies remain in the report history." okLabel="Regenerate" onClose={() => setConfirm(false)} onOk={generate} />}
    </>
  )
}
const Row = ({ n, l, v }) => <tr><td style={{ width: '6%', fontWeight: 700 }}>{n}</td><td>{l}</td><td style={{ width: '22%', fontWeight: 700 }}>{v || '-'}</td></tr>
