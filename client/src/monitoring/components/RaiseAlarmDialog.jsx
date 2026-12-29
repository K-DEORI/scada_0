import { useEffect, useState } from 'react';
import { post } from '../../api.js';
import { Icon } from './primitives.jsx';
import AlarmTagPicker from './AlarmTagPicker.jsx';

export default function RaiseAlarmDialog({ tag, onClose, onDone }) {
  const [severity, setSeverity] = useState('WARNING');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState([]);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!description.trim()) { setErr('Description is required.'); return; }
    setBusy(true);
    setErr('');
    try {
      await post('/monitoring/alarms/manual', {
        tagId: tag.id, severity, description: description.trim(), tags, notes: notes.trim(),
      });
      onDone?.();
      onClose();
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="drawer-scrim" aria-label="Cancel raising alarm" onClick={() => !busy && onClose()} />
      <div className="modal ack-modal alarm-action-modal" role="dialog" aria-modal="true" aria-label="Raise manual alarm">
        <h3>Raise manual alarm</h3>
        <p className="muted small" style={{ marginTop: 4 }}>
          {tag.name}{tag.siteId ? ` · ${tag.siteId}` : ''}{tag.facilityLabel ? ` · ${tag.facilityLabel}` : ''}
        </p>
        <form onSubmit={submit}>
          <div className="alarm-type-picker" role="group" aria-label="Alarm type">
            <button type="button" className={`alarm-type-option warning${severity === 'WARNING' ? ' on' : ''}`} aria-pressed={severity === 'WARNING'} onClick={() => setSeverity('WARNING')}>
              <Icon name="warning" /> Warning
            </button>
            <button type="button" className={`alarm-type-option critical${severity === 'CRITICAL' ? ' on' : ''}`} aria-pressed={severity === 'CRITICAL'} onClick={() => setSeverity('CRITICAL')}>
              <Icon name="error" /> Critical
            </button>
            <button type="button" className={`alarm-type-option note${severity === 'NOTE' ? ' on' : ''}`} aria-pressed={severity === 'NOTE'} onClick={() => setSeverity('NOTE')}>
              <Icon name="sticky_note_2" /> Note
            </button>
          </div>
          <label className="field" style={{ marginTop: 12 }}>
            <span>Description *</span>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="What is happening at the site?" autoFocus required />
          </label>
          <div style={{ marginTop: 12 }}>
            <AlarmTagPicker value={tags} onChange={setTags} />
          </div>
          <label className="field" style={{ marginTop: 12 }}>
            <span>Additional notes (optional)</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Any context for the team" />
          </label>
          <p className="muted small" style={{ marginTop: 10 }}>Visible to every signed-in account. Admins acknowledge manual alarms; only you can remove it.</p>
          {err && <div className="alert error" style={{ marginTop: 10 }}><Icon name="error" />{err}</div>}
          <div className="row-actions" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
            <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>Cancel</button>
            <button type="submit" className={`btn${severity === 'CRITICAL' ? ' danger-solid' : ' teal'}`} disabled={busy}>{busy ? 'Raising…' : 'Raise alarm'}</button>
          </div>
        </form>
      </div>
    </>
  );
}
