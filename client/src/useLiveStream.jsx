import { useLiveStream } from './monitoring/live/LiveProvider.jsx';

export { useLiveStream };

const LABEL = { live: 'Live', connecting: 'Connecting…', reconnecting: 'Reconnecting…' };

export function ConnectionBadge({ status }) {
  return (
    <span className={'live-conn ' + status} title="Live demo data stream">
      <span className="live-dot" aria-hidden="true" />
      {LABEL[status] || status}
    </span>
  );
}
