const j = async (res) => { const d = await res.json().catch(() => ({})); if (!res.ok) throw Object.assign(new Error(d.error || 'Request failed'), d, { status: res.status }); return d; };
export const api = (p, o = {}) => fetch('/api' + p, { credentials: 'include', ...o }).then(j);
export const post = (p, body) => api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const send = (p, method, body) => api(p, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const del = (p) => api(p, { method: 'DELETE' });
export const upload = (p, fd) => api(p, { method: 'POST', body: fd });
export const fmt = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
export const n = (x) => Math.round(x || 0).toLocaleString('en-IN');
