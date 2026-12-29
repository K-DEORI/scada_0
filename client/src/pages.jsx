import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { BarChart, Bar, PieChart, Pie, Cell, Label, LineChart, Line, XAxis, YAxis, Tooltip, Legend, CartesianGrid, ResponsiveContainer } from 'recharts';
import { api, upload, send, del, fmt, n } from './api.js';

const C = { navy: '#0F172A', teal: '#0EA5A4', blue: '#1E3A8A', amber: '#F59E0B', slate: '#94A3B8' };
const PIE = ['#1E3A8A', '#0EA5A4', '#F59E0B', '#0F766E', '#64748B', '#6366F1'];
const AXIS = { tick: { fontSize: 11, fill: '#64748B' }, axisLine: { stroke: '#E2E8F0' }, tickLine: false };
const TOOLTIP = { contentStyle: { borderRadius: 10, border: '1px solid #E2E8F0', boxShadow: '0 8px 24px rgba(15,23,42,.08)', fontSize: 13 } };
const GRID = { strokeDasharray: '3 3', vertical: false, stroke: '#E2E8F0' };
const LEGEND = {
  verticalAlign: 'top', align: 'right', height: 28, iconType: 'circle', iconSize: 9,
  wrapperStyle: { fontSize: 12, color: '#475569' },
};
const isOkStatus = (v) => (v || '').toLowerCase() === 'ok';
const statusTone = (v) => isOkStatus(v) ? 'ok' : (v || '').toLowerCase() === 'nok' ? 'warn' : 'info';

const Icon = ({ name, className = '' }) => <span className={'material-symbols-outlined ' + className} aria-hidden="true">{name}</span>;
const Card = ({ title, sub, action, className = '', children }) => (
  <section className={'card ' + className}>
    {(title || action) && <div className="card-head">
      <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>{action}
    </div>}
    {children}
  </section>
);
const Kpi = ({ icon, tone = 'blue', label, value, sub }) => (
  <div className={'kpi tone-' + tone}>
    <span className="kpi-icon"><Icon name={icon} /></span>
    <div className="kpi-body">
      <p className="kpi-label">{label}</p>
      <p className="kpi-value">{value}</p>
      {sub && <p className="kpi-sub">{sub}</p>}
    </div>
  </div>
);
const Empty = ({ t = 'No data for this date.' }) => <div className="empty"><Icon name="inbox" /><span>{t}</span></div>;
const Chart = ({ children, h = 300 }) => <div className="chart" style={{ height: h }}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>;
const pct = (a, b) => (b ? (a / b - 1) * 100 : null);
const Variance = ({ v }) => v === null ? <span className="muted">—</span> : <span className={'variance ' + (v >= 0 ? 'up' : 'down')}>{v >= 0 ? '+' : ''}{v.toFixed(1)}%</span>;
const useErr = () => { const [e, set] = useState(''); return [e, (p) => p.catch((x) => set(x.message))]; };

const INSTALLATION_COLS = [{ label: 'Area' }, { label: 'Installation' }, { label: 'Target (TPD)', num: true }, { label: 'Production (TPD)', num: true }, { label: 'Variance', num: true }];
const DRILLING_COLS = [{ label: 'Rig' }, { label: 'Well' }, { label: 'Type' }, { label: 'Plan (m)', num: true }, { label: 'Actual (m)', num: true }, { label: 'Status' }];
const PROD_SITE_COLS = [{ label: 'Production site' }, { label: 'Status' }, { label: 'Notes' }];
const DRILL_SITE_COLS = [{ label: 'Drilling site' }, { label: 'Data' }, { label: 'Status' }, { label: 'Location' }];
const EMPTY_PRODUCTION_SITE = { name: '', status: 'OK', notes: '' };
const EMPTY_DRILLING_SITE = { name: '', data: '—', status: 'OK', location: '', notes: '' };
const EMPTY_PRODUCTION_CUSTOM = { area: '', installation: '', targetTpd: '', productionTpd: '', remarks: '' };
const EMPTY_DRILLING_CUSTOM = { area: '', rig: '', well: '', wellType: 'DEVELOPMENT', planDepthM: '', actualDepthM: '', status: '', remarks: '' };

function DashTableCard({ className = '', title, sub, columns, rows, preview = 6, emptyText = 'No data available.' }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prevOverflow; window.removeEventListener('keydown', onKey); };
  }, [open]);
  const renderTable = (list) => (
    <div className="table-wrap dash-table-wrap">
      <table className="data-table dash-table">
        <thead><tr>{columns.map((c, i) => <th key={i} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
        <tbody>
          {list.length ? list.map((row, ri) => {
            const cells = Array.isArray(row) ? row : row.cells;
            return (
              <tr key={row.key ?? ri} className={row.total ? 'total-row' : ''}>
                {cells.map((cell, ci) => <td key={ci} className={columns[ci]?.num ? 'num' : ''}>{cell}</td>)}
              </tr>
            );
          }) : <tr><td colSpan={columns.length}><Empty t={emptyText} /></td></tr>}
        </tbody>
      </table>
    </div>
  );
  const shown = rows.slice(0, preview);
  return (
    <>
      <Card className={className} title={title} sub={sub}>
        {renderTable(shown)}
        {rows.length > 0 && (
          <div className="table-more">
            <span className="muted small">Showing {shown.length} of {rows.length} rows</span>
            <button type="button" className="btn sm teal" onClick={() => setOpen(true)}><Icon name="open_in_full" />View more</button>
          </div>
        )}
      </Card>
      {open && (
        <>
          <button type="button" className="table-modal-scrim" aria-label="Close table view" onClick={() => setOpen(false)} />
          <div className="table-modal" role="dialog" aria-modal="true" aria-label={title}>
            <div className="table-modal-head">
              <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
              <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}><Icon name="close" />Close</button>
            </div>
            <div className="table-modal-body">{renderTable(rows)}</div>
          </div>
        </>
      )}
    </>
  );
}

