import React from 'react'
import { get } from '../api.js'
import { ErrorBox, Spinner, fmt, navigate, useLoad } from '../ui.jsx'

export default function Amendments() {
  const { data, error, loading } = useLoad(() => get('/amendments'), [])
  if (loading) return <Spinner />
  if (error) return <ErrorBox error={error} />
  const pend = data.rows.filter((m) => m.state === 'Pending')
  const done = data.rows.filter((m) => m.state !== 'Pending')
  const table = (rows) => rows.length ? (
    <div className="scroll"><table className="stack"><thead><tr><th>Record</th><th>Fields changed</th><th>Reason</th><th>Requested by</th><th>Decided by</th><th>Outcome</th></tr></thead>
      <tbody>{rows.map((m) => <tr key={m.id} className="click" onClick={() => navigate('/records/' + m.assessment_id)}>
        <td><b>{m.ic}</b><div className="small mute">{m.ref_no} · {m.name}</div></td>
        <td className="small">{m.changes.map((c) => `${c.label}: ${c.old_value || '—'} → ${c.new_value || '—'}`).join('; ')}</td>
        <td>{m.reason}</td><td>{m.by}<div className="small mute">{fmt(m.at)}</div></td>
        <td>{m.decided_by || '—'}<div className="small mute">{m.decided_at ? fmt(m.decided_at) : ''}</div></td>
        <td><span className={'pill ' + (m.state === 'Approved' ? 'p-ok' : m.state === 'Rejected' ? 'p-bad' : 'p-warn')}>{m.state}</span></td></tr>)}</tbody></table></div>
  ) : <p className="mute">None.</p>
  return (
    <>
      <div className="head"><div><h1>Corrections</h1><div className="mute">Every correction to a final-approved record needs COE approval (two-factor) and DC&CI re-approval. Original and revised values are kept.</div></div></div>
      <div className="card"><h2>Pending approval ({pend.length})</h2>{table(pend)}</div>
      <div className="card"><h2>Decided</h2>{table(done)}</div>
    </>
  )
}
