// Thin wrapper around fetch for the PHP API. The bearer token lives in sessionStorage (cleared when the tab closes).
const BASE = (import.meta.env && import.meta.env.VITE_API_BASE) || '/api'
let token = sessionStorage.getItem('iar_token') || ''
let onAuthLost = () => {}

export const setToken = (t) => { token = t || ''; t ? sessionStorage.setItem('iar_token', t) : sessionStorage.removeItem('iar_token') }
export const hasToken = () => !!token
export const setAuthLost = (fn) => { onAuthLost = fn }

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data || {} }
  get errors() { return this.data.errors || [] }
}

export async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data
  try { data = text ? JSON.parse(text) : {} } catch { data = { error: text } }
  if (res.status === 401 && path !== '/auth/login') onAuthLost(data.error)
  if (!res.ok) throw new ApiError(data.error || res.statusText, res.status, data)
  return data
}
export const get = (p) => api('GET', p)
export const post = (p, b = {}) => api('POST', p, b)
export const put = (p, b = {}) => api('PUT', p, b)
export const del = (p) => api('DELETE', p)

export const qs = (o) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')
  return p.length ? '?' + new URLSearchParams(p).toString() : ''
}

/** Downloads a file (e.g. CSV) from an authenticated endpoint. */
export async function download(path, filename) {
  const res = await fetch(BASE + path, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new ApiError('Download failed', res.status)
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
