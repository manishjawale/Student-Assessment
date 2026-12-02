import React, { useState } from 'react'
import { get, post, qs } from '../api.js'
import { ErrorBox, OtpDialog, RecTable, RemarksDialog, Select, Spinner, useApp, useLoad } from '../ui.jsx'

/** COE partial approval (with OTP) and DC&CI final approval, with select-all. */
export default function Approvals() {
  const { user, meta, toast } = useApp()
  const coe = user.role === 'coe'
  const [course, setCourse] = useState('')
  const [sel, setSel] = useState(new Set())
  const [dlg, setDlg] = useState(null)
  const list = useLoad(() => get('/assessments' + qs({ group: coe ? 'coe' : 'dcci', course_id: course })), [course])
  const amd = useLoad(() => coe ? get('/assessments' + qs({ group: 'amd' })) : Promise.resolve({ rows: [] }), [coe])
  const ids = [...sel]
  const after = (msg) => { toast(msg); setSel(new Set()); list.reload(); amd.reload() }
  const summary = (r, verb) => `${r.approved.length} record(s) ${verb}` + (r.skipped.length ? ` · ${r.skipped.length} skipped (${r.skipped.map((s) => s.ref_no + ': ' + s.reason).join('; ')})` : '')

  return (
    <>
      <div className="head"><div><h1>{coe ? 'Approvals – partial (COE)' : 'Final approval – DC&CI'}</h1>
        <div className="mute">{coe ? 'HOF has added the pen picture and recommendations. Approve to forward to DC&CI. Approval needs a one-time password.' : 'COE-approved records awaiting final approval.'}</div></div></div>
      <div className="qs"><Select value={course} onChange={setCourse} options={meta.courses.map((c) => [c.id, c.code])} placeholder="All courses" ariaLabel="Course" /></div>
      <div className="card">
        <div className="actions" style={{ marginBottom: 10, alignItems: 'center' }}>
          <button className="btn ok" disabled={!sel.size} onClick={() => setDlg('approve')}>{coe ? 'Approve selected' : 'Final approve selected'} ({sel.size})</button>
          <button className="btn" disabled={!sel.size} onClick={() => setDlg('return')}>{coe ? 'Return selected' : 'Return selected to COE'}</button>
          <span className="small mute">Tick the header box to select all.</span>
        </div>
        {list.loading ? <Spinner /> : list.error ? <ErrorBox error={list.error} /> : <RecTable rows={list.data.rows} selectable selected={sel} onSelect={setSel} />}
      </div>
      {coe && <div className="card"><h2>Corrections awaiting approval</h2>{amd.data ? <RecTable rows={amd.data.rows} /> : <Spinner />}</div>}

      {dlg === 'approve' && coe && <OtpDialog purpose={`partial approval of ${ids.length} record(s)`} onClose={() => setDlg(null)}
        onVerified={async (otp_id, code) => { const r = await post('/approvals/coe', { ids, otp_id, code }); after(summary(r, 'forwarded to DC&CI')) }} />}
      {dlg === 'approve' && !coe && <RemarksDialog title="Final approval" body={`Accord final approval to ${ids.length} record(s)? The COE can then generate and print the reports.`} okLabel="Final approve" okClass="ok" optional onClose={() => setDlg(null)}
        onOk={async (remarks) => { const r = await post('/approvals/dcci', { ids, remarks }); after(summary(r, 'final approved')) }} />}
      {dlg === 'return' && <RemarksDialog title={coe ? 'Return for correction' : 'Return to COE'} body={`${ids.length} record(s) will be sent back with your remarks.`} okLabel="Return" required onClose={() => setDlg(null)}
        extra={coe ? [['deo', 'Central data entry (marks / details)'], ['hof', 'HOF (pen picture / recommendations)']] : null}
        onOk={async (remarks, target) => { const r = await post('/approvals/return', { ids, remarks, target }); after(`${r.returned.length} record(s) returned`) }} />}
    </>
  )
}
