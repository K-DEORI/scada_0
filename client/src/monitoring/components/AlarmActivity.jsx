import { useEffect, useState } from 'react';
import { api, fmt } from '../../api.js';
import { Icon } from './primitives.jsx';
import { EVENT_LABEL, actorLine, SOURCE_LABEL } from './alarmMeta.js';

export default function AlarmActivity({ alarm }) {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setLoading(true);
    setErr('');
    api('/monitoring/actions?limit=100&alarmId=' + encodeURIComponent(alarm.id))
      .then((r) => { if (alive) setEvents(Array.isArray(r) ? r : []); })
      .catch((e) => { if (alive) setErr(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, alarm.id]);

  return (
    <div className="alarm-activity">
      <button type="button" className="alarm-activity-toggle" aria-expanded={open} aria-label={open ? 'Hide activity' : 'Activity'} onClick={() => setOpen((v) => !v)}>
        <Icon name="history" />{open ? 'Hide activity' : 'Activity'}
      </button>
      {open && (
        <div className="alarm-activity-panel">
          {loading && !events.length && <div className="muted small">Loading activity…</div>}
          {err && <div className="alert error"><Icon name="error" />{err}</div>}
          {!loading && !err && !events.length && <div className="muted small">No activity recorded yet.</div>}
          {events.length > 0 && (
            <ol className="alarm-timeline">
              {events.map((e) => (
                <li key={e.id}>
                  <span className="alarm-timeline-dot" aria-hidden="true" />
                  <div>
                    <div className="alarm-timeline-head">
                      <b>{EVENT_LABEL[e.event] || e.event}</b>
                      <span>{fmt(e.at)}</span>
                    </div>
                    <p>{actorLine(e.actor, e.actorRole) || 'System'}{e.source ? ` · ${SOURCE_LABEL[e.source] || e.source}` : ''}</p>
                    {e.note && <p className="alarm-timeline-note">{e.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
