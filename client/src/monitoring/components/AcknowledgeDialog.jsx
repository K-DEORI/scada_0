import { useEffect, useState } from 'react';
import { post } from '../../api.js';
import { Icon } from './primitives.jsx';
import { actorLine, HANDLING_LABEL, isPendingReview, SOURCE_LABEL } from './alarmMeta.js';

function Detail({ label, children }) {
  if (!children) return null;
  return <div className="alarm-detail-row"><span>{label}</span><div>{children}</div></div>;
}

export default function AcknowledgeDialog({ alarm, user, onClose, onDone }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pending = isPendingReview(alarm);
  const title = pending ? 'Confirm note' : alarm.source === 'MANUAL' ? (alarm.severity === 'NOTE' ? 'Acknowledge manual note' : 'Acknowledge manual alarm') : 'Acknowledge alarm';
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const finalNote = note.trim() || `${pending ? 'Confirmed' : 'Acknowledged'} by ${user?.name || 'operator'}`;
      await post('/monitoring/alarms/' + alarm.id + '/ack', { note: finalNote });
      onDone?.();
      onClose();
    } catch (error) { setErr(error.message); } finally { setBusy(false); }
  };
  return (
    <>
      <button type="button" className="drawer-scrim" aria-label={`Cancel ${title.toLowerCase()}`} onClick={() => !busy && onClose()} />
      <div className="modal ack-modal alarm-action-modal" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        <p className="muted small" style={{ marginTop: 4 }}>
          {alarm.tagName} · {alarm.severity}{alarm.siteId ? ` · ${alarm.siteId}` : ''}
        </p>
        <div className="alert error" style={{ marginTop: 12, display: 'block' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><Icon name="warning" /><span>{alarm.message}</span></div>
        </div>
        <div className="alarm-detail-list">
          <Detail label="Source">{SOURCE_LABEL[alarm.source] || alarm.source}</Detail>
          <Detail label="Raised by">{actorLine(alarm.raisedBy, alarm.raisedByRole)}</Detail>
          {alarm.tags?.length > 0 && (
            <Detail label="Tags"><span className="alarm-tag-list">{alarm.tags.map((t) => <span className="alarm-tag" key={t}>{t}</span>)}</span></Detail>
          )}
          {alarm.notes && <Detail label="Notes">{alarm.notes}</Detail>}
          {alarm.handlingStatus && HANDLING_LABEL[alarm.handlingStatus] && (
            <Detail label="Handling">{HANDLING_LABEL[alarm.handlingStatus]}</Detail>
          )}
          {alarm.actionTakenBy && (
            <Detail label="Noted by">
              {actorLine(alarm.actionTakenBy, alarm.actionTakenByRole)}
              {alarm.actionTakenNote ? ` — ${alarm.actionTakenNote}` : ''}
              {alarm.actionTakenTags?.length > 0 && (
                <span className="alarm-tag-list">{alarm.actionTakenTags.map((t) => <span className="alarm-tag" key={t}>{t}</span>)}</span>
              )}
            </Detail>
          )}
        </div>
        {pending && (
          <p className="alarm-dialog-intro">
            Confirming accepts the note and acknowledges this alarm.
          </p>
        )}
        <form onSubmit={submit}>
          <label className="field" style={{ marginTop: 12 }}>
            <span>{pending ? 'Confirmation note (optional)' : 'Note (optional)'}</span>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={pending ? 'e.g. Verified with field team' : 'e.g. Field team informed, checking the transmitter'} autoFocus />
          </label>
          {err && <div className="alert error" style={{ marginTop: 10 }}><Icon name="error" />{err}</div>}
          <div className="row-actions" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
            <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>Cancel</button>
            <button type="submit" className="btn teal" disabled={busy}>{busy ? 'Saving…' : pending ? 'Confirm & acknowledge' : 'Acknowledge'}</button>
          </div>
        </form>
      </div>
    </>
  );
}
