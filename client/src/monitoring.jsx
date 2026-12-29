import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from 'recharts';
import { api, post, fmt } from './api.js';
import { useLiveStream } from './useLiveStream.jsx';
import { useLiveTag, useLiveCatalog, useLiveMeta, LiveProvider } from './monitoring/live/LiveProvider.jsx';
import { Icon, DemoBadge, valText, StatusChip } from './monitoring/components/primitives.jsx';
import TagCard from './monitoring/components/TagCard.jsx';
import ProcessFlow from './monitoring/components/ProcessFlow.jsx';
import { LiveSummary, LiveTopbarMeta, SiteQualityCard } from './monitoring/components/Summary.jsx';
import ActiveAlarmsCard from './monitoring/components/ActiveAlarmsCard.jsx';
import RaiseAlarmDialog from './monitoring/components/RaiseAlarmDialog.jsx';
import AlarmActions from './monitoring/components/AlarmActions.jsx';
import AlarmActivity from './monitoring/components/AlarmActivity.jsx';
import { EVENT_LABEL, HANDLING_LABEL, STATE_LABEL, actorLine, severityTone } from './monitoring/components/alarmMeta.js';
import './monitoring/monitoring.css';

export const FACILITY_TABS = ['GGS', 'GCS', 'GCP', 'ETP', 'WIP', 'CTF', 'CPP', 'WHI', 'WHI-SRP', 'WHI-CBM'];

