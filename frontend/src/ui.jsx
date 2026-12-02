import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { get, post } from './api.js'

/* ---------- app context: user, meta, toast, navigation ---------- */
export const AppCtx = createContext(null)
export const useApp = () => useContext(AppCtx)
export const navigate = (path) => { window.location.hash = '#' + path }

export function useLoad(fn, deps = []) {
  const [state, set] = useState({ data: null, error: null, loading: true })
  const load = useCallback(() => {
    set((s) => ({ ...s, loading: true }))
    return fn().then((data) => set({ data, error: null, loading: false }), (error) => set({ data: null, error, loading: false }))
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [load])
  return { ...state, reload: load }
}

/* ---------- formatting ---------- */
export const fmt = (t) => {
  if (!t) return '—'
  const d = new Date(String(t).replace(' ', 'T'))
  return isNaN(d) ? t : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
}
export const fdate = (s) => {
  if (!s) return '—'
  const d = new Date(s + 'T00:00:00')
  return isNaN(d) ? s : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}
export const n2 = (v) => (v === null || v === undefined || v === '' || isNaN(v) ? '—' : Number.isInteger(+v) ? String(+v) : (+v).toFixed(1))
export const fullName = (r) => [r.rank, r.first, r.surname].filter(Boolean).join(' ')

/* ---------- small components ---------- */
const PILL = { DRAFT: '', VALIDATION_FAILED: 'p-bad', VALIDATION_SUCCESSFUL: 'p-info', SUBMITTED_HOF: 'p-info', PENDING_COE: 'p-gold', PENDING_DCCI: 'p-gold',
  FINAL: 'p-ok', RETURNED: 'p-warn', REJECTED: 'p-bad', AMEND_PENDING: 'p-warn', REPORT_GENERATED: 'p-ok', PUBLISHED: 'p-ok' }
export function Pill({ status, label }) {
  const { meta } = useApp()
  return <span className={'pill ' + (PILL[status] || '')}>{label || meta?.statuses?.[status] || status}</span>
}
export const Svc = ({ s }) => <span className="svc">{s === 'Air Force' ? 'AF' : s}</span>
export const Spinner = () => <div className="page-center"><div className="spinner" aria-label="Loading" /></div>
export const ErrorBox = ({ error }) => error ? <div className={'banner ' + (error.status === 403 ? 'b-bad' : 'b-warn')}>{error.message}</div> : null

export function Field({ id, label, req, error, hint, span, children }) {
  return (
    <div className={'fld' + (error ? ' err' : '')} style={span ? { gridColumn: '1/-1' } : undefined}>
      <label htmlFor={id}>{label}{req && <span className="req"> *</span>}</label>
      {children}
      {error && <div className="em">{error}</div>}
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}
export function Select({ id, value, onChange, options, placeholder = 'Select…', disabled, ariaLabel }) {
  return (
    <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label={ariaLabel}>
      {placeholder !== null && <option value="">{placeholder}</option>}
      {options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option> })}
    </select>
  )
}

