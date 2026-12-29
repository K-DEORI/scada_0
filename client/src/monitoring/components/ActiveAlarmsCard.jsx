import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useLiveStream } from '../live/LiveProvider.jsx';
import { Icon } from './primitives.jsx';
import AlarmActions from './AlarmActions.jsx';
import { actorLine, HANDLING_LABEL, severityTone } from './alarmMeta.js';

function relativeAge(at, now) {
  if (!at) return 'just now';
  const s = Math.max(0, Math.round((now - new Date(at).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

export default function ActiveAlarmsCard({ siteId, siteName, user }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [now, setNow] = useState(Date.now());

  const load = useCallback(() => {
    if (!siteId) return Promise.resolve();
    return api('/monitoring/alarms?state=ACTIVE&site=' + encodeURIComponent(siteId) + '&limit=8')
      .then((r) => { setRows(Array.isArray(r) ? r : []); setErr(''); })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, [siteId]);

  useEffect(() => {
    setLoading(true);
    setRows([]);
    load();
    const id = setInterval(load, 20000);
    return () => clearInterval(id);
  }, [load]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  useLiveStream((ev) => {
    if (ev.type === 'alarm' && (!ev.alarm?.siteId || ev.alarm.siteId === siteId)) load();
  });

  return (
    <section className="side-card alarms-card" aria-label="Active alarms">
      <div className="side-card-head">
        <div>
          <h3>Active alarms</h3>
          <p>{siteName ? `${siteName}, newest first` : 'Newest first'}</p>
        </div>
        <span className={`alarm-count${rows.length ? ' has' : ''}`}>{rows.length}</span>
      </div>
      {err && <div className="alert error"><Icon name="error" />{err}</div>}
      {loading && !rows.length && (
        <div className="alarm-skeletons" aria-hidden="true"><span /><span /><span /></div>
      )}
      {!loading && !rows.length && !err && (
        <div className="all-clear">
          <span className="all-clear-icon"><Icon name="check_circle" /></span>
          <div><b>All clear</b><p>No active alarms at this site.</p></div>
        </div>
      )}
      {rows.length > 0 && (
        <div className="alarm-list">
          {rows.map((a) => (
            <article className={`alarm-item sev-${severityTone(a.severity)} source-${a.source === 'MANUAL' ? 'manual' : 'simulated'}`} key={a.id}>
              <div className="alarm-meta">
                <span className="alarm-chips">
                  <span className={`mchip tone-${severityTone(a.severity)}`}>{a.severity}</span>
                  {a.source === 'MANUAL' && <span className="mchip tone-manual">Manual</span>}
                </span>
                <span className="alarm-age">{relativeAge(a.raisedAt, now)}</span>
              </div>
              <h4>{a.tagName || a.tagId}</h4>
              <p>{a.message}</p>
              {a.handlingStatus && HANDLING_LABEL[a.handlingStatus] && (
                <div className={`alarm-handling${a.handlingStatus === 'CONFIRMED' ? ' confirmed' : ''}`}>
                  <Icon name={isPending(a.handlingStatus) ? 'pending_actions' : 'verified'} />
                  {HANDLING_LABEL[a.handlingStatus]}
                </div>
              )}
              {a.tags?.length > 0 && (
                <div className="alarm-tag-list">
                  {a.tags.map((t) => <span className="alarm-tag" key={t}>{t}</span>)}
                </div>
              )}
              {a.notes && <p className="alarm-extra-note">{a.notes}</p>}
              {a.source === 'MANUAL' && a.raisedBy && (
                <p className="alarm-actor">Raised by {actorLine(a.raisedBy, a.raisedByRole)}</p>
              )}
              {a.actionTakenBy && (
                <p className="alarm-actor">
                  Noted by {actorLine(a.actionTakenBy, a.actionTakenByRole)}
                  {a.actionTakenNote ? ` — ${a.actionTakenNote}` : ''}
                </p>
              )}
              <div className="alarm-actions">
                <AlarmActions alarm={a} user={user} onDone={load} compact />
                {a.source !== 'MANUAL' && <span className="alarm-rule">{a.rule}</span>}
              </div>
            </article>
          ))}
        </div>
      )}
      <Link to={`/alarms${siteId ? `?site=${encodeURIComponent(siteId)}` : ''}`} className="side-link">Open Alarms page <Icon name="arrow_forward" /></Link>
    </section>
  );
}

function isPending(status) {
  return status === 'ACTION_TAKEN' || status === 'RETURNED';
}
