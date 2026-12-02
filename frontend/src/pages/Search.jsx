import React, { useState } from 'react'
import { get, qs } from '../api.js'
import { ErrorBox, Field, RecTable, Select, Spinner, useApp, useLoad } from '../ui.jsx'

const STAGES = [['draft', 'Marks entry'], ['hof', 'With HOF'], ['coe', 'Pending COE'], ['dcci', 'Pending DC&CI'], ['final', 'Final approved'], ['ret', 'Returned'], ['amd', 'Corrections'], ['rej', 'Rejected']]

/** One free-text search plus course and stage; other filters are optional. */
export default function Search() {
  const { user, meta } = useApp()
  const [f, setF] = useState({ q: '', course_id: '', group: '', service: '', batch: '', from: '', to: '' })
  const [applied, setApplied] = useState(f)
  const set = (k) => (v) => { const n = { ...f, [k]: v }; setF(n); if (k !== 'q') setApplied(n) }
  const { data, error, loading } = useLoad(() => get('/assessments' + qs(applied)), [JSON.stringify(applied)])
  return (
    <>
      <div className="head"><div><h1>Search</h1><div className="mute">{user.role === 'hof' ? `Results are limited by the server to ${user.division}, after final marks.` : 'Type any part of an IC Number, name, corps or record number.'}</div></div></div>
      <form className="card" onSubmit={(e) => { e.preventDefault(); setApplied(f) }}>
        <div className="qs">
          <input placeholder="e.g. 1111, Kumar, Signals, AR-1003" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search text" />
          <Select value={f.course_id} onChange={set('course_id')} options={meta.courses.map((c) => [c.id, c.code])} placeholder="All courses" ariaLabel="Course" />
          <Select value={f.group} onChange={set('group')} options={STAGES} placeholder="Any stage" ariaLabel="Stage" />
          <button className="btn pri">Search</button>
        </div>
        <details className="more"><summary>More filters (optional)</summary>
          <div className="fgrid" style={{ marginTop: 8 }}>
            {user.role !== 'hof' && <Field id="sv" label="Service"><Select id="sv" value={f.service} onChange={set('service')} options={meta.services} placeholder="All" /></Field>}
            <Field id="ba" label="Batch"><Select id="ba" value={f.batch} onChange={set('batch')} options={meta.batches} placeholder="All" /></Field>
            <Field id="df" label="Assessed from"><input id="df" type="date" value={f.from} onChange={(e) => set('from')(e.target.value)} /></Field>
            <Field id="dt" label="Assessed to"><input id="dt" type="date" value={f.to} onChange={(e) => set('to')(e.target.value)} /></Field>
          </div>
          <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => { const z = { q: '', course_id: '', group: '', service: '', batch: '', from: '', to: '' }; setF(z); setApplied(z) }}>Clear all</button>
        </details>
      </form>
      <div className="card">{loading ? <Spinner /> : error ? <ErrorBox error={error} /> : <><h2>{data.rows.length} result{data.rows.length === 1 ? '' : 's'}</h2><RecTable rows={data.rows} /></>}</div>
    </>
  )
}