const ageLabel = (at, now) => {
  if (!at) return 'never';
  const s = Math.max(0, Math.round((now - new Date(at).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
};

function Lifecycle({ state }) {
  const tone = state === 'ACKED' ? 'ok' : (state === 'FAILED' || state === 'TIMEOUT') ? 'bad' : state === 'SENT' ? 'wait' : '';
  return (
    <span className="command-life">
      <span className="life-step on">SENT</span>
      <span className="muted">→</span>
      <span className={'life-step ' + tone}>{state === 'SENT' ? 'awaiting…' : state}</span>
    </span>
  );
}

function TagDrawer({ tagId, onClose, canCommand }) {
  const tag = useLiveTag(tagId);
  const [now, setNow] = useState(Date.now());
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [cmds, setCmds] = useState([]);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [cmdErr, setCmdErr] = useState('');
  const isControl = tag?.kind === 'CONTROL' && tag?.state === 'normal';
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!isControl || !tag) return undefined;
    let alive = true;
    const load = () => api('/monitoring/commands?tagId=' + encodeURIComponent(tag.id) + '&limit=6')
      .then((r) => { if (alive) setCmds(r); }).catch(() => {});
    load();
    const id = setInterval(load, 2000);
    return () => { alive = false; clearInterval(id); };
  }, [tag?.id, isControl]);
  useEffect(() => {
    if (!tag) return undefined;
    let alive = true;
    const load = () => api('/monitoring/tags/' + encodeURIComponent(tag.id) + '/history')
      .then((d) => { if (alive) { setData(d); setErr(''); } })
      .catch((e) => { if (alive) setErr(e.message); });
    load();
    const id = setInterval(load, 6000);
    return () => { alive = false; clearInterval(id); };
  }, [tag?.id]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  if (!tag) return null;
  const sendCommand = async () => {
    if (!confirm) return;
    setBusy(true); setCmdErr('');
    try {
      await post('/monitoring/commands', { tagId: tag.id, action: confirm });
      setConfirm(null);
      setCmds(await api('/monitoring/commands?tagId=' + encodeURIComponent(tag.id) + '&limit=6'));
    } catch (e) { setCmdErr(e.message); } finally { setBusy(false); }
  };
  const history = (data?.history || []).map((h) => ({
    t: new Date(h.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    v: h.value,
  }));
  const dead = tag.state !== 'normal';
  return (
    <>
      <button className="drawer-scrim" aria-label="Close details" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={tag.name}>
        <header className="drawer-head">
          <div>
            <p className="eyebrow">{tag.facilityType} · {tag.siteName}</p>
            <h3>{tag.name}</h3>
            <p className="muted">{tag.id}</p>
          </div>
          <button className="icon-btn" style={{ color: '#64748B' }} onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </header>
        {dead ? <div className="notice warn"><Icon name="block" />{tag.state === 'NOT_INTEGRATED' ? 'This site is not yet integrated.' : 'This instrument is planned for future installation.'}</div> : (
          <>
            <div className="drawer-kpis">
              <div><span>Current</span><b>{valText(tag)} {tag.unit}</b></div>
              <div><span>Quality</span><b>{tag.quality}</b></div>
              <div><span>Last update</span><b>{ageLabel(tag.at, now)}</b></div>
              <div><span>Alarm</span><b>{tag.alarmSeverity || 'Normal'}</b></div>
            </div>
            {tag.alarmSeverity && (
              <div className={'notice ' + (tag.alarmSeverity === 'CRITICAL' ? 'bad' : tag.alarmSeverity === 'NOTE' ? 'info' : 'warn')}>
                <Icon name={tag.alarmSeverity === 'NOTE' ? 'sticky_note_2' : 'warning'} />
                {tag.alarmSeverity === 'NOTE' ? 'Manual note active on this tag.' : `${tag.alarmSeverity} alarm active on this tag.`}
              </div>
            )}
            {isControl && canCommand && (
              <section className="drawer-section">
                <h4>Motor on/off command</h4>
                <div className="row-actions">
                  <span className="badge info">Current: {Number(tag.value) === 1 ? 'ON' : 'OFF'}</span>
                  <button className={'btn sm ' + (Number(tag.value) === 1 ? 'danger' : 'teal')} onClick={() => { setCmdErr(''); setConfirm(Number(tag.value) === 1 ? 'STOP' : 'START'); }}>
                    <Icon name="power_settings_new" />{Number(tag.value) === 1 ? 'Stop motor' : 'Start motor'}
                  </button>
                </div>
                {cmdErr && <div className="alert error" style={{ marginTop: 8 }}><Icon name="error" />{cmdErr}</div>}
                {cmds.length > 0 && (
                  <ul className="drawer-alarms" style={{ marginTop: 10 }}>
                    {cmds.map((c) => (
                      <li key={c.commandId}>
                        <span className="chip">{c.action}</span>
                        <Lifecycle state={c.state} />
                        <div>
                          <b>{c.detail || c.state}</b>
                          <p className="muted">{fmt(c.at)} · {c.actor}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="muted small" style={{ marginTop: 8 }}>The simulator acknowledges after 1–3 s, fails about 10% of the time, and may time out. A failed command raises an alarm.</p>
              </section>
            )}
            <section className="drawer-section">
              <h4>History (recent samples)</h4>
              {history.length ? (
                <div className="drawer-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={history}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                      <XAxis dataKey="t" tick={{ fontSize: 10, fill: '#64748B' }} minTickGap={30} axisLine={{ stroke: '#E2E8F0' }} tickLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748B' }} width={46} axisLine={{ stroke: '#E2E8F0' }} tickLine={false} domain={['auto', 'auto']} />
                      <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #E2E8F0', fontSize: 12 }} />
                      <Line type="monotone" dataKey="v" name={tag.unit || 'value'} stroke="#0EA5A4" strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : <div className="muted small">No persisted samples yet. Samples are stored about every 30 seconds.</div>}
            </section>
          </>
        )}
        <section className="drawer-section">
          <h4>Recent alarms for this tag</h4>
          {err && <div className="alert error">{err}</div>}
          {data?.alarms?.length ? (
            <ul className="drawer-alarms">
              {data.alarms.map((a) => (
                <li key={a.id}>
                  <span className={'badge ' + (a.state === 'ACTIVE' ? 'warn' : a.state === 'ACKNOWLEDGED' ? 'info' : 'ok')}>{STATE_LABEL[a.state] || a.state}</span>
                  <span className={'badge ' + (a.severity === 'CRITICAL' ? 'crit' : a.severity === 'NOTE' ? 'info' : 'warn')}>{a.severity}</span>
                  {a.source === 'MANUAL' && <span className="badge info">Manual</span>}
                  <div>
                    <b>{a.message}</b>
                    {HANDLING_LABEL[a.handlingStatus] && (
                      <p className="alarm-actor">{HANDLING_LABEL[a.handlingStatus]}</p>
                    )}
                    {a.tags?.length > 0 && (
                      <span className="alarm-tag-list">{a.tags.map((t) => <span className="alarm-tag" key={t}>{t}</span>)}</span>
                    )}
                    <p className="muted">
                      Raised {fmt(a.raisedAt)}{a.raisedBy ? ` by ${actorLine(a.raisedBy, a.raisedByRole)}` : ''}
                      {a.ackBy ? ` · acked by ${actorLine(a.ackBy, a.ackByRole)}` : ''}{a.clearedAt ? ` · cleared ${fmt(a.clearedAt)}` : ''}
                    </p>
                    {a.notes && <p className="muted">Notes: {a.notes}</p>}
                    {a.ackNote && <p className="muted">Ack note: {a.ackNote}</p>}
                    {a.actionTakenBy && (
                      <p className="muted">
                        Noted by {actorLine(a.actionTakenBy, a.actionTakenByRole)}{a.actionTakenAt ? ` · ${fmt(a.actionTakenAt)}` : ''}{a.actionTakenNote ? ` — ${a.actionTakenNote}` : ''}
                      </p>
                    )}
                    {a.actionTakenTags?.length > 0 && (
                      <span className="alarm-tag-list">{a.actionTakenTags.map((t) => <span className="alarm-tag" key={t}>{t}</span>)}</span>
                    )}
                    {a.confirmedBy && (
                      <p className="muted">Confirmed by {actorLine(a.confirmedBy, a.confirmedByRole)}{a.confirmationNote ? ` — ${a.confirmationNote}` : ''}</p>
                    )}
                    {a.removedBy && (
                      <p className="muted">Removed by {actorLine(a.removedBy, a.removedByRole)}{a.removalReason ? ` — ${a.removalReason}` : ''}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : <div className="muted small">No alarms recorded for this tag.</div>}
        </section>
      </aside>
      {confirm && (
        <>
          <button className="drawer-scrim" aria-label="Cancel command" onClick={() => !busy && setConfirm(null)} />
          <div className="modal" role="dialog" aria-modal="true">
            <h3>Confirm {confirm} command</h3>
            <p className="muted">Send <b>{confirm}</b> to <b>{tag.name}</b> at {tag.siteId} / {tag.facilityLabel}?</p>
            {cmdErr && <div className="alert error"><Icon name="error" />{cmdErr}</div>}
            <div className="row-actions" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
              <button className="btn ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
              <button className={'btn ' + (confirm === 'STOP' ? 'danger' : 'teal')} disabled={busy} onClick={sendCommand}>{busy ? 'Sending…' : 'Send command'}</button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function FacilityTabs({ site, tab, onSelect }) {
  const meta = useLiveMeta();
  const counts = meta.stats?.facilityAlarms || {};
  return (
    <div className="mon-tabs" role="tablist" aria-label="Facility type">
      {FACILITY_TABS.map((t) => {
        const c = counts[`${site}|${t}`];
        const alarmTone = c?.critical > 0 ? 'crit' : c?.warning > 0 ? 'warn' : 'note';
        return (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`mon-tab${tab === t ? ' on' : ''}`} onClick={() => onSelect(t)}>
            {t}
            {c?.total > 0 && <span className={`mon-tab-count tone-${alarmTone}`}>{c.total}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function LiveMonitor({ user }) {
  const [sp] = useSearchParams();
  const initialSite = sp.get('site') || '';
  const catalog = useLiveCatalog();
  const [sites, setSites] = useState([]);
  const [site, setSite] = useState(initialSite);
  const [tab, setTab] = useState('GGS');
  const [selectedId, setSelectedId] = useState(null);
  const [raiseTagId, setRaiseTagId] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api('/monitoring/sites').then((list) => {
      setSites(list);
      setSite((cur) => (cur && list.some((s) => s.id === cur)) ? cur : (list.find((s) => s.integrated && s.facilities.some((f) => f.type === 'GGS')) || list[0])?.id || '');
    }).catch((e) => setErr(e.message));
  }, []);

  const siteObj = sites.find((s) => s.id === site);
  const raiseTag = useMemo(() => catalog.find((t) => t.id === raiseTagId), [catalog, raiseTagId]);
  const switchTab = (t) => {
    setTab(t);
    if (siteObj && !siteObj.facilities.some((f) => f.type === t)) {
      const next = sites.find((s) => s.integrated && s.facilities.some((f) => f.type === t))
        || sites.find((s) => s.facilities.some((f) => f.type === t));
      if (next) setSite(next.id);
    }
  };
  const changeSite = (id) => {
    setSite(id);
    const next = sites.find((s) => s.id === id);
    if (next && !next.facilities.some((f) => f.type === tab)) {
      const t = FACILITY_TABS.find((ft) => next.facilities.some((f) => f.type === ft));
      if (t) setTab(t);
    }
  };

  const tags = useMemo(
    () => catalog.filter((t) => t.siteId === site && t.facilityType === tab),
    [catalog, site, tab]
  );
  const cards = useMemo(
    () => [...tags].sort((a, b) => (a.state === 'normal' ? 0 : 1) - (b.state === 'normal' ? 0 : 1)),
    [tags]
  );
  const flowTags = useMemo(() => {
    if (!tags.length) return [];
    return tags.filter((t) => t.facilityId === tags[0].facilityId);
  }, [tags]);

  return (
    <LiveProvider>
      <div className="page mon-page">
        {err && <div className="alert error"><Icon name="error" />{err}</div>}
        <LiveSummary sites={sites} />
        <div className="mon-toolbar">
          <FacilityTabs site={site} tab={tab} onSelect={switchTab} />
          <label className="mon-site-select">
            <Icon name="location_on" /><span>Site</span>
            <select value={site} onChange={(e) => changeSite(e.target.value)} aria-label="Select site">
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.integrated ? '' : ' (not integrated)'}</option>)}
            </select>
          </label>
        </div>
        {siteObj && !siteObj.integrated && (
          <div className="notice warn"><Icon name="block" /><b>{siteObj.name}</b>&nbsp;is not yet integrated. Its tags are shown greyed with no simulated data.</div>
        )}
        <div className="mon-layout">
          <div className="mon-main">
            {flowTags.length > 0 && <ProcessFlow tags={flowTags} type={tab} title={siteObj?.name || ''} />}
            {!cards.length ? (
              <div className="empty"><Icon name="inbox" /><span>No {tab} tags for this site. Pick another site or tab.</span></div>
            ) : (
              <div className="mcard-grid">
                {cards.map((t) => <TagCard key={t.id} tagId={t.id} onOpen={setSelectedId} onRaise={setRaiseTagId} />)}
              </div>
            )}
          </div>
          <aside className="mon-rail">
            <ActiveAlarmsCard siteId={site} siteName={siteObj?.name || site} user={user} />
            <SiteQualityCard siteId={site} />
          </aside>
        </div>
        {selectedId && (
          <TagDrawer key={selectedId} tagId={selectedId}
            canCommand={!!user && (user.isDeveloper || ['SUPERVISOR', 'ADMIN', 'DEVELOPER'].includes(user.role))}
            onClose={() => setSelectedId(null)} />
        )}
        {raiseTag && (
          <RaiseAlarmDialog key={raiseTag.id} tag={raiseTag} onClose={() => setRaiseTagId(null)} />
        )}
      </div>
    </LiveProvider>
  );
}

function healthState(s) {
  if (!s.integrated) return { label: 'Not integrated', tone: 'dead' };
  if (s.status === 'critical') return { label: 'Critical alarms', tone: 'crit' };
  if (s.status === 'warning') return { label: 'Needs attention', tone: 'warn' };
  return { label: 'Online', tone: 'normal' };
}

const HEALTH_FILTERS = [
  ['ALL', 'All'],
  ['online', 'Online'],
  ['warning', 'Attention'],
  ['critical', 'Critical'],
  ['not_integrated', 'Not integrated'],
];

export function Overview() {
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let alive = true;
    const load = () => api('/monitoring/overview').then((d) => { if (alive) { setData(d); setErr(''); } }).catch((e) => { if (alive) setErr(e.message); });
    load();
    const id = setInterval(load, 5000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (err && !data) return <div className="page"><div className="alert error"><Icon name="error" />{err}</div></div>;
  if (!data) return <div className="page"><div className="empty"><Icon name="inbox" /><span>Loading overview…</span></div></div>;

  const k = data.kpis;
  const liveTags = data.sites.reduce((n, s) => n + (s.live || 0), 0);
  const counts = { ALL: data.sites.length, online: 0, warning: 0, critical: 0, not_integrated: 0 };
  for (const s of data.sites) {
    if (!s.integrated) counts.not_integrated++;
    else if (s.status === 'critical') counts.critical++;
    else if (s.status === 'warning') counts.warning++;
    else counts.online++;
  }
  const q = query.trim().toLowerCase();
  const visibleSites = data.sites.filter((s) => {
    const key = !s.integrated ? 'not_integrated' : (s.status === 'critical' ? 'critical' : s.status === 'warning' ? 'warning' : 'online');
    if (statusFilter !== 'ALL' && key !== statusFilter) return false;
    if (q && !`${s.id} ${s.name}`.toLowerCase().includes(q)) return false;
    return true;
  });

  return (
    <div className="page mon-page">
      <div className="mon-tools-row">
        <div className="mon-tools">{data.paused && <span className="badge warn">Simulator paused</span>}</div>
        <span className="muted small">Auto-refreshes every 5 s · {fmt(new Date(data.at).toISOString())}</span>
      </div>
      <div className="mon-summary">
        <div className="mon-stat">
          <span>Sites online</span>
          <b>{k.sitesOnline}<small> / {k.sitesTotal}</small></b>
          <em>{k.sitesTotal - k.sitesOnline} not integrated</em>
        </div>
        <div className="mon-stat">
          <span>Live tags</span>
          <b>{liveTags}</b>
          <em>across all sites</em>
        </div>
        <div className={`mon-stat${k.activeAlarms.CRITICAL > 0 ? ' has-alarm' : ''}`}>
          <span>Critical alarms</span>
          <b>{k.activeAlarms.CRITICAL}</b>
          <em>active or acknowledged</em>
        </div>
        <div className="mon-stat">
          <span>Warning alarms</span>
          <b>{k.activeAlarms.WARNING}</b>
          <em>active or acknowledged</em>
        </div>
        <div className="mon-stat">
          <span>Stale tags</span>
          <b>{k.staleTags}</b>
          <em>no update or bad quality</em>
        </div>
      </div>

      <section className="card mon-card">
        <div className="card-head">
          <div><h3>Site health grid</h3><p>All {data.sites.length} sites, live alarm and stale-tag state. Select a site to open its Live Monitor.</p></div>
        </div>
        <div className="health-toolbar">
          <div className="mon-filter-tabs" role="tablist" aria-label="Filter sites by health">
            {HEALTH_FILTERS.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={statusFilter === key} className={statusFilter === key ? 'on' : ''} onClick={() => setStatusFilter(key)}>
                {label}<span>{counts[key]}</span>
              </button>
            ))}
          </div>
          <label className="mon-search">
            <Icon name="search" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search sites…" aria-label="Search sites" />
          </label>
        </div>
        {visibleSites.length ? (
          <div className="health-grid">
            {visibleSites.map((s) => {
              const state = healthState(s);
              return (
                <button type="button" key={s.id} className={`health-site tone-${state.tone}`} onClick={() => nav(`/live?site=${s.id}`)} title={`Open live monitor for ${s.name}`}>
                  <div className="health-site-top">
                    <span className="site-code">{s.id}</span>
                    <StatusChip state={state} />
                  </div>
                  <b className="health-site-name">{s.name}</b>
                  <div className="health-site-meta">
                    {s.integrated ? (
                      <>
                        <span><b>{s.live}</b> live tags</span>
                        {s.crit > 0 && <span className="mtag crit">{s.crit} critical</span>}
                        {s.warn > 0 && <span className="mtag warn">{s.warn} warning</span>}
                        {s.stale > 0 && <span className="mtag stale">{s.stale} stale</span>}
                      </>
                    ) : <span className="muted small">No data · not integrated</span>}
                  </div>
                  <span className="health-open">Open Live Monitor <Icon name="arrow_forward" /></span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="empty compact"><Icon name="search_off" /><span>No sites match this search or filter.</span></div>
        )}
      </section>

      <section className="card mon-card">
        <div className="card-head">
          <div><h3>Recent alarm events</h3><p>Latest 25 alarm and workflow actions across all accounts</p></div>
          <Link to="/alarms" className="btn sm ghost">View all alarms <Icon name="arrow_forward" /></Link>
        </div>
        {data.events.length ? (
          <ul className="event-feed">
            {data.events.map((e) => {
              const tone = ['CLEARED', 'CONFIRMED'].includes(e.event) ? 'normal'
                : e.event === 'REMOVED' ? 'dead'
                  : ['ACKNOWLEDGED', 'INFO_ADDED'].includes(e.event) ? 'info'
                    : severityTone(e.severity);
              return (
                <li key={e.id}>
                  <span className={`mchip tone-${tone}`}>{EVENT_LABEL[e.event] || e.event}</span>
                  <div className="ev-body">
                    <b>{e.tagName || e.tagId}</b>
                    <p>
                      {e.source === 'MANUAL' ? 'Manual · ' : ''}{e.severity} · {fmt(e.at)}
                      {e.actor ? ` · ${actorLine(e.actor, e.actorRole)}` : ''}{e.note ? ` · ${e.note}` : ''}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <div className="muted small">No alarm events yet. Inject a fault from Demo controls to see events here.</div>}
      </section>
    </div>
  );
}

function AlarmStats() {
  const meta = useLiveMeta();
  const s = meta.stats;
  return (
    <div className="mon-summary">
      <div className={`mon-stat${(s?.activeAlarms || 0) > 0 ? ' has-alarm' : ''}`}><span>Active alarms</span><b>{s?.activeAlarms ?? 0}</b><em>across all sites</em></div>
      <div className="mon-stat"><span>Critical</span><b>{s?.critical ?? 0}</b><em>needs immediate attention</em></div>
      <div className="mon-stat"><span>Warning</span><b>{s?.warning ?? 0}</b><em>investigate when possible</em></div>
      <div className="mon-stat"><span>Note</span><b>{s?.notes ?? 0}</b><em>informational notes</em></div>
      <div className="mon-stat"><span>Stale tags</span><b>{s?.stale ?? 0}</b><em>no update over 15 s</em></div>
    </div>
  );
}

export function Alarms({ user }) {
  const [sp] = useSearchParams();
  const initialSite = sp.get('site') || '';
  const focusId = sp.get('alarm') || '';
  const focusState = sp.get('state') || '';
  const initialTab = ['CLEARED', 'REMOVED'].includes(focusState) ? 'HISTORY' : focusState === 'ACKNOWLEDGED' ? 'ACKNOWLEDGED' : 'ACTIVE';
  const [tab, setTab] = useState(initialTab);
  const [f, setF] = useState({ severity: '', site: focusId ? '' : initialSite, source: focusId ? 'MANUAL' : '' });
  const [rows, setRows] = useState([]);
  const [sites, setSites] = useState([]);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const focusDone = useRef('');
  useEffect(() => { focusDone.current = ''; }, [focusId]);
  useEffect(() => {
    if (!focusId || loading || focusDone.current === focusId) return;
    const el = document.getElementById(`alarm-${focusId}`);
    if (!el) return;
    focusDone.current = focusId;
    const timer = setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    return () => clearTimeout(timer);
  }, [focusId, focusState, loading, rows]);
  useEffect(() => { api('/monitoring/sites').then(setSites).catch(() => {}); }, []);
  const load = () => {
    const q = new URLSearchParams({ state: tab, limit: 200 });
    if (f.severity) q.set('severity', f.severity);
    if (f.site) q.set('site', f.site);
    if (f.source) q.set('source', f.source);
    return api('/monitoring/alarms?' + q).then((r) => { setRows(r); setErr(''); }).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => {
    setLoading(true);
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [tab, f.severity, f.site, f.source]);
  useLiveStream((ev) => { if (ev.type === 'alarm') load(); });
  const TABS = [['ACTIVE', 'Active'], ['ACKNOWLEDGED', 'Acknowledged'], ['HISTORY', 'History']];
  const hasFilter = !!(f.severity || f.site || f.source);
  const stateTone = (st) => st === 'ACTIVE' ? 'warn' : st === 'ACKNOWLEDGED' ? 'info' : st === 'REMOVED' ? 'dead' : 'normal';
  return (
    <div className="page mon-page">
      <div className="mon-tools-row">
        <div className="mon-tools"><span className="muted small">Any signed-in account can raise alarms, add notes and follow-up info. Admins confirm manual alarms and pending notes.</span></div>
      </div>
      <AlarmStats />
      <div className="mon-toolbar mon-toolbar-wrap">
        <div className="mon-tabs" role="tablist" aria-label="Alarm state">
          {TABS.map(([v, l]) => (
            <button key={v} type="button" role="tab" aria-selected={tab === v} className={`mon-tab${tab === v ? ' on' : ''}`} onClick={() => setTab(v)}>{l}</button>
          ))}
        </div>
        <div className="mon-filter-bar">
          <label className="field"><span>Severity</span>
            <select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>
              <option value="">All severities</option><option value="CRITICAL">Critical</option><option value="WARNING">Warning</option><option value="NOTE">Note</option>
            </select>
          </label>
          <label className="field"><span>Source</span>
            <select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
              <option value="">All sources</option><option value="SIMULATED">Simulated</option><option value="MANUAL">Manual</option>
            </select>
          </label>
          <label className="field"><span>Site</span>
            <select value={f.site} onChange={(e) => setF({ ...f, site: e.target.value })}>
              <option value="">All sites</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.id} · {s.name}</option>)}
            </select>
          </label>
          {hasFilter && <button type="button" className="btn sm ghost" onClick={() => setF({ severity: '', site: '', source: '' })}>Clear</button>}
        </div>
      </div>
      {err && <div className="alert error"><Icon name="error" />{err}</div>}
      <div className="alarm-page-head"><span>{rows.length} alarm{rows.length === 1 ? '' : 's'} in this view</span></div>
      {loading && !rows.length && <div className="card mon-card"><div className="empty"><Icon name="hourglass_empty" /><span>Loading alarms…</span></div></div>}
      {!loading && !rows.length && !err && (
        <div className="card mon-card"><div className="empty"><Icon name="notifications_off" /><span>No alarms in this view.</span></div></div>
      )}
      {rows.length > 0 && (
        <div className="alarm-list-page">
          {rows.map((a) => (
            <article key={a.id} id={`alarm-${a.id}`} className={`alarm-row sev-${severityTone(a.severity)} source-${a.source === 'MANUAL' ? 'manual' : 'simulated'} state-${String(a.state).toLowerCase()}${a.id === focusId ? ' focused' : ''}`}>
              <div className="alarm-row-main">
                <div className="alarm-meta">
                  <span className={`mchip tone-${severityTone(a.severity)}`}>{a.severity}</span>
                  <span className={`mchip tone-${stateTone(a.state)}`}>{STATE_LABEL[a.state] || a.state}</span>
                  {a.source === 'MANUAL' && <span className="mchip tone-manual">Manual</span>}
                  {HANDLING_LABEL[a.handlingStatus] && (
                    <span className={`mchip handling-chip tone-${a.handlingStatus === 'CONFIRMED' ? 'normal' : 'warn'}`}>{HANDLING_LABEL[a.handlingStatus]}</span>
                  )}
                  {a.source !== 'MANUAL' && <span className="alarm-rule">{a.rule}</span>}
                </div>
                <h4>{a.tagName || a.tagId}</h4>
                <p>{a.message}</p>
                {a.tags?.length > 0 && (
                  <div className="alarm-tag-list">{a.tags.map((t) => <span className="alarm-tag" key={t}>{t}</span>)}</div>
                )}
                {a.notes && <p className="alarm-extra-note">{a.notes}</p>}
                <div className="alarm-row-sub">
                  <span>{a.siteId}</span>
                  <span>Raised {fmt(a.raisedAt)}{a.raisedBy ? ` by ${actorLine(a.raisedBy, a.raisedByRole)}` : ''}</span>
                  {a.ackBy && <span>Acknowledged by {actorLine(a.ackBy, a.ackByRole)}{a.ackedAt ? ` · ${fmt(a.ackedAt)}` : ''}</span>}
                  {a.clearedAt && <span>Cleared {fmt(a.clearedAt)}</span>}
                  {a.ackNote && <span>Note: {a.ackNote}</span>}
                </div>
                {a.actionTakenBy && (
                  <div className="alarm-workflow-detail">
                    <span>Noted by {actorLine(a.actionTakenBy, a.actionTakenByRole)}{a.actionTakenAt ? ` · ${fmt(a.actionTakenAt)}` : ''}</span>
                    {a.actionTakenNote && <p>{a.actionTakenNote}</p>}
                    {a.actionTakenTags?.length > 0 && (
                      <div className="alarm-tag-list">{a.actionTakenTags.map((t) => <span className="alarm-tag" key={t}>{t}</span>)}</div>
                    )}
                  </div>
                )}
                {a.confirmedBy && (
                  <div className="alarm-workflow-detail confirmed">
                    <span>Confirmed by {actorLine(a.confirmedBy, a.confirmedByRole)}{a.confirmedAt ? ` · ${fmt(a.confirmedAt)}` : ''}</span>
                    {a.confirmationNote && <p>{a.confirmationNote}</p>}
                  </div>
                )}
                {a.removedBy && (
                  <div className="alarm-workflow-detail removed">
                    <span>Removed by {actorLine(a.removedBy, a.removedByRole)}{a.removedAt ? ` · ${fmt(a.removedAt)}` : ''}</span>
                    {a.removalReason && <p>{a.removalReason}</p>}
                  </div>
                )}
                <AlarmActivity alarm={a} />
              </div>
              <div className="alarm-row-action">
                <AlarmActions alarm={a} user={user} onDone={load} />
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

const RIG_STATUSES = [['DATA_AVAILABLE', 'Data available'], ['UNSUBSCRIBED', 'Unsubscribed'], ['DRILLING_COMPLETED', 'Drilling completed'], ['DATA_NOT_AVAILABLE', 'Data not available'], ['RIG_BUILDING', 'Rig building']];
const STATUS_LABEL = Object.fromEntries(RIG_STATUSES);

export function DataAvailability() {
  const [rigs, setRigs] = useState([]);
  const [groups, setGroups] = useState([]);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    Promise.all([api('/monitoring/rigs'), api('/monitoring/scada-groups')])
      .then(([r, g]) => { setRigs(r); setGroups(g); })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, []);
  const rigAvailable = rigs.filter((r) => r.status === 'DATA_AVAILABLE').length;
  const groupAvailable = groups.filter((g) => g.status === 'DATA_AVAILABLE').length;
  return (
    <div className="page mon-page">
      {err && <div className="alert error"><Icon name="error" />{err}</div>}
      <div className="mon-summary four">
        <div className="mon-stat"><span>Drilling rigs</span><b>{rigs.length}</b><em>RTDMMA status board</em></div>
        <div className="mon-stat"><span>Rigs with data</span><b>{rigAvailable}<small> / {rigs.length}</small></b><em>data currently available</em></div>
        <div className="mon-stat"><span>SCADA groups</span><b>{groups.length}</b><em>production groups</em></div>
        <div className="mon-stat"><span>Groups with data</span><b>{groupAvailable}<small> / {groups.length}</small></b><em>data currently available</em></div>
      </div>

      {loading && !rigs.length && !groups.length && <div className="card mon-card"><div className="empty"><Icon name="hourglass_empty" /><span>Loading availability data…</span></div></div>}

      <section className="card mon-card">
        <div className="card-head"><div><h3>Drilling rigs — RTDMMA availability</h3><p>{rigs.length} rigs from the drilling status board (DEMO reference data)</p></div></div>
        <div className="avail-legend" aria-label="Rig status legend">
          {RIG_STATUSES.map(([v, l]) => (
            <span key={v} className={`status-chip ${v.toLowerCase()}${v === 'DATA_AVAILABLE' ? ' legend-current' : ''}`}><i className="avail-dot" />{l}</span>
          ))}
        </div>
        {rigs.length ? (
          <div className="avail-table-wrap">
            <table className="avail-table rigs">
              <caption className="sr-only">Drilling rigs and RTDMMA data availability</caption>
              <thead>
                <tr>
                  <th scope="col" className="avail-idx">#</th>
                  <th scope="col">Rig name</th>
                  <th scope="col">Location</th>
                  <th scope="col">Well type</th>
                  <th scope="col">Data status</th>
                  <th scope="col">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {rigs.map((r, i) => (
                  <tr key={r.name}>
                    <td className="avail-idx">{i + 1}</td>
                    <td className="avail-primary">{r.name}</td>
                    <td>{r.location || '—'}</td>
                    <td><span className="avail-type">{r.wellType === 'EXPLORATORY' ? 'Exploratory' : r.wellType === 'DEVELOPMENT' ? 'Development' : r.wellType || '—'}</span></td>
                    <td><span className={`status-chip ${String(r.status).toLowerCase()}`}><i className="avail-dot" />{STATUS_LABEL[r.status] || r.status}</span></td>
                    <td className={r.remark ? 'avail-remark' : 'avail-remark empty'}>{r.remark || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (!loading && <div className="empty"><Icon name="inbox" /><span>No rigs loaded.</span></div>)}
      </section>

      <section className="card mon-card">
        <div className="card-head"><div><h3>Production SCADA groups</h3><p>{groups.length} SCADA groups with data availability (DEMO reference data)</p></div></div>
        {groups.length ? (
          <div className="avail-table-wrap">
            <table className="avail-table scada">
              <caption className="sr-only">Production SCADA groups and data availability</caption>
              <thead>
                <tr>
                  <th scope="col" className="avail-idx">#</th>
                  <th scope="col">SCADA code</th>
                  <th scope="col">Group name</th>
                  <th scope="col">Data status</th>
                  <th scope="col">Installations</th>
                  <th scope="col">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g, i) => (
                  <tr key={g.code}>
                    <td className="avail-idx">{i + 1}</td>
                    <td><span className="avail-code">{g.code}</span></td>
                    <td className="avail-primary">{g.name}</td>
                    <td><span className={`status-chip ${String(g.status).toLowerCase()}`}><i className="avail-dot" />{STATUS_LABEL[g.status] || g.status}</span></td>
                    <td className="avail-install">{g.installations || '—'}</td>
                    <td className={g.remark ? 'avail-remark' : 'avail-remark empty'}>{g.remark || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (!loading && <div className="empty"><Icon name="inbox" /><span>No SCADA groups loaded.</span></div>)}
      </section>
    </div>
  );
}

export function DemoControls({ user }) {
  const isAdmin = !!(user?.isDeveloper || ['ADMIN', 'DEVELOPER'].includes(user?.role));
  const [status, setStatus] = useState(null);
  const [sites, setSites] = useState([]);
  const [tags, setTags] = useState([]);
  const [site, setSite] = useState('S01');
  const [tagId, setTagId] = useState('');
  const [fault, setFault] = useState('spike');
  const [speedInput, setSpeedInput] = useState('1');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => {
    api('/monitoring/sim/status').then(setStatus).catch(() => {});
    api('/monitoring/latest').then(setTags).catch(() => {});
  };
  useEffect(() => {
    if (!isAdmin) return undefined;
    api('/monitoring/sites').then(setSites).catch(() => {});
    load();
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [isAdmin]);
  if (!isAdmin) return <div className="page"><div className="alert error"><Icon name="lock" />Demo controls are available to Admin only.</div></div>;
  const liveTags = tags.filter((t) => t.state === 'normal' && t.siteId === site && t.kind !== 'STATUS' && t.kind !== 'CONTROL');
  const activeFaults = tags.filter((t) => t.fault);
  const act = async (fn, okMsg) => {
    setBusy(true); setErr(''); setMsg('');
    try { await fn(); setMsg(okMsg); load(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const pauseResume = () => act(() => post(status?.paused ? '/monitoring/sim/resume' : '/monitoring/sim/pause', {}), status?.paused ? 'Simulator resumed.' : 'Simulator paused.');
  const applySpeed = () => act(() => post('/monitoring/sim/speed', { speed: Number(speedInput) }), `Simulator speed set to ${speedInput}×.`);
  const inject = () => {
    if (!tagId) return setErr('Pick a tag to inject a fault into.');
    act(() => post('/monitoring/sim/inject', { tag: tagId, fault }), `Injected "${fault}" on ${tagId}.`);
  };
  const chosen = liveTags.find((t) => t.id === tagId);
  return (
    <div className="page">
      <div className="notice warn"><Icon name="science" /><b>DEMO / simulation controls.</b>&nbsp;These controls only affect simulated in-memory tags. Admin role required; the API returns 403 for other roles.</div>
      {err && <div className="alert error"><Icon name="error" />{err}</div>}
      {msg && <div className="alert success"><Icon name="check_circle" />{msg}</div>}
      <div className="panels">
        <section className="card span-6 demo-panel">
          <div className="card-head"><div><h3>Simulator</h3><p>{status ? `${status.liveTags} live tags of ${status.tags} · tick ${status.intervalMs} ms` : 'Loading…'}</p></div><span className={'badge ' + (status?.paused ? 'warn' : 'ok')}>{status?.paused ? 'PAUSED' : 'RUNNING'}</span></div>
          <div className="demo-actions">
            <button className={'btn ' + (status?.paused ? 'teal' : '')} disabled={busy || !status} onClick={pauseResume}><Icon name={status?.paused ? 'play_arrow' : 'pause'} />{status?.paused ? 'Resume simulator' : 'Pause simulator'}</button>
          </div>
          <div className="demo-actions" style={{ marginTop: 14 }}>
            <label className="field" style={{ width: 140 }}><span>Speed (×)</span>
              <select value={speedInput} onChange={(e) => setSpeedInput(e.target.value)}>
                {['0.5', '1', '2', '5', '10'].map((v) => <option key={v} value={v}>{v}×</option>)}
              </select>
            </label>
            <button className="btn sm" disabled={busy} onClick={applySpeed}><Icon name="speed" />Apply speed</button>
            <span className="muted small" style={{ paddingBottom: 8 }}>Current: {status?.speed ?? 1}×</span>
          </div>
        </section>

        <section className="card span-6 demo-panel">
          <div className="card-head"><div><h3>Inject a fault</h3><p>spike · stuck · dropout · trip (auto-clears after 45 s)</p></div></div>
          <div className="stack">
            <div className="form-grid">
              <label className="field"><span>Site</span>
                <select value={site} onChange={(e) => { setSite(e.target.value); setTagId(''); }}>
                  {sites.map((s) => <option key={s.id} value={s.id}>{s.id} · {s.name}</option>)}
                </select>
              </label>
              <label className="field"><span>Fault</span>
                <select value={fault} onChange={(e) => setFault(e.target.value)}>
                  <option value="spike">spike</option><option value="stuck">stuck</option><option value="dropout">dropout</option><option value="trip">trip</option>
                </select>
              </label>
            </div>
            <label className="field"><span>Tag ({liveTags.length} live numeric tags at {site})</span>
              <select value={tagId} onChange={(e) => setTagId(e.target.value)}>
                <option value="">Select a tag…</option>
                {liveTags.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.kind})</option>)}
              </select>
            </label>
            {chosen && <div className="muted small">Current: {chosen.value} {chosen.unit} · {chosen.id}</div>}
            <div><button className="btn teal" disabled={busy || !tagId} onClick={inject}><Icon name="bolt" />Inject fault</button></div>
          </div>
        </section>

        <section className="card span-12">
          <div className="card-head"><div><h3>Active faults</h3><p>Tags currently under an injected fault</p></div></div>
          {activeFaults.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Tag</th><th>Site</th><th>Fault</th><th>Value</th><th>Quality</th></tr></thead>
                <tbody>{activeFaults.map((t) => <tr key={t.id}><td>{t.name}</td><td>{t.siteId}</td><td><span className="badge warn">{t.fault}</span></td><td>{valText(t)} {t.unit}</td><td>{t.quality}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <div className="muted small">No active injected faults.</div>}
        </section>
      </div>
    </div>
  );
}

export { DemoBadge, Icon as MonitorIcon, LiveTopbarMeta };