function DevStatusManager({ type, rows, reload }) {
  const isProd = type === 'production';
  const base = isProd ? '/production-sites' : '/drilling-sites';
  const empty = isProd ? EMPTY_PRODUCTION_SITE : EMPTY_DRILLING_SITE;
  const [form, setForm] = useState(empty), [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [msg, setMsg] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const reset = () => { setForm(empty); setEditId(null); };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('');
    try {
      if (editId) await send(base + '/' + editId, 'PUT', form); else await send(base, 'POST', form);
      setMsg(`${isProd ? 'Production' : 'Drilling'} site ${editId ? 'updated' : 'added'}.`);
      reset(); await reload();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const startEdit = (row) => {
    setEditId(row.id); setErr(''); setMsg('');
    setForm(isProd
      ? { name: row.name, status: row.status, notes: row.notes || '' }
      : { name: row.name, data: row.data || '—', status: row.status, location: row.location || '', notes: row.notes || '' });
  };
  const remove = async (row) => {
    if (!window.confirm(`Delete ${isProd ? 'production' : 'drilling'} site ${row.name}?`)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await del(base + '/' + row.id);
      if (editId === row.id) reset();
      await reload();
      setMsg(`${isProd ? 'Production' : 'Drilling'} site deleted.`);
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const kind = isProd ? 'production' : 'drilling';
  return (
    <Card className="span-12" title={`${isProd ? 'Production' : 'Drilling'} site status rows`} sub={`Admin only · Manage the ${kind} site status table shown above. Changes save immediately.`}>
      {(err || msg) && <div className={'alert ' + (err ? 'error' : 'success')}><Icon name={err ? 'error' : 'check_circle'} />{err || msg}</div>}
      <div className="admin-grid">
        <form className="stack" onSubmit={submit}>
          <p className="admin-form-title">{editId ? `Edit ${kind} site` : `Add ${kind} site`}</p>
          {isProd ? (
            <>
              <label className="field"><span>Production site *</span><input value={form.name} onChange={set('name')} placeholder="ASMRDSGGS01" required /></label>
              <label className="field"><span>Status</span>
                <input list="admin-production-status" value={form.status} onChange={set('status')} placeholder="OK" />
                <datalist id="admin-production-status"><option>OK</option><option>NOK</option><option>Pending</option></datalist>
              </label>
              <label className="field"><span>Notes</span><textarea rows={2} value={form.notes} onChange={set('notes')} placeholder="Optional notes about this site" /></label>
            </>
          ) : (
            <>
              <div className="form-grid">
                <label className="field"><span>Drilling site *</span><input value={form.name} onChange={set('name')} placeholder="ARMCUE-1" required /></label>
                <label className="field"><span>Data</span>
                  <input list="admin-drilling-data" value={form.data} onChange={set('data')} placeholder="—" />
                  <datalist id="admin-drilling-data"><option>—</option><option>OK</option><option>NOK</option></datalist>
                </label>
                <label className="field"><span>Status</span>
                  <input list="admin-drilling-status" value={form.status} onChange={set('status')} placeholder="OK" />
                  <datalist id="admin-drilling-status"><option>OK</option><option>NOK</option><option>Rig Move</option><option>Rig is Released</option><option>RTDMMA is unsubscribed</option></datalist>
                </label>
                <label className="field"><span>Location</span><input value={form.location} onChange={set('location')} placeholder="N. Geleky" /></label>
              </div>
              <label className="field"><span>Notes</span><textarea rows={2} value={form.notes} onChange={set('notes')} placeholder="Optional notes about this site" /></label>
            </>
          )}
          <div className="row-actions">
            <button className="btn" type="submit" disabled={busy}><Icon name="save" />{busy ? 'Saving…' : editId ? 'Save changes' : 'Add site'}</button>
            {editId && <button className="btn ghost" type="button" onClick={reset}>Cancel</button>}
          </div>
        </form>
        <div>
          {rows.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  {isProd
                    ? <tr><th>Production site</th><th>Status</th><th>Notes</th><th></th></tr>
                    : <tr><th>Drilling site</th><th>Data</th><th>Status</th><th>Location</th><th></th></tr>}
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td><b>{row.name}</b></td>
                      {!isProd && <td className="muted">{row.data || '—'}</td>}
                      <td><span className={'badge ' + statusTone(row.status)}>{row.status}</span></td>
                      {isProd
                        ? <td className="muted">{row.notes || '—'}</td>
                        : <td>{row.location || '—'}</td>}
                      <td><div className="row-actions">
                        <button type="button" className="btn sm ghost" disabled={busy} onClick={() => startEdit(row)}><Icon name="edit" />Edit</button>
                        <button type="button" className="btn sm danger" disabled={busy} onClick={() => remove(row)}><Icon name="delete" />Delete</button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty t={`No ${kind} sites yet. Add the first one.`} />}
        </div>
      </div>
    </Card>
  );
}

function DevProductionCustom({ date, onChanged }) {
  const [rows, setRows] = useState([]), [form, setForm] = useState(EMPTY_PRODUCTION_CUSTOM), [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [msg, setMsg] = useState('');
  const load = () => api('/dashboard/production-custom?date=' + date).then(setRows).catch((e) => setErr(e.message));
  useEffect(() => {
    setForm(EMPTY_PRODUCTION_CUSTOM); setEditId(null); setErr(''); setMsg('');
    load();
  }, [date]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const reset = () => { setForm(EMPTY_PRODUCTION_CUSTOM); setEditId(null); };
  const refresh = async () => { await load(); if (onChanged) await onChanged(); };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('');
    try {
      const payload = { ...form, reportDate: date };
      if (editId) await send('/dashboard/production-custom/' + editId, 'PUT', payload); else await send('/dashboard/production-custom', 'POST', payload);
      setMsg(editId ? 'Custom installation row updated.' : 'Custom installation row added.');
      reset(); await refresh();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const startEdit = (row) => {
    setEditId(row.id); setErr(''); setMsg('');
    setForm({ area: row.area, installation: row.installation, targetTpd: row.targetTpd, productionTpd: row.productionTpd, remarks: row.remarks || '' });
  };
  const remove = async (row) => {
    if (!window.confirm(`Delete custom row for ${row.area} · ${row.installation}?`)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await del('/dashboard/production-custom/' + row.id);
      if (editId === row.id) reset();
      await refresh();
      setMsg('Custom installation row deleted. DPR data applies again where matched.');
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Card className="span-12" title="Installation detail table rows" sub={`Admin only · Custom rows for ${date}. Matching an existing area and installation overrides that DPR row; other rows are appended.`}>
      {(err || msg) && <div className={'alert ' + (err ? 'error' : 'success')}><Icon name={err ? 'error' : 'check_circle'} />{err || msg}</div>}
      <div className="admin-grid">
        <form className="stack" onSubmit={submit}>
          <p className="admin-form-title">{editId ? 'Edit custom row' : 'Add or override row'}</p>
          <div className="form-grid">
            <label className="field"><span>Area *</span><input value={form.area} onChange={set('area')} placeholder="AREA-A" required /></label>
            <label className="field"><span>Installation *</span><input value={form.installation} onChange={set('installation')} placeholder="GGS-1" required /></label>
            <label className="field"><span>Target (TPD)</span><input type="number" min="0" step="any" value={form.targetTpd} onChange={set('targetTpd')} placeholder="0" /></label>
            <label className="field"><span>Production (TPD)</span><input type="number" min="0" step="any" value={form.productionTpd} onChange={set('productionTpd')} placeholder="0" /></label>
            <label className="field full"><span>Remarks</span><textarea rows={2} value={form.remarks} onChange={set('remarks')} placeholder="Optional remarks" /></label>
          </div>
          <div className="row-actions">
            <button className="btn" type="submit" disabled={busy}><Icon name="save" />{busy ? 'Saving…' : editId ? 'Save changes' : 'Add row'}</button>
            {editId && <button className="btn ghost" type="button" onClick={reset}>Cancel</button>}
          </div>
        </form>
        <div>
          {rows.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Area</th><th>Installation</th><th className="num">Target (TPD)</th><th className="num">Production (TPD)</th><th>Remarks</th><th></th></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.area}</td><td><b>{row.installation}</b></td>
                      <td className="num">{n(row.targetTpd)}</td><td className="num">{n(row.productionTpd)}</td>
                      <td className="muted">{row.remarks || '—'}</td>
                      <td><div className="row-actions">
                        <button type="button" className="btn sm ghost" disabled={busy} onClick={() => startEdit(row)}><Icon name="edit" />Edit</button>
                        <button type="button" className="btn sm danger" disabled={busy} onClick={() => remove(row)}><Icon name="delete" />Delete</button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty t="No custom installation rows for this date yet." />}
        </div>
      </div>
    </Card>
  );
}

function DevDrillingCustom({ date, onChanged }) {
  const [rows, setRows] = useState([]), [form, setForm] = useState(EMPTY_DRILLING_CUSTOM), [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [msg, setMsg] = useState('');
  const load = () => api('/dashboard/drilling-custom?date=' + date).then(setRows).catch((e) => setErr(e.message));
  useEffect(() => {
    setForm(EMPTY_DRILLING_CUSTOM); setEditId(null); setErr(''); setMsg('');
    load();
  }, [date]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const reset = () => { setForm(EMPTY_DRILLING_CUSTOM); setEditId(null); };
  const refresh = async () => { await load(); if (onChanged) await onChanged(); };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('');
    try {
      const payload = { ...form, reportDate: date };
      if (editId) await send('/dashboard/drilling-custom/' + editId, 'PUT', payload); else await send('/dashboard/drilling-custom', 'POST', payload);
      setMsg(editId ? 'Custom drilling row updated.' : 'Custom drilling row added.');
      reset(); await refresh();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const startEdit = (row) => {
    setEditId(row.id); setErr(''); setMsg('');
    setForm({ area: row.area, rig: row.rig, well: row.well || '', wellType: row.wellType, planDepthM: row.planDepthM, actualDepthM: row.actualDepthM, status: row.status || '', remarks: row.remarks || '' });
  };
  const remove = async (row) => {
    if (!window.confirm(`Delete custom row for ${row.area} · ${row.rig}${row.well ? ' · ' + row.well : ''}?`)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await del('/dashboard/drilling-custom/' + row.id);
      if (editId === row.id) reset();
      await refresh();
      setMsg('Custom drilling row deleted. DPR data applies again where matched.');
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Card className="span-12" title="Drilling detail table rows" sub={`Admin only · Custom rows for ${date}. Matching an existing area, rig and well overrides that DPR row; other rows are appended.`}>
      {(err || msg) && <div className={'alert ' + (err ? 'error' : 'success')}><Icon name={err ? 'error' : 'check_circle'} />{err || msg}</div>}
      <div className="admin-grid">
        <form className="stack" onSubmit={submit}>
          <p className="admin-form-title">{editId ? 'Edit custom row' : 'Add or override row'}</p>
          <div className="form-grid">
            <label className="field"><span>Area *</span><input value={form.area} onChange={set('area')} placeholder="AREA-A" required /></label>
            <label className="field"><span>Rig *</span><input value={form.rig} onChange={set('rig')} placeholder="RIG-101" required /></label>
            <label className="field"><span>Well</span><input value={form.well} onChange={set('well')} placeholder="W-01" /></label>
            <label className="field"><span>Well type</span>
              <select value={form.wellType} onChange={set('wellType')}><option>DEVELOPMENT</option><option>EXPLORATORY</option></select>
            </label>
            <label className="field"><span>Plan depth (m)</span><input type="number" min="0" step="any" value={form.planDepthM} onChange={set('planDepthM')} placeholder="0" /></label>
            <label className="field"><span>Actual depth (m)</span><input type="number" min="0" step="any" value={form.actualDepthM} onChange={set('actualDepthM')} placeholder="0" /></label>
            <label className="field"><span>Status</span>
              <input list="admin-drilling-row-status" value={form.status} onChange={set('status')} placeholder="Drilling" />
              <datalist id="admin-drilling-row-status"><option>Drilling</option><option>Completed</option><option>Planned</option><option>Suspended</option></datalist>
            </label>
            <label className="field full"><span>Remarks</span><textarea rows={2} value={form.remarks} onChange={set('remarks')} placeholder="Optional remarks" /></label>
          </div>
          <div className="row-actions">
            <button className="btn" type="submit" disabled={busy}><Icon name="save" />{busy ? 'Saving…' : editId ? 'Save changes' : 'Add row'}</button>
            {editId && <button className="btn ghost" type="button" onClick={reset}>Cancel</button>}
          </div>
        </form>
        <div>
          {rows.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Area</th><th>Rig</th><th>Well</th><th>Type</th><th className="num">Plan (m)</th><th className="num">Actual (m)</th><th>Status</th><th>Remarks</th><th></th></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.area}</td><td><b>{row.rig}</b></td><td>{row.well || '—'}</td>
                      <td><span className="chip">{row.wellType}</span></td>
                      <td className="num">{n(row.planDepthM)}</td><td className="num">{n(row.actualDepthM)}</td>
                      <td><span className="badge info">{row.status || '—'}</span></td>
                      <td className="muted">{row.remarks || '—'}</td>
                      <td><div className="row-actions">
                        <button type="button" className="btn sm ghost" disabled={busy} onClick={() => startEdit(row)}><Icon name="edit" />Edit</button>
                        <button type="button" className="btn sm danger" disabled={busy} onClick={() => remove(row)}><Icon name="delete" />Delete</button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty t="No custom drilling rows for this date yet." />}
        </div>
      </div>
    </Card>
  );
}

function AdminDashboardData() {
  const [tab, setTab] = useState('PRODUCTION');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [prodSites, setProdSites] = useState([]), [drillSites, setDrillSites] = useState([]), [err, setErr] = useState('');
  const loadProdSites = () => api('/production-sites').then(setProdSites).catch((e) => setErr(e.message));
  const loadDrillSites = () => api('/drilling-sites').then(setDrillSites).catch((e) => setErr(e.message));
  useEffect(() => { loadProdSites(); loadDrillSites(); }, []);
  return (
    <>
      <div className="section-bar">
        <div className="segmented" role="tablist">
          {['PRODUCTION', 'DRILLING'].map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t[0] + t.slice(1).toLowerCase()}</button>)}
        </div>
        <div className="row-actions">
          <label className="inline-field"><Icon name="calendar_today" /><span>Custom-row date</span>
            <input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
          <Link className="btn sm ghost" to="/"><Icon name="space_dashboard" />Preview on dashboard</Link>
        </div>
      </div>
      {err && <div className="alert error"><Icon name="error" />{err}</div>}
      <div className="panels">
        {tab === 'PRODUCTION' ? (
          <>
            <DevStatusManager key="prod-sites" type="production" rows={prodSites} reload={loadProdSites} />
            <DevProductionCustom date={date} />
          </>
        ) : (
          <>
            <DevStatusManager key="drill-sites" type="drilling" rows={drillSites} reload={loadDrillSites} />
            <DevDrillingCustom date={date} />
          </>
        )}
      </div>
    </>
  );
}

export function Dashboard() {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10)), [tab, setTab] = useState('PRODUCTION');
  const [p, setP] = useState(), [d, setD] = useState(), [tr, setTr] = useState([]);
  const [prodSites, setProdSites] = useState([]), [drillSites, setDrillSites] = useState([]), [err, setErr] = useState('');
  const loadP = () => api('/analytics/production?date=' + date).then(setP).catch((e) => setErr(e.message));
  const loadD = () => api('/analytics/drilling?date=' + date).then(setD).catch((e) => setErr(e.message));
  const loadProdSites = () => api('/production-sites').then(setProdSites).catch((e) => setErr(e.message));
  const loadDrillSites = () => api('/drilling-sites').then(setDrillSites).catch((e) => setErr(e.message));
  useEffect(() => { setErr(''); loadP(); loadD(); api('/analytics/trend?days=30').then(setTr).catch((e) => setErr(e.message)); }, [date]);
  useEffect(() => { loadProdSites(); loadDrillSites(); }, []);
  const groups = p ? [...new Set(p.rows.map((r) => r.area))] : [];
  const totalVariance = p ? pct(p.totalProduction, p.totalTarget) : null;
  const installationRows = p && p.rows.length ? groups.flatMap((a) => {
    const rs = p.rows.filter((r) => r.area === a), t = p.areas.find((x) => x.area === a);
    return [
      ...rs.map((r, i) => [i === 0 ? <span className="area-tag">{a}</span> : '', r.installation, n(r.targetTpd), n(r.productionTpd), <Variance v={pct(r.productionTpd, r.targetTpd)} />]),
      { total: true, cells: [a, 'Total', n(t.target), n(t.production), <Variance v={pct(t.production, t.target)} />] },
    ];
  }) : [];
  const drillRows = d && d.rows.length ? d.rows.map((r) => [<b>{r.rig}</b>, r.well, <span className="chip">{r.wellType}</span>, n(r.planDepthM), n(r.actualDepthM), <span className="badge info">{r.status || '—'}</span>]) : [];
  const prodSiteRows = prodSites.map((s) => [<b>{s.name}</b>, <span className={'badge ' + statusTone(s.status)}>{s.status}</span>, <span className="muted">{s.notes || '—'}</span>]);
  const drillSiteRows = drillSites.map((s) => [<b>{s.name}</b>, <span className="muted">{s.data || '—'}</span>, <span className={'badge ' + statusTone(s.status)}>{s.status}</span>, s.location || '—']);
  return (
    <div className="page">
      <div className="section-bar">
        <div className="segmented" role="tablist">
          {['PRODUCTION', 'DRILLING'].map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t[0] + t.slice(1).toLowerCase()}</button>)}
        </div>
        <label className="inline-field"><Icon name="calendar_today" /><span>Report date</span>
          <input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
      </div>

      {err && <div className="alert error"><Icon name="error" />{err}</div>}

      {tab === 'PRODUCTION' && (p ? (p.rows.length ? (<>
        <div className="metrics">
          <Kpi tone="teal" icon="oil_barrel" label="Total production" value={n(p.totalProduction)} sub="barrels per day (TPD)" />
          <Kpi tone="blue" icon="flag" label="Total target" value={n(p.totalTarget)} sub="barrels per day (TPD)" />
          <Kpi tone={totalVariance !== null && totalVariance < 0 ? 'amber' : 'green'} icon="trending_up" label="Variance vs target" value={totalVariance === null ? '—' : (totalVariance >= 0 ? '+' : '') + totalVariance.toFixed(1) + '%'} sub={totalVariance !== null && totalVariance < 0 ? 'Below target' : 'On or above target'} />
          <Kpi tone="slate" icon="location_on" label="Areas reporting" value={p.areas.length} sub={`${p.rows.length} installations`} />
        </div>
        <div className="panels">
          <Card className="span-8" title="Target vs production by SCADA group" sub="Current report date, grouped by area">
            <Chart h={320}>
              <BarChart data={p.areas.map((a) => ({ name: a.area, Target: a.target, Production: a.production }))}
                margin={{ top: 4, right: 12, left: 4, bottom: 4 }} barGap={6} barCategoryGap="26%">
                <CartesianGrid {...GRID} />
                <XAxis dataKey="name" {...AXIS} interval={0} tickMargin={10} />
                <YAxis {...AXIS} width={48} />
                <Tooltip {...TOOLTIP} />
                <Legend {...LEGEND} />
                <Bar dataKey="Target" fill={C.slate} radius={[5, 5, 0, 0]} maxBarSize={34} />
                <Bar dataKey="Production" fill={C.teal} radius={[5, 5, 0, 0]} maxBarSize={34} />
              </BarChart>
            </Chart>
          </Card>
          <Card className="span-4" title="Production share by area" sub={`${n(p.totalProduction)} TPD total`}>
            <Chart h={320}>
              <PieChart margin={{ top: 4, right: 8, bottom: 4, left: 8 }}>
                <Pie data={p.areas} dataKey="production" nameKey="area" cx="50%" cy="39%" innerRadius={56} outerRadius={92} paddingAngle={2} stroke="#fff" strokeWidth={2}>
                  {p.areas.map((_, i) => <Cell key={i} fill={PIE[i % PIE.length]} />)}
                </Pie>
                <Tooltip {...TOOLTIP} />
                <Legend verticalAlign="bottom" height={64} iconType="circle" iconSize={9}
                  wrapperStyle={{ fontSize: 11.5, lineHeight: '20px', color: '#475569', width: '100%' }} />
              </PieChart>
            </Chart>
          </Card>
          <Card className="span-12" title="30-day production trend" sub="Target vs production across all areas">
            <Chart h={320}>
              <LineChart data={tr} margin={{ top: 4, right: 16, left: 4, bottom: 4 }}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="date" {...AXIS} tickMargin={10} minTickGap={24} tickFormatter={(v) => String(v).slice(5)} />
                <YAxis {...AXIS} width={48} />
                <Tooltip {...TOOLTIP} />
                <Legend {...LEGEND} />
                <Line dataKey="target" name="Target" stroke={C.slate} dot={false} strokeWidth={2} />
                <Line dataKey="production" name="Production" stroke={C.teal} dot={false} strokeWidth={2.5} />
              </LineChart>
            </Chart>
          </Card>
          <DashTableCard className="span-12" title="Installation detail" sub="Target, production and variance by area" columns={INSTALLATION_COLS} rows={installationRows} />
        </div>
      </>) : <Empty />) : <Empty t="Loading production data…" />)}

      {tab === 'DRILLING' && (d ? (d.rows.length ? (<>
        <div className="metrics">
          <Kpi tone="blue" icon="flag" label="FY target" value={n(d.fyTargetM) + ' m'} sub="Financial year" />
          <Kpi tone="teal" icon="straighten" label="Meterage achieved" value={n(d.meterageAchievedM) + ' m'} sub={`${((d.meterageAchievedM / d.fyTargetM) * 100 || 0).toFixed(1)}% of target`} />
          <Kpi tone="slate" icon="view_timeline" label="Planned wells" value={n(d.plannedWells)} sub="For the financial year" />
          <Kpi tone="green" icon="check_circle" label="Completed wells" value={n(d.completedWells)} sub="Drilled to date" />
        </div>
        <div className="panels">
          <Card className="span-12" title="Plan vs actual depth by rig" sub="Metres, current report date">
            <Chart h={380}>
              <BarChart data={d.rows.map((r) => ({ name: r.rig, well: r.well, Plan: r.planDepthM, Actual: r.actualDepthM }))}
                margin={{ top: 4, right: 16, left: 4, bottom: 4 }} barGap={6} barCategoryGap="28%">
                <CartesianGrid {...GRID} />
                <XAxis dataKey="name" {...AXIS} tick={{ fontSize: 11, fill: '#64748B' }} interval={0}
                  angle={-24} textAnchor="end" height={62} tickMargin={6} />
                <YAxis {...AXIS} width={56} />
                <Tooltip {...TOOLTIP} labelFormatter={(label, payload) => (payload?.[0]?.payload?.well ? `${label} · ${payload[0].payload.well}` : label)} />
                <Legend {...LEGEND} />
                <Bar dataKey="Plan" fill={C.slate} radius={[5, 5, 0, 0]} maxBarSize={38} />
                <Bar dataKey="Actual" fill={C.teal} radius={[5, 5, 0, 0]} maxBarSize={38} />
              </BarChart>
            </Chart>
          </Card>
          <Card className="span-6" title="FY target vs achieved" sub={`${((d.meterageAchievedM / d.fyTargetM) * 100 || 0).toFixed(1)}% of FY target achieved`}>
            <Chart h={320}>
              <PieChart margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
                <Pie data={[
                  { name: 'Achieved', value: d.meterageAchievedM },
                  { name: 'Remaining', value: Math.max(d.fyTargetM - d.meterageAchievedM, 0) },
                ]} dataKey="value" nameKey="name" cx="36%" cy="50%" innerRadius={62} outerRadius={100} paddingAngle={2} stroke="#fff" strokeWidth={2}>
                  <Cell fill={C.teal} />
                  <Cell fill="#E2E8F0" />
                  <Label value={`${((d.meterageAchievedM / d.fyTargetM) * 100 || 0).toFixed(1)}%`} position="center" fill={C.navy} fontSize={22} fontWeight={700} />
                </Pie>
                <Tooltip {...TOOLTIP} formatter={(v) => `${n(v)} m`} />
                <Legend layout="vertical" align="right" verticalAlign="middle" iconType="circle" iconSize={9}
                  wrapperStyle={{ fontSize: 12.5, color: '#475569', paddingRight: 12 }} />
              </PieChart>
            </Chart>
          </Card>
          <Card className="span-6" title="Planned vs completed wells" sub="Well delivery status">
            <Chart h={320}>
              <BarChart data={[{ name: 'Planned', v: d.plannedWells }, { name: 'Completed', v: d.completedWells }]}
                margin={{ top: 4, right: 16, left: 4, bottom: 4 }} barCategoryGap="32%">
                <CartesianGrid {...GRID} />
                <XAxis dataKey="name" {...AXIS} tickMargin={10} />
                <YAxis allowDecimals={false} {...AXIS} width={44} />
                <Tooltip {...TOOLTIP} />
                <Bar dataKey="v" name="Wells" fill={C.blue} radius={[5, 5, 0, 0]} maxBarSize={76} />
              </BarChart>
            </Chart>
          </Card>
          <DashTableCard className="span-12" title="Drilling detail" sub="Rig, well and depth status" columns={DRILLING_COLS} rows={drillRows} />
        </div>
      </>) : <Empty />) : <Empty t="Loading drilling data…" />)}

      {tab === 'PRODUCTION' && (
        <DashTableCard className="mt" title="Production site status" sub={`${prodSites.filter((s) => isOkStatus(s.status)).length} of ${prodSites.length} sites reporting OK`} columns={PROD_SITE_COLS} rows={prodSiteRows} emptyText="No production sites configured." />
      )}

      {tab === 'DRILLING' && (
        <DashTableCard className="mt" title="Drilling site status" sub={`${drillSites.filter((s) => isOkStatus(s.status)).length} OK · ${drillSites.filter((s) => !isOkStatus(s.status)).length} need attention`} columns={DRILL_SITE_COLS} rows={drillSiteRows} emptyText="No drilling sites configured." />
      )}

    </div>
  );
}

export function History({ mine }) {
  const [sp] = useSearchParams(), [f, setF] = useState({ type: '', area: '', date: '', all: '' }), [pg, setPg] = useState(1), [r, setR] = useState(), [err, wrap] = useErr();
  const uploader = mine ? 'me' : (sp.get('uploader') || '');
  const upd = (patch) => { setF({ ...f, ...patch }); setPg(1); };
  const today = new Date().toISOString().slice(0, 10);
  useEffect(() => { setPg(1); }, [uploader]);
  useEffect(() => { const q = new URLSearchParams({ ...(f.type && { type: f.type }), ...(f.area && { area: f.area }), ...(f.date && { from: f.date, to: f.date }), ...(f.all && { all: 1 }), ...(uploader && { uploader }), page: pg }); wrap(api('/dprs?' + q).then(setR)); }, [f, pg, uploader]);
  const pages = r ? Math.max(1, Math.ceil(r.total / r.pageSize)) : 1;
  return (
    <div className="page">
      <div className="section-bar">
        <div className="date-filter">
          <label className="inline-field"><Icon name="calendar_today" /><span>Report date</span>
            <input type="date" value={f.date} max={today} onChange={(e) => upd({ date: e.target.value })} />
          </label>
          {f.date && <button className="btn sm ghost" type="button" onClick={() => upd({ date: '' })}><Icon name="close" />All dates</button>}
        </div>
      </div>
      <div className="filter-bar">
        <label className="field"><span>Report type</span>
          <select value={f.type} onChange={(e) => upd({ type: e.target.value })}><option value="">All types</option><option>PRODUCTION</option><option>DRILLING</option></select>
        </label>
        <label className="field"><span>Area</span>
          <input placeholder="e.g. AREA-A" value={f.area} onChange={(e) => upd({ area: e.target.value.toUpperCase() })} />
        </label>
        <label className="check"><input type="checkbox" checked={!!f.all} onChange={(e) => upd({ all: e.target.checked ? '1' : '' })} /> Show all versions</label>
        {r && <span className="filter-count">{r.total} record{r.total === 1 ? '' : 's'}</span>}
      </div>
      {err && <div className="alert error"><Icon name="error" />{err}</div>}
      <Card className="table-card">
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Type</th><th>Area</th><th>Version</th><th>Uploaded by</th><th>Uploaded at</th><th></th></tr></thead>
            <tbody>
              {r?.items.map((d) => (
                <tr key={d.id}>
                  <td>{d.reportDate}</td>
                  <td><span className="chip">{d.reportType}</span></td>
                  <td>{d.area}</td>
                  <td><span className="chip mono">v{d.version}</span></td>
                  <td><Link to={`/history?uploader=${d.uploadedBy.employeeId}`}>{d.uploadedBy.name}</Link></td>
                  <td className="muted">{fmt(d.uploadedAt)}</td>
                  <td><div className="row-actions"><Link className="btn sm ghost" to={`/dprs/${d.id}`}>View</Link><a className="btn sm ghost" href={`/api/dprs/${d.id}/file`}>Download</a></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {r && !r.items.length && <Empty t="No reports match these filters." />}
        {r && <div className="pager"><button className="btn sm ghost" disabled={pg <= 1} onClick={() => setPg(pg - 1)}>Previous</button><span>Page {pg} of {pages}</span><button className="btn sm ghost" disabled={pg >= pages} onClick={() => setPg(pg + 1)}>Next</button></div>}
      </Card>
    </div>
  );
}

const Rows = ({ type, rows }) => type === 'PRODUCTION'
  ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Installation</th><th className="num">Target (TPD)</th><th className="num">Production (TPD)</th><th>Remarks</th></tr></thead><tbody>{rows.map((r, i) => <tr key={i}><td>{r.installation}</td><td className="num">{n(r.targetTpd)}</td><td className="num">{n(r.productionTpd)}</td><td className="muted">{r.remarks || '—'}</td></tr>)}</tbody></table></div>
  : <div className="table-wrap"><table className="data-table"><thead><tr><th>Rig</th><th>Well</th><th>Type</th><th className="num">Plan (m)</th><th className="num">Actual (m)</th><th>Status</th></tr></thead><tbody>{rows.map((r, i) => <tr key={i}><td>{r.rig}</td><td>{r.well}</td><td><span className="chip">{r.wellType}</span></td><td className="num">{n(r.planDepthM)}</td><td className="num">{n(r.actualDepthM)}</td><td><span className="badge info">{r.status || '—'}</span></td></tr>)}</tbody></table></div>;

export function Detail() {
  const { id } = useParams(), [d, setD] = useState(), [v, setV] = useState([]), [ver, setVer] = useState(), [err, wrap] = useErr();
  useEffect(() => { setVer(); wrap(api('/dprs/' + id).then(setD)); api(`/dprs/${id}/versions`).then(setV).catch(() => {}); }, [id]);
  if (err) return <div className="page"><div className="alert error"><Icon name="error" />{err}</div></div>;
  if (!d) return <div className="page"><Empty t="Loading report…" /></div>;
  const newest = v[0] && v[0].id !== d.id ? v[0] : null;
  return (
    <div className="page">
      <Link to="/history" className="back-link"><Icon name="arrow_back" />Back to history</Link>
      <div className="detail-head">
        <div>
          <p className="eyebrow">{d.reportType} DPR</p>
          <h1>{d.area} · {d.reportDate}</h1>
          <p className="sub">Version {d.version}, uploaded by {d.uploadedBy.name}</p>
        </div>
        <span className="badge ro"><Icon name="lock" />Read-only record</span>
      </div>
      {newest && <div className="notice"><Icon name="new_releases" />A newer version (v{newest.version}) exists. <Link to={`/dprs/${newest.id}`}>Open latest</Link></div>}
      <div className="panels">
        <Card className="span-6" title="Record details">
          <dl className="detail-list">
            <dt>Version</dt><dd><span className="chip mono">v{d.version}</span></dd>
            <dt>Uploaded by</dt><dd>{d.uploadedBy.name}</dd>
            <dt>Uploaded at</dt><dd>{fmt(d.uploadedAt)}</dd>
            {d.changeReason && <><dt>Reason for new version</dt><dd>{d.changeReason}</dd></>}
            <dt>File</dt><dd>{d.file.originalName}</dd>
            <dt>SHA-256</dt><dd className="mono">{d.file.sha256.slice(0, 24)}…</dd>
          </dl>
          <div className="row-actions">
            <a className="btn sm" href={`/api/dprs/${d.id}/file`}><Icon name="download" />Download original</a>
            <button className="btn sm teal" onClick={() => api(`/dprs/${id}/verify`).then(setVer)}><Icon name="verified_user" />Verify integrity</button>
          </div>
          {ver && <div className={'notice ' + (ver.verified ? 'okb' : 'bad')}><Icon name={ver.verified ? 'check_circle' : 'warning'} />{ver.verified ? 'Integrity verified: file and record are unchanged.' : 'MISMATCH: file or record differs from what was uploaded.'}</div>}
        </Card>
        <Card className="span-6" title="Version history" sub={`${v.length} version${v.length === 1 ? '' : 's'} for this date and area`}>
          <ul className="version-list">
            {v.map((x) => (
              <li key={x.id} className={x.id === d.id ? 'current' : ''}>
                <span className="version-dot"><Icon name={x.id === d.id ? 'visibility' : 'description'} /></span>
                <div>
                  <b>Version {x.version}</b>{x.id === d.id && <span className="badge info sm">Viewing</span>}
                  <p>{fmt(x.uploadedAt)} · {x.uploadedBy.name}{x.changeReason ? ` · ${x.changeReason}` : ''}</p>
                </div>
                {x.id !== d.id && <Link className="btn sm ghost" to={`/dprs/${x.id}`}>Open</Link>}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="span-12" title="Reported data" sub="Contents captured from the uploaded workbook">
          <Rows type={d.reportType} rows={d.data.rows} />
        </Card>
      </div>
    </div>
  );
}

export function Upload() {
  const nav = useNavigate(), [type, setType] = useState('PRODUCTION'), [file, setFile] = useState(), [pv, setPv] = useState(), [reason, setReason] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const fd = () => { const f = new FormData(); f.append('file', file); f.append('reportType', type); f.append('changeReason', reason); return f; };
  const preview = async () => { setErr(''); setPv(); try { setPv(await upload('/dprs/preview', fd())); } catch (e) { setErr(e.message); } };
  const confirm = async () => { setBusy(true); setErr(''); try { nav('/dprs/' + (await upload('/dprs', fd())).id); } catch (e) { setErr(e.message); setBusy(false); } };
  return (
    <div className="page">
      <div className="panels">
        <Card className="span-7" title="Submit a report" sub="Upload the completed Excel template">
          <div className="segmented wide" role="tablist">
            {['PRODUCTION', 'DRILLING'].map((t) => <button key={t} role="tab" aria-selected={type === t} className={type === t ? 'on' : ''} onClick={() => { setType(t); setPv(); }}>{t[0] + t.slice(1).toLowerCase()}</button>)}
          </div>
          <div className="stack">
            <div className="hint-row">
              <span className="material-symbols-outlined" aria-hidden="true">description</span>
              <p>Fill the {type.toLowerCase()} template, then upload it below. <a href={`/api/templates/${type.toLowerCase()}`}>Download template</a></p>
            </div>
            <label className="dropzone">
              <input type="file" accept=".xlsx" onChange={(e) => { setFile(e.target.files[0]); setPv(); }} />
              <span className="material-symbols-outlined" aria-hidden="true">upload_file</span>
              <b>{file ? file.name : 'Choose a .xlsx workbook'}</b>
              <span>{file ? `${Math.max(1, Math.round(file.size / 1024))} KB selected` : 'Drag and drop or browse to upload'}</span>
            </label>
            {err && <div className="alert error"><Icon name="error" />{err}</div>}
            <div><button className="btn" disabled={!file} onClick={preview}><Icon name="visibility" />Preview report</button></div>
          </div>
        </Card>
        <Card className="span-5" title="Before you upload" sub="Reports are permanent and immutable">
          <ul className="info-list">
            <li><span className="material-symbols-outlined" aria-hidden="true">lock</span><div><b>Never edited or deleted</b><p>Submitted reports are stored as read-only records.</p></div></li>
            <li><span className="material-symbols-outlined" aria-hidden="true">history</span><div><b>Corrections become new versions</b><p>Uploading the same date and area again creates the next version.</p></div></li>
            <li><span className="material-symbols-outlined" aria-hidden="true">verified_user</span><div><b>Integrity is verifiable</b><p>Each record and file carries a SHA-256 hash you can check later.</p></div></li>
          </ul>
        </Card>
        {pv && <Card className="span-12" title={pv.errors?.length ? 'Please fix these problems' : `Preview: ${pv.area} · ${pv.reportDate}`} sub="Nothing is saved until you confirm">
          {pv.errors?.length ? <ul className="error-list">{pv.errors.map((e, i) => <li key={i}>{e}</li>)}</ul> : <>
            <Rows type={type} rows={pv.data.rows} />
            {pv.existingVersion > 0 && <div className="notice warn"><Icon name="warning" />A v{pv.existingVersion} already exists for this date and area. It cannot be overwritten. Uploading creates v{pv.existingVersion + 1} and keeps the old one.</div>}
            {pv.existingVersion > 0 && <label className="field"><span>Reason for the new version</span><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain what changed" /></label>}
            <div className="row-actions"><button className="btn" disabled={busy || (pv.existingVersion > 0 && !reason.trim())} onClick={confirm}>{pv.existingVersion > 0 ? 'Upload as new version' : 'Confirm and upload'}</button></div>
          </>}
        </Card>}
      </div>
    </div>
  );
}

export function Timeline() {
  const [items, setItems] = useState([]), [date, setDate] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  useEffect(() => { api('/timeline').then(setItems); }, []);
  const filtered = date ? items.filter((i) => i.date === date) : items;
  const days = filtered.reduce((m, i) => { const k = i.at.slice(0, 10); (m[k] ??= []).push(i); return m; }, {});
  return (
    <div className="page">
      <div className="section-bar">
        <div className="date-filter">
          <label className="inline-field"><Icon name="calendar_today" /><span>Report date</span>
            <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </label>
          {date && <button className="btn sm ghost" type="button" onClick={() => setDate('')}><Icon name="close" />All dates</button>}
        </div>
        <span className="filter-count date-count">{filtered.length} event{filtered.length === 1 ? '' : 's'}</span>
      </div>
      {Object.entries(days).map(([day, list]) => (
        <Card key={day} className="mb" title={day} sub={`${list.length} event${list.length === 1 ? '' : 's'}`}>
          <ul className="timeline">
            {list.map((i) => (
              <li key={i.id}>
                <span className="tl-marker"><span className="material-symbols-outlined" aria-hidden="true">{i.version > 1 ? 'autorenew' : 'upload_file'}</span></span>
                <div className="tl-body">
                  <p><b>{i.version > 1 ? `New version v${i.version}` : 'Uploaded'}</b> · {i.type} DPR for {i.area}, {i.date}</p>
                  <p className="muted">{i.by} · {fmt(i.at)}{i.reason ? ` · ${i.reason}` : ''}</p>
                </div>
                <Link className="btn sm ghost" to={`/dprs/${i.id}`}>View</Link>
              </li>
            ))}
          </ul>
        </Card>
      ))}
      {!filtered.length && <Empty t={date ? `No activity for ${date}.` : 'No activity yet.'} />}
    </div>
  );
}

export function SiteData() {
  const [tab, setTab] = useState('PRODUCTION');
  const [prod, setProd] = useState([]), [pf, setPf] = useState(EMPTY_PRODUCTION_SITE), [pe, setPe] = useState(null);
  const [drill, setDrill] = useState([]), [df, setDf] = useState(EMPTY_DRILLING_SITE), [de, setDe] = useState(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [msg, setMsg] = useState('');
  const loadProd = () => api('/production-sites').then(setProd).catch((e) => setErr(e.message));
  const loadDrill = () => api('/drilling-sites').then(setDrill).catch((e) => setErr(e.message));
  useEffect(() => { loadProd(); loadDrill(); }, []);
  const switchTab = (t) => { setTab(t); setErr(''); setMsg(''); if (t !== 'ACTIVITY') setActor(''); };

  const pSet = (k) => (e) => setPf({ ...pf, [k]: e.target.value });
  const pReset = () => { setPf(EMPTY_PRODUCTION_SITE); setPe(null); };
  const pSubmit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('');
    try {
      if (pe) await send('/production-sites/' + pe, 'PUT', pf); else await send('/production-sites', 'POST', pf);
      setMsg(pe ? 'Production site updated.' : 'Production site added.');
      pReset(); await loadProd();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const pEdit = (s) => { setPe(s.id); setErr(''); setMsg(''); setPf({ name: s.name, status: s.status, notes: s.notes }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const pRemove = async (s) => {
    if (!window.confirm(`Delete production site ${s.name}?`)) return;
    try { await del('/production-sites/' + s.id); if (pe === s.id) pReset(); await loadProd(); setMsg('Production site deleted.'); }
    catch (x) { setErr(x.message); }
  };

  const dSet = (k) => (e) => setDf({ ...df, [k]: e.target.value });
  const dReset = () => { setDf(EMPTY_DRILLING_SITE); setDe(null); };
  const dSubmit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('');
    try {
      if (de) await send('/drilling-sites/' + de, 'PUT', df); else await send('/drilling-sites', 'POST', df);
      setMsg(de ? 'Drilling site updated.' : 'Drilling site added.');
      dReset(); await loadDrill();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const dEdit = (s) => { setDe(s.id); setErr(''); setMsg(''); setDf({ name: s.name, data: s.data, status: s.status, location: s.location, notes: s.notes }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const dRemove = async (s) => {
    if (!window.confirm(`Delete drilling site ${s.name}?`)) return;
    try { await del('/drilling-sites/' + s.id); if (de === s.id) dReset(); await loadDrill(); setMsg('Drilling site deleted.'); }
    catch (x) { setErr(x.message); }
  };

  const prodOk = prod.filter((s) => isOkStatus(s.status)).length;
  const drillOk = drill.filter((s) => isOkStatus(s.status)).length;
  const drillAttention = drill.length - drillOk;

  return (
    <div className="page">
      <div className="notice"><span className="material-symbols-outlined" aria-hidden="true">admin_panel_settings</span><div><b>Admin tool.</b> Edit production and drilling site master data below. Submitted DPR records and version history are never changed here.</div></div>

      <div className="metrics">
        <Kpi tone="blue" icon="place" label="Production sites" value={prod.length} sub="From the production status board" />
        <Kpi tone="green" icon="check_circle" label="Production OK" value={prodOk} sub="Data status OK" />
        <Kpi tone="teal" icon="oil_barrel" label="Drilling sites" value={drill.length} sub="From the drilling status board" />
        <Kpi tone={drillAttention ? 'amber' : 'green'} icon="warning" label="Drilling attention" value={drillAttention} sub="Not reporting OK" />
      </div>

      <div className="section-bar">
        <div className="segmented" role="tablist">
          <button role="tab" aria-selected={tab === 'PRODUCTION'} className={tab === 'PRODUCTION' ? 'on' : ''} onClick={() => switchTab('PRODUCTION')}>Production sites <span className="tab-count">{prod.length}</span></button>
          <button role="tab" aria-selected={tab === 'DRILLING'} className={tab === 'DRILLING' ? 'on' : ''} onClick={() => switchTab('DRILLING')}>Drilling sites <span className="tab-count">{drill.length}</span></button>
        </div>
      </div>

      {(err || msg) && <div className={'alert ' + (err ? 'error' : 'success')}><Icon name={err ? 'error' : 'check_circle'} />{err || msg}</div>}

      {tab === 'PRODUCTION' && (
        <div className="panels">
          <Card className="span-5" title={pe ? 'Edit production site' : 'Add a production site'} sub="Site name and data status come from the field status board">
            <form className="stack" onSubmit={pSubmit}>
              <label className="field"><span>Production site *</span><input value={pf.name} onChange={pSet('name')} placeholder="ASMRDSGGS01" required /></label>
              <label className="field"><span>Status</span>
                <input list="production-status" value={pf.status} onChange={pSet('status')} placeholder="OK" />
                <datalist id="production-status"><option>OK</option><option>NOK</option><option>Pending</option></datalist>
              </label>
              <label className="field"><span>Notes</span><textarea rows={3} value={pf.notes} onChange={pSet('notes')} placeholder="Optional notes about this site" /></label>
              <div className="row-actions">
                <button className="btn" type="submit" disabled={busy}><Icon name="save" />{busy ? 'Saving…' : pe ? 'Save changes' : 'Add site'}</button>
                {pe && <button className="btn ghost" type="button" onClick={pReset}>Cancel</button>}
              </div>
            </form>
          </Card>
          <Card className="span-7" title="Production site table" sub="Matches the production status board; changes save immediately">
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Production site</th><th>Status</th><th>Notes</th><th>Updated</th><th></th></tr></thead>
                <tbody>
                  {prod.map((s) => (
                    <tr key={s.id}>
                      <td><b>{s.name}</b></td>
                      <td><span className={'badge ' + statusTone(s.status)}>{s.status}</span></td>
                      <td className="muted">{s.notes || '—'}</td>
                      <td className="muted">{s.updatedAt ? fmt(s.updatedAt) : '—'}</td>
                      <td><div className="row-actions"><button className="btn sm ghost" onClick={() => pEdit(s)}><Icon name="edit" />Edit</button><button className="btn sm danger" onClick={() => pRemove(s)}><Icon name="delete" />Delete</button></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!prod.length && <Empty t="No production sites yet. Add the first one." />}
          </Card>
        </div>
      )}

      {tab === 'DRILLING' && (
        <div className="panels">
          <Card className="span-5" title={de ? 'Edit drilling site' : 'Add a drilling site'} sub="Site, data, status and location from the drilling status board">
            <form className="stack" onSubmit={dSubmit}>
              <div className="form-grid">
                <label className="field"><span>Drilling site *</span><input value={df.name} onChange={dSet('name')} placeholder="ARMCUE-1" required /></label>
                <label className="field"><span>Data</span><input list="drilling-data" value={df.data} onChange={dSet('data')} placeholder="—" /></label>
                <label className="field"><span>Status</span>
                  <input list="drilling-status" value={df.status} onChange={dSet('status')} placeholder="OK" />
                  <datalist id="drilling-status"><option>OK</option><option>NOK</option><option>Rig Move</option><option>Rig is Released</option><option>RTDMMA is unsubscribed</option></datalist>
                </label>
                <label className="field"><span>Location</span><input value={df.location} onChange={dSet('location')} placeholder="N. Geleky" /></label>
              </div>
              <datalist id="drilling-data"><option>—</option><option>OK</option><option>NOK</option></datalist>
              <label className="field"><span>Notes</span><textarea rows={3} value={df.notes} onChange={dSet('notes')} placeholder="Optional notes about this site" /></label>
              <div className="row-actions">
                <button className="btn" type="submit" disabled={busy}><Icon name="save" />{busy ? 'Saving…' : de ? 'Save changes' : 'Add site'}</button>
                {de && <button className="btn ghost" type="button" onClick={dReset}>Cancel</button>}
              </div>
            </form>
          </Card>
          <Card className="span-7" title="Drilling site table" sub="Matches the drilling status board; changes save immediately">
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Drilling site</th><th>Data</th><th>Status</th><th>Location</th><th></th></tr></thead>
                <tbody>
                  {drill.map((s) => (
                    <tr key={s.id}>
                      <td><b>{s.name}</b></td>
                      <td className="muted">{s.data || '—'}</td>
                      <td><span className={'badge ' + statusTone(s.status)}>{s.status}</span></td>
                      <td>{s.location || '—'}</td>
                      <td><div className="row-actions"><button className="btn sm ghost" onClick={() => dEdit(s)}><Icon name="edit" />Edit</button><button className="btn sm danger" onClick={() => dRemove(s)}><Icon name="delete" />Delete</button></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!drill.length && <Empty t="No drilling sites yet. Add the first one." />}
          </Card>
        </div>
      )}
    </div>
  );
}

const EMPTY_EMPLOYEE_FORM = { name: '', employeeId: '', email: '', password: '', confirm: '' };
const EMPTY_RESET_FORM = { password: '', confirm: '' };
const ACTION_LABELS = {
  LOGIN: 'Signed in',
  SIGNUP: 'Created own account',
  UPLOAD: 'Uploaded DPR',
  NEW_VERSION: 'Uploaded new DPR version',
  VIEW: 'Viewed DPR',
  DOWNLOAD: 'Downloaded DPR',
  VERIFY: 'Verified DPR',
  PROD_SITE_CREATE: 'Added production site',
  PROD_SITE_UPDATE: 'Updated production site',
  PROD_SITE_DELETE: 'Deleted production site',
  DRILL_SITE_CREATE: 'Added drilling site',
  DRILL_SITE_UPDATE: 'Updated drilling site',
  DRILL_SITE_DELETE: 'Deleted drilling site',
  PROD_CUSTOM_CREATE: 'Added installation row',
  PROD_CUSTOM_UPDATE: 'Updated installation row',
  PROD_CUSTOM_DELETE: 'Deleted installation row',
  DRILL_CUSTOM_CREATE: 'Added drilling row',
  DRILL_CUSTOM_UPDATE: 'Updated drilling row',
  DRILL_CUSTOM_DELETE: 'Deleted drilling row',
  USER_CREATE: 'Created employee account',
  USER_ENABLE: 'Enabled account access',
  USER_DISABLE: 'Revoked account access',
  USER_RESET_PASSWORD: 'Reset account password',
  USER_DELETE: 'Deleted employee account',
};
const actionLabel = (action) => ACTION_LABELS[action] || action;
const displayRole = (role) => role === 'DEVELOPER' ? 'ADMIN' : role;

export function AdminDashboard() {
  const [tab, setTab] = useState('OVERVIEW');
  const [users, setUsers] = useState([]), [loadingUsers, setLoadingUsers] = useState(true);
  const [form, setForm] = useState(EMPTY_EMPLOYEE_FORM), [busy, setBusy] = useState('');
  const [days, setDays] = useState(30), [actor, setActor] = useState(''), [activity, setActivity] = useState();
  const [err, setErr] = useState(''), [msg, setMsg] = useState('');
  const [resetFor, setResetFor] = useState(null), [resetForm, setResetForm] = useState(EMPTY_RESET_FORM), [resetErr, setResetErr] = useState('');

  const loadUsers = () => api('/users').then(setUsers).catch((x) => setErr(x.message)).finally(() => setLoadingUsers(false));
  useEffect(() => { loadUsers(); }, []);
  useEffect(() => {
    if (tab !== 'ACTIVITY' && tab !== 'OVERVIEW') return undefined;
    let cancelled = false;
    const q = new URLSearchParams({ days: String(days) });
    if (actor) q.set('actor', actor);
    api('/users/activity?' + q)
      .then((res) => { if (!cancelled) setActivity(res); })
      .catch((x) => { if (!cancelled) setErr(x.message); });
    return () => { cancelled = true; };
  }, [tab, days, actor]);
  useEffect(() => {
    if (!resetFor) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setResetFor(null); };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [resetFor]);

  const switchTab = (t) => { setTab(t); setErr(''); setMsg(''); if (t !== 'ACTIVITY') setActor(''); };
  const setF = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setR = (k) => (e) => setResetForm({ ...resetForm, [k]: e.target.value });
  const closeReset = () => { if (busy !== 'reset') { setResetFor(null); setResetErr(''); } };

  const submitCreate = async (e) => {
    e.preventDefault(); setErr(''); setMsg('');
    if (form.password !== form.confirm) { setErr('Passwords do not match'); return; }
    setBusy('create');
    try {
      await send('/users', 'POST', { name: form.name, employeeId: form.employeeId, email: form.email, password: form.password });
      setMsg(`Employee account ${form.employeeId.trim()} created.`);
      setForm(EMPTY_EMPLOYEE_FORM);
      await loadUsers();
    } catch (x) { setErr(x.message); } finally { setBusy(''); }
  };

  const toggleAccess = async (u) => {
    const activate = !u.active;
    if (!activate && !window.confirm(`Revoke access for ${u.name} (${u.employeeId})? They will be signed out on their next request.`)) return;
    setBusy('access:' + u.id); setErr(''); setMsg('');
    try {
      await send(`/users/${u.id}/access`, 'PATCH', { active: activate });
      setMsg(`${u.name} account access ${activate ? 'enabled' : 'revoked'}.`);
      await loadUsers();
    } catch (x) { setErr(x.message); } finally { setBusy(''); }
  };

  const removeUser = async (u) => {
    if (!window.confirm(`Delete employee account ${u.name} (${u.employeeId})? This cannot be undone.`)) return;
    setBusy('delete:' + u.id); setErr(''); setMsg('');
    try {
      await del('/users/' + u.id);
      setMsg(`Employee account ${u.employeeId} deleted.`);
      await loadUsers();
    } catch (x) { setErr(x.message); } finally { setBusy(''); }
  };

  const openReset = (u) => { setResetFor(u); setResetForm(EMPTY_RESET_FORM); setResetErr(''); setErr(''); setMsg(''); };
  const submitReset = async (e) => {
    e.preventDefault(); setResetErr('');
    if (resetForm.password !== resetForm.confirm) { setResetErr('Passwords do not match'); return; }
    setBusy('reset'); setErr(''); setMsg('');
    try {
      await send(`/users/${resetFor.id}/reset-password`, 'POST', { password: resetForm.password });
      const name = resetFor.name;
      setResetFor(null); setResetForm(EMPTY_RESET_FORM);
      setMsg(`Password reset for ${name}.`);
      await loadUsers();
    } catch (x) { setResetErr(x.message); } finally { setBusy(''); }
  };

  const total = users.length, activeCount = users.filter((u) => u.active).length;
  const revokedCount = total - activeCount;
  const employeeCount = users.filter((u) => u.role !== 'DEVELOPER').length;
  const adminCount = users.filter((u) => u.role === 'DEVELOPER').length;
  const actEmployees = activity?.employees ?? [], actEvents = activity?.events ?? [];
  const periodEvents = actEmployees.reduce((t, u) => t + u.eventCount, 0);
  const periodLogins = actEmployees.reduce((t, u) => t + u.loginCount, 0);
  const periodUploads = actEmployees.reduce((t, u) => t + u.uploadCount, 0);
  const recentPreview = actEvents.slice(0, 6);
  const renderEventsTable = (list) => (
    <div className="table-wrap">
      <table className="data-table">
        <thead><tr><th>When</th><th>Employee</th><th>Action</th><th>Details</th></tr></thead>
        <tbody>
          {list.map((ev) => (
            <tr key={ev.id}>
              <td className="muted">{fmt(ev.at)}</td>
              <td><b>{ev.actorName}</b>{ev.actorName !== ev.actor && <div className="muted small">{ev.actor}</div>}</td>
              <td><span className="badge info">{actionLabel(ev.action)}</span></td>
              <td>{ev.reportType ? `${ev.reportType} DPR · ${ev.area} · ${ev.reportDate}${ev.version ? ` · v${ev.version}` : ''}` : <span className="muted">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="page">
      <div className="admin-hero">
        <div className="admin-hero-copy">
          <span className="admin-hero-icon"><Icon name="admin_panel_settings" /></span>
          <div>
            <span className="admin-hero-kicker">Administration</span>
            <h2>Admin dashboard</h2>
            <p>Control employee access, monitor activity and manage dashboard data from one place. Admin accounts are protected.</p>
          </div>
        </div>
        <div className="admin-hero-actions">
          <button type="button" className="btn" onClick={() => switchTab('ACCOUNTS')}><Icon name="person_add" />Manage accounts</button>
          <button type="button" className="btn ghost" onClick={() => switchTab('ACTIVITY')}><Icon name="monitor_heart" />View activity</button>
          <Link className="btn ghost" to="/sites"><Icon name="database" />Site data</Link>
        </div>
      </div>

      {tab === 'OVERVIEW' && (
        <div className="metrics">
          <Kpi tone="blue" icon="group" label="Total accounts" value={total} sub="Employee and admin logins" />
          <Kpi tone="green" icon="check_circle" label="Active accounts" value={activeCount} sub="Can sign in now" />
          <Kpi tone={revokedCount ? 'amber' : 'slate'} icon="block" label="Access revoked" value={revokedCount} sub="Sign-in disabled" />
          <Kpi tone="teal" icon="bolt" label="Events" value={activity ? n(periodEvents) : '—'} sub={`Last ${days} days`} />
        </div>
      )}

      {tab === 'ACCOUNTS' && (
        <div className="metrics">
          <Kpi tone="blue" icon="group" label="Total accounts" value={total} sub="All login accounts" />
          <Kpi tone="green" icon="check_circle" label="Active accounts" value={activeCount} sub="Can sign in now" />
          <Kpi tone={revokedCount ? 'amber' : 'slate'} icon="block" label="Access revoked" value={revokedCount} sub="Sign-in disabled" />
          <Kpi tone="teal" icon="badge" label="Employee accounts" value={employeeCount} sub="Non-admin accounts" />
        </div>
      )}

      {tab === 'ACTIVITY' && (
        <div className="metrics">
          <Kpi tone="blue" icon="bolt" label="Events" value={activity ? n(periodEvents) : '—'} sub={`Last ${days} days`} />
          <Kpi tone="green" icon="login" label="Logins" value={activity ? n(periodLogins) : '—'} sub="Successful sign-ins" />
          <Kpi tone="teal" icon="upload_file" label="Uploads" value={activity ? n(periodUploads) : '—'} sub="DPR uploads and revisions" />
          <Kpi tone="slate" icon="groups" label="Active accounts" value={activeCount} sub="With login access" />
        </div>
      )}

      <div className="section-bar">
        <div className="segmented" role="tablist">
          <button role="tab" aria-selected={tab === 'OVERVIEW'} className={tab === 'OVERVIEW' ? 'on' : ''} onClick={() => switchTab('OVERVIEW')}>Overview</button>
          <button role="tab" aria-selected={tab === 'ACCOUNTS'} className={tab === 'ACCOUNTS' ? 'on' : ''} onClick={() => switchTab('ACCOUNTS')}>Accounts <span className="tab-count">{users.length}</span></button>
          <button role="tab" aria-selected={tab === 'DATA'} className={tab === 'DATA' ? 'on' : ''} onClick={() => switchTab('DATA')}>Dashboard data</button>
          <button role="tab" aria-selected={tab === 'ACTIVITY'} className={tab === 'ACTIVITY' ? 'on' : ''} onClick={() => switchTab('ACTIVITY')}>Activity</button>
        </div>
        {tab === 'ACTIVITY' && (
          <div className="admin-filters">
            <label className="inline-field"><Icon name="schedule" /><span>Period</span>
              <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </select>
            </label>
            <label className="inline-field"><Icon name="person" /><span>Account</span>
              <select value={actor} onChange={(e) => setActor(e.target.value)}>
                <option value="">All accounts</option>
                {users.map((u) => <option key={u.id} value={u.employeeId}>{u.name} ({u.employeeId})</option>)}
              </select>
            </label>
          </div>
        )}
      </div>

      {(err || msg) && <div className={'alert ' + (err ? 'error' : 'success')}><Icon name={err ? 'error' : 'check_circle'} />{err || msg}</div>}

      {tab === 'OVERVIEW' && (
        <div className="panels">
          <Card className="span-8" title="Recent activity" sub={activity ? `Latest ${recentPreview.length} event${recentPreview.length === 1 ? '' : 's'} from the last ${activity.days} days` : 'Loading recent activity…'}
            action={<button type="button" className="btn sm teal" onClick={() => switchTab('ACTIVITY')}><Icon name="open_in_full" />Open activity</button>}>
            {recentPreview.length ? renderEventsTable(recentPreview) : <Empty t={activity ? `No activity recorded in the last ${activity.days} days.` : 'Loading recent activity…'} />}
          </Card>
          <div className="span-4 admin-overview-side">
            <Card title="Access snapshot" sub="Current account posture">
              <div className="admin-stats">
                <div className="admin-stat"><span>Active access</span><b>{activeCount} of {total}</b></div>
                <div className="admin-stat"><span>Revoked access</span><b>{revokedCount}</b></div>
                <div className="admin-stat"><span>Admin accounts</span><b>{adminCount}</b></div>
                <div className="admin-stat"><span>Employee accounts</span><b>{employeeCount}</b></div>
              </div>
            </Card>
            <Card title="Period activity" sub={`Last ${days} days across all accounts`}>
              <div className="admin-stats">
                <div className="admin-stat"><span>Logins</span><b>{activity ? n(periodLogins) : '—'}</b></div>
                <div className="admin-stat"><span>DPR uploads</span><b>{activity ? n(periodUploads) : '—'}</b></div>
                <div className="admin-stat"><span>Total events</span><b>{activity ? n(periodEvents) : '—'}</b></div>
              </div>
            </Card>
            <Card title="Quick actions" sub="Common admin tasks">
              <div className="admin-quick-actions">
                <button type="button" className="btn ghost admin-quick-btn" onClick={() => switchTab('ACCOUNTS')}><Icon name="person_add" />Create or manage employee</button>
                <button type="button" className="btn ghost admin-quick-btn" onClick={() => switchTab('DATA')}><Icon name="grid_on" />Manage dashboard data</button>
                <button type="button" className="btn ghost admin-quick-btn" onClick={() => switchTab('ACTIVITY')}><Icon name="monitor_heart" />Review employee activity</button>
                <Link className="btn ghost admin-quick-btn" to="/sites"><Icon name="database" />Edit site data</Link>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'ACCOUNTS' && (
        <div className="panels">
          <Card className="span-5" title="Create employee account" sub="Provision a new general employee login">
            <form className="stack" onSubmit={submitCreate}>
              <div className="form-grid">
                <label className="field full"><span>Full name *</span><input value={form.name} onChange={setF('name')} placeholder="Employee name" autoComplete="off" required /></label>
                <label className="field"><span>Employee ID *</span><input value={form.employeeId} onChange={setF('employeeId')} placeholder="emp103" autoCapitalize="none" autoComplete="off" required /></label>
                <label className="field"><span>Email (optional)</span><input type="email" value={form.email} onChange={setF('email')} placeholder="name@example.com" autoComplete="off" /></label>
                <label className="field"><span>Password *</span><input type="password" value={form.password} onChange={setF('password')} placeholder="At least 8 characters" autoComplete="new-password" required /></label>
                <label className="field"><span>Confirm password *</span><input type="password" value={form.confirm} onChange={setF('confirm')} placeholder="Repeat password" autoComplete="new-password" required /></label>
              </div>
              <p className="muted small">Employees sign in with their email if one is set; otherwise with their employee ID. Passwords need at least 8 characters including a letter and a number.</p>
              <div className="row-actions">
                <button className="btn" type="submit" disabled={!!busy}><Icon name="person_add" />{busy === 'create' ? 'Creating…' : 'Create employee'}</button>
                {!!busy && <span className="muted small">Working…</span>}
              </div>
            </form>
          </Card>
          <Card className="span-7" title="Employee accounts" sub="Manage access or delete accounts; admin accounts stay protected">
            {loadingUsers ? <Empty t="Loading employee accounts…" /> : users.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Employee</th><th>Email</th><th>Role</th><th>Access</th><th className="num">Events</th><th>Last login</th><th></th></tr></thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td><b>{u.name}</b><div className="muted small">{u.employeeId}</div></td>
                        <td className="muted">{u.email || '—'}</td>
                        <td><span className="chip">{displayRole(u.role)}</span></td>
                        <td><span className={'badge ' + (u.active ? 'ok' : 'warn')}>{u.active ? 'Active' : 'Disabled'}</span></td>
                        <td className="num">{n(u.activityCount)}</td>
                        <td className="muted">{u.lastLoginAt ? fmt(u.lastLoginAt) : 'Never'}</td>
                        <td>
                          {u.role === 'DEVELOPER' ? <span className="badge info">Protected</span> : (
                            <div className="row-actions">
                              <button type="button" className="btn sm ghost" disabled={!!busy} onClick={() => toggleAccess(u)}><Icon name={u.active ? 'block' : 'check_circle'} />{u.active ? 'Disable' : 'Enable'}</button>
                              <button type="button" className="btn sm ghost" disabled={!!busy} onClick={() => openReset(u)}><Icon name="key" />Reset password</button>
                              <button type="button" className="btn sm danger" disabled={!!busy} onClick={() => removeUser(u)}><Icon name="delete" />Delete</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty t="No employee accounts found." />}
          </Card>
        </div>
      )}

      {tab === 'ACTIVITY' && (activity ? (
        <div className="panels">
          <Card className="span-12" title={`Employee activity · last ${activity.days} days`} sub="Logins and actions recorded in the audit trail; deleted accounts keep their history">
            {activity.employees.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Employee</th><th>Role</th><th>Access</th><th className="num">Events</th><th className="num">Logins</th><th className="num">Uploads</th><th>Last active</th><th>Last login</th></tr></thead>
                  <tbody>
                    {activity.employees.map((u) => (
                      <tr key={u.employeeId}>
                        <td><b>{u.name}</b><div className="muted small">{u.employeeId}</div></td>
                        <td><span className="chip">{displayRole(u.role)}</span></td>
                        <td><span className={'badge ' + (u.active ? 'ok' : 'warn')}>{u.active ? 'Active' : 'Disabled'}</span></td>
                        <td className="num">{n(u.eventCount)}</td>
                        <td className="num">{n(u.loginCount)}</td>
                        <td className="num">{n(u.uploadCount)}</td>
                        <td className="muted">{u.lastActiveAt ? fmt(u.lastActiveAt) : 'No activity'}</td>
                        <td className="muted">{u.lastLoginAt ? fmt(u.lastLoginAt) : 'Never'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty t="No employee accounts found." />}
          </Card>
          <Card className="span-12" title="Recent activity" sub={actor ? `Filtered to one account · ${actEvents.length} event${actEvents.length === 1 ? '' : 's'}` : `Latest ${actEvents.length} event${actEvents.length === 1 ? '' : 's'} in the selected period`}>
            {actEvents.length ? renderEventsTable(actEvents) : <Empty t={`No activity recorded in the last ${activity.days} days.`} />}
          </Card>
        </div>
      ) : <Empty t="Loading employee activity…" />)}

      {tab === 'DATA' && <AdminDashboardData />}

      {resetFor && (
        <>
          <button type="button" className="table-modal-scrim" aria-label="Close reset password" disabled={busy === 'reset'} onClick={closeReset} />
          <div className="table-modal admin-modal" role="dialog" aria-modal="true" aria-label={`Reset password for ${resetFor.name}`}>
            <div className="table-modal-head">
              <div><h3>Reset password</h3><p>{resetFor.name} · {resetFor.employeeId}</p></div>
              <button type="button" className="btn sm ghost" disabled={busy === 'reset'} onClick={closeReset}><Icon name="close" />Close</button>
            </div>
            <form className="stack" onSubmit={submitReset}>
              {resetErr && <div className="alert error"><Icon name="error" />{resetErr}</div>}
              <label className="field"><span>New password *</span><input type="password" value={resetForm.password} onChange={setR('password')} placeholder="At least 8 characters" autoComplete="new-password" autoFocus required /></label>
              <label className="field"><span>Confirm new password *</span><input type="password" value={resetForm.confirm} onChange={setR('confirm')} placeholder="Repeat new password" autoComplete="new-password" required /></label>
              <p className="muted small">The employee can sign in with the new password immediately. Their access status stays unchanged.</p>
              <div className="row-actions">
                <button className="btn" type="submit" disabled={busy === 'reset'}><Icon name="key" />{busy === 'reset' ? 'Saving…' : 'Reset password'}</button>
                <button className="btn ghost" type="button" disabled={busy === 'reset'} onClick={closeReset}>Cancel</button>
              </div>
            </form>
          </div>
        </>
      )}
    </div>
  );
}

