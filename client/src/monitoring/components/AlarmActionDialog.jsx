import { useEffect, useState } from 'react';
import { Icon } from './primitives.jsx';
import AlarmTagPicker from './AlarmTagPicker.jsx';

export default function AlarmActionDialog({
  title, intro, alarm, submitLabel = 'Save', danger = false,
  noteLabel = 'Note (optional)', notePlaceholder = '', noteRequired = false,
  showTags = false, onSubmit, onClose,
}) {
  const [note, setNote] = useState('');
  const [tags, setTags] = useState([]);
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
    if (noteRequired && !note.trim()) {
      const label = noteLabel.replace(/\s*\*$/, '').trim() || 'This field';
      setErr(`${label} is required.`);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await onSubmit({ note: note.trim(), tags });
      onClose();
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="drawer-scrim" aria-label="Cancel" onClick={() => !busy && onClose()} />
      <div className="modal ack-modal alarm-action-modal" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {alarm && (
          <p className="muted small" style={{ marginTop: 4 }}>
            {alarm.tagName || alarm.tagId}{alarm.siteId ? ` · ${alarm.siteId}` : ''} · {alarm.severity}
          </p>
        )}
        {intro && <p className="alarm-dialog-intro">{intro}</p>}
        <form onSubmit={submit}>
          <label className="field" style={{ marginTop: 12 }}>
            <span>{noteLabel}</span>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={notePlaceholder} autoFocus required={noteRequired} />
          </label>
          {showTags && (
            <div style={{ marginTop: 12 }}>
              <AlarmTagPicker value={tags} onChange={setTags} />
            </div>
          )}
          {err && <div className="alert error" style={{ marginTop: 10 }}><Icon name="error" />{err}</div>}
          <div className="row-actions" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
            <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>Cancel</button>
            <button type="submit" className={`btn${danger ? ' danger-solid' : ' teal'}`} disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
          </div>
        </form>
      </div>
    </>
  );
}
