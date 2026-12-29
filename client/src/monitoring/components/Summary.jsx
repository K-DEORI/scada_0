import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useLiveCatalog, useLiveMeta, useLiveStream, useLiveTags, useLiveStatus } from '../live/LiveProvider.jsx';
import { ConnectionBadge } from '../../useLiveStream.jsx';
import { DemoBadge, Icon } from './primitives.jsx';

export function LiveSummary({ sites }) {
  const meta = useLiveMeta();
  const stats = meta.stats;
  const [commands, setCommands] = useState([]);
  const loadCommands = () => api('/monitoring/commands?limit=20').then(setCommands).catch(() => {});
  useEffect(() => {
    loadCommands();
    const id = setInterval(loadCommands, 15000);
    return () => clearInterval(id);
  }, []);
  useLiveStream((ev) => { if (ev.type === 'command') loadCommands(); });

  const integrated = sites.filter((s) => s.integrated).length;
  const pending = commands.filter((c) => c.state === 'SENT').length;
  const latest = commands[0];
  const lastState = latest ? (latest.events?.[latest.events.length - 1]?.state || latest.state) : '';
  const lastLabel = latest ? `${latest.action === 'STOP' ? 'Motor stop' : 'Motor start'}, ${lastState}` : 'No commands yet';
  return (
    <div className="mon-summary" aria-label="Live monitoring summary">
      <div className="mon-stat">
        <span>Sites online</span>
        <b>{integrated}<small> / {sites.length}</small></b>
        <em>{sites.length - integrated} not integrated</em>
      </div>
      <div className="mon-stat">
        <span>Tags live</span>
        <b>{stats?.tagsLive ?? '—'}</b>
        <em>refresh every 2 s</em>
      </div>
      <div className={`mon-stat${(stats?.activeAlarms || 0) > 0 ? ' has-alarm' : ''}`}>
        <span>Active alarms</span>
        <b>{stats?.activeAlarms ?? 0}</b>
        <em>{stats?.critical ?? 0} critical, {stats?.warning ?? 0} warning{stats?.notes ? `, ${stats.notes} note${stats.notes === 1 ? '' : 's'}` : ''}</em>
      </div>
      <div className="mon-stat">
        <span>Stale tags</span>
        <b>{stats?.stale ?? 0}</b>
        <em>no update over 15 s</em>
      </div>
      <div className="mon-stat">
        <span>Commands pending</span>
        <b>{pending}</b>
        <em title={lastLabel}>last: {lastLabel}</em>
      </div>
    </div>
  );
}

export function LiveTopbarMeta() {
  const status = useLiveStatus();
  const meta = useLiveMeta();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const age = meta.updatedAt ? Math.max(0, Math.floor((now - meta.updatedAt) / 1000)) : null;
  return (
    <div className="topbar-mon-meta">
      <ConnectionBadge status={status} />
      <DemoBadge />
      <span className="topbar-updated">{age == null ? 'Waiting for data' : `Updated ${age} s ago`}</span>
    </div>
  );
}

export function SiteQualityCard({ siteId }) {
  const catalog = useLiveCatalog();
  const ids = useMemo(
    () => catalog.filter((t) => t.siteId === siteId && t.state === 'normal').map((t) => t.id),
    [catalog, siteId]
  );
  const tags = useLiveTags(ids).filter(Boolean);
  const total = tags.length;
  let good = 0, bad = 0, stale = 0;
  for (const t of tags) {
    if (t.quality === 'BAD') bad++;
    else if (t.quality === 'GOOD') good++;
    if (t.stale) stale++;
  }
  const uncertain = Math.max(0, total - good - bad);
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
  return (
    <section className="side-card quality-card">
      <div className="side-card-head">
        <div>
          <h3>Data quality</h3>
          <p>All tags at this site</p>
        </div>
        <span className="q-good-pill">{pct(good)}% good</span>
      </div>
      {total ? (
        <>
          <div className="qbar" role="img" aria-label={`Data quality: ${pct(good)} percent good, ${pct(uncertain)} percent uncertain, ${pct(bad)} percent bad`}>
            <span className="q-good" style={{ width: `${pct(good)}%` }} />
            <span className="q-uncertain" style={{ width: `${pct(uncertain)}%` }} />
            <span className="q-bad" style={{ width: `${pct(bad)}%` }} />
          </div>
          <div className="qlegend">
            <span><i className="q-dot good" />{pct(good)}% good</span>
            <span><i className="q-dot uncertain" />{pct(uncertain)}% uncertain</span>
            <span><i className="q-dot bad" />{pct(bad)}% bad</span>
          </div>
          <div className="qfoot">{total} live tag{total === 1 ? '' : 's'}{stale > 0 ? ` · ${stale} stale` : ' · none stale'}</div>
        </>
      ) : (
        <div className="empty compact"><Icon name="inbox" /><span>No live tags at this site.</span></div>
      )}
    </section>
  );
}