export function Modal({ title, children, onClose, wide }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="ov" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" style={wide ? { maxWidth: 820 } : undefined}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}

/** Remarks / confirmation dialog. */
export function RemarksDialog({ title, body, okLabel, okClass = 'pri', required, optional, extra, onOk, onClose }) {
  const [rm, setRm] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [opt, setOpt] = useState(extra?.[0]?.[0])
  const go = async () => {
    if (required && !rm.trim()) return setErr('Remarks are required for this action.')
    setBusy(true)
    try { await onOk(rm.trim(), opt); onClose() } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Modal title={title} onClose={onClose}>
      {body && <p className="mute">{body}</p>}
      {extra && <div className="fld" style={{ marginBottom: 10 }}><label>Send back to</label>
        {extra.map(([v, l]) => <label key={v} style={{ fontWeight: 400, display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" name="xopt" checked={opt === v} onChange={() => setOpt(v)} style={{ width: 20, minHeight: 20 }} /> {l}</label>)}</div>}
      {(required || optional) && <Field id="rmk" label={'Remarks' + (required ? '' : ' (optional)')} req={required} error={err}><textarea id="rmk" value={rm} onChange={(e) => setRm(e.target.value)} /></Field>}
      {!required && !optional && err && <div className="err-box">{err}</div>}
      <div className="actions" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className={'btn ' + okClass} onClick={go} disabled={busy}>{okLabel}</button>
      </div>
    </Modal>
  )
}

/** Two-factor dialog: requests an OTP, then calls onVerified(otp_id, code). */
export function OtpDialog({ purpose, onVerified, onClose }) {
  const [otp, setOtp] = useState(null)
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { post('/otp', { purpose }).then(setOtp, (e) => setErr(e.message)) }, [purpose])
  const go = async () => {
    setBusy(true); setErr('')
    try { await onVerified(otp?.otp_id ?? null, code); onClose() } catch (e) { setErr(e.message); setBusy(false) }
  }
  if (otp?.disabled) return <RemarksDialog title="Confirm approval" body={`Two-factor is disabled in settings. Confirm: ${purpose}.`} okLabel="Approve" okClass="ok" onOk={() => onVerified(null, '')} onClose={onClose} />
  return (
    <Modal title="Two-factor verification" onClose={onClose}>
      <p className="mute">A one-time password has been sent to {otp?.sent_to || 'your registered mobile'}. Enter it to confirm: <b>{purpose}</b>.</p>
      {otp?.demo_code && <div className="banner b-info small">Demo mode – OTP: <b>{otp.demo_code}</b> (turn off <code>otp_demo</code> in production)</div>}
      <Field id="otp" label="6-digit OTP" error={err}>
        <input id="otp" className="otp" inputMode="numeric" maxLength={6} autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && go()} />
      </Field>
      <div className="actions" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn ok" onClick={go} disabled={busy || code.length !== 6 || !otp}>Verify & approve</button>
      </div>
    </Modal>
  )
}

/** Standard record table. */
export function RecTable({ rows, selectable, selected, onSelect }) {
  const { user } = useApp()
  if (!rows?.length) return <p className="mute" style={{ padding: '12px 0' }}>No records here.</p>
  const head = ['admin', 'coe'].includes(user.role) ? 'Total' : user.role === 'deo' ? 'Marks entered' : 'Overall grade'
  const all = selectable && rows.every((r) => selected.has(r.id))
  const toggle = (id) => { const s = new Set(selected); s.has(id) ? s.delete(id) : s.add(id); onSelect(s) }
  return (
    <div className="scroll"><table className="stack">
      <thead><tr>
        {selectable && <th className="cb"><input type="checkbox" aria-label="Select all" checked={all} onChange={() => onSelect(all ? new Set() : new Set(rows.map((r) => r.id)))} /></th>}
        <th>Record</th><th>IC Number</th><th>Name</th><th>Service</th><th>Course</th><th>{head}</th><th>Status</th><th>Updated</th>
      </tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.id} className="click" onClick={(e) => !e.target.closest('td.cb') && navigate('/records/' + r.id)}>
          {selectable && <td className="cb"><input type="checkbox" aria-label={'Select ' + r.ic} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>}
          <td>{r.ref_no}</td><td><b>{r.ic}</b></td><td>{fullName(r)}</td><td><Svc s={r.service} /></td><td>{r.course} {r.batch}</td><td>{r.result}</td>
          <td><Pill status={r.status} label={r.status_label} /></td><td className="small mute">{fmt(r.updated_at)}</td>
        </tr>))}
      </tbody>
    </table></div>
  )
}

export function DiffTable({ changes }) {
  return (
    <div className="scroll"><table className="stack"><thead><tr><th>Field</th><th>Original value</th><th>Revised value</th></tr></thead>
      <tbody>{changes.map((c, i) => <tr key={i}><td>{c.label}</td><td className="diff-old">{c.old_value || '—'}</td><td className="diff-new">{c.new_value || '—'}</td></tr>)}</tbody></table></div>
  )
}
