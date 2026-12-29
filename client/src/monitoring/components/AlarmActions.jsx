import { useState } from 'react';
import { post } from '../../api.js';
import AcknowledgeDialog from './AcknowledgeDialog.jsx';
import AlarmActionDialog from './AlarmActionDialog.jsx';
import {
  ackHint, canAcknowledgeAlarm, canMarkActionTaken, canReturnAlarm, canAddInfo, canRemoveAlarm,
} from './alarmMeta.js';

export default function AlarmActions({ alarm, user, onDone, compact = false }) {
  const [dialog, setDialog] = useState(null);
  const ask = (kind) => setDialog(kind);
  const call = async (path, body) => {
    await post(`/monitoring/alarms/${alarm.id}/${path}`, body);
    onDone?.();
  };

  const canAck = canAcknowledgeAlarm(alarm, user);
  const canReturn = canReturnAlarm(alarm, user);
  const canAction = canMarkActionTaken(alarm, user);
  const canInfo = canAddInfo(alarm, user);
  const canRemove = canRemoveAlarm(alarm, user);
  const hint = !canAck ? ackHint(alarm, user) : '';
  const hasButtons = canAck || canReturn || canAction || canInfo || canRemove;
  if (!hasButtons && !hint) return null;

  return (
    <div className={`alarm-action-set${compact ? ' compact' : ''}`}>
      {canAck && (
        <button type="button" className={`btn sm${alarm.severity === 'CRITICAL' ? '' : ' ghost'}`} onClick={() => ask('ack')}>
          {['ACTION_TAKEN', 'RETURNED'].includes(alarm.handlingStatus) ? 'Confirm' : 'Acknowledge'}
        </button>
      )}
      {canReturn && (
        <button type="button" className="btn sm ghost" onClick={() => ask('return')}>Return for more action</button>
      )}
      {canAction && (
        <button type="button" className="btn sm ghost" onClick={() => ask('action')}>
          {alarm.handlingStatus === 'RETURNED' ? 'Note again' : 'Note'}
        </button>
      )}
      {canInfo && (
        <button type="button" className="btn sm ghost" onClick={() => ask('info')}>Add info</button>
      )}
      {canRemove && (
        <button type="button" className="btn sm danger" onClick={() => ask('remove')}>Remove</button>
      )}
      {hint && <span className="alarm-hint">{hint}</span>}

      {dialog === 'ack' && (
        <AcknowledgeDialog alarm={alarm} user={user} onClose={() => setDialog(null)} onDone={onDone} />
      )}
      {dialog === 'action' && (
        <AlarmActionDialog
          title="Add note"
          intro="Add remarks or a description. The alarm will show as Noted and stay pending until an admin confirms it."
          alarm={alarm}
          submitLabel="Save note"
          noteLabel="Remarks / description (optional)"
          notePlaceholder="e.g. Field team dispatched, valve checked and closed"
          showTags
          onSubmit={({ note, tags }) => call('action-taken', { note, tags })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'return' && (
        <AlarmActionDialog
          title="Return for more action"
          intro="Send this back to the person who added the note."
          alarm={alarm}
          submitLabel="Return for more action"
          noteLabel="What else is needed? (optional)"
          notePlaceholder="e.g. Please add the pressure reading after closing the valve"
          onSubmit={({ note }) => call('return', { note })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'info' && (
        <AlarmActionDialog
          title="Add follow-up information"
          alarm={alarm}
          submitLabel="Add information"
          noteLabel="Information *"
          notePlaceholder="e.g. Field operator confirmed the leak"
          noteRequired
          onSubmit={({ note }) => call('info', { note })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'remove' && (
        <AlarmActionDialog
          title="Remove manual alarm"
          intro="Only you can remove this alarm because you raised it, and only before anyone acknowledges or notes it. It will stay in history as removed."
          alarm={alarm}
          submitLabel="Remove alarm"
          danger
          noteLabel="Reason for removal *"
          notePlaceholder="Describe why this alarm should be removed"
          noteRequired
          onSubmit={({ note }) => call('remove', { reason: note })}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
