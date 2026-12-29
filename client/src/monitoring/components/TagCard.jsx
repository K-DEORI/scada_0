import { memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveTag } from '../live/LiveProvider.jsx';
import { actorLine } from './alarmMeta.js';
import { Icon, StatusChip, Gauge, TankViz, Led, Sparkline, SubReadings, stateOfTag, toneOf, valText, shortName, limitText, deltaText } from './primitives.jsx';

function FlowBody({ tag, tone }) {
  return (
    <div className="mflow">
      <div className="mflow-num"><b>{valText(tag)}</b><span>{tag.unit}</span></div>
      <Sparkline data={tag.history} tone={tone} />
      {deltaText(tag) && <div className="mflow-delta">{deltaText(tag)}</div>}
    </div>
  );
}

const TagCard = memo(function TagCard({ tagId, onOpen, onRaise }) {
  const navigate = useNavigate();
  const tag = useLiveTag(tagId);
  if (!tag) return <div className="mcard mcard-loading" aria-hidden="true" />;
  const dead = tag.state !== 'normal';
  const state = stateOfTag(tag);
  const tone = toneOf(tag);
  const title = shortName(tag);
  const manuals = tag.manualAlarms || [];
  const manual = manuals[0];
  const manualTip = manual
    ? `${manuals.length > 1 ? `${manuals.length} manual alarms` : 'Manual alarm'} — raised by ${actorLine(manual.raisedBy, manual.raisedByRole) || 'Unknown'}`
    : '';
  const openManual = () => {
    if (!manual) return;
    navigate(`/alarms?alarm=${encodeURIComponent(manual.id)}&state=${encodeURIComponent(manual.state || 'ACTIVE')}`);
  };
  const body = tag.kind === 'STATUS' || tag.kind === 'CONTROL' ? <Led tag={tag} />
    : tag.kind === 'LEVEL' || tag.kind === 'WATERCUT' ? <TankViz tag={tag} />
      : tag.kind === 'FLOW' ? <FlowBody tag={tag} tone={tone} />
        : <Gauge tag={tag} />;
  return (
    <article className={`mcard tone-${tone}${dead ? ' dead' : ''}${manual ? ' has-manual' : ''}`} data-tag-id={tagId}>
      {manual && (
        <>
          <button type="button" className="mcard-manual-flag" aria-label={`${manualTip}. Open manual alarm`}
            aria-describedby={`manual-tip-${tagId}`} onClick={openManual}>
            <Icon name="flag" />
          </button>
          <span id={`manual-tip-${tagId}`} className="mcard-manual-tip" role="tooltip">{manualTip}</span>
        </>
      )}
      <button type="button" className="mcard-open" onClick={() => onOpen(tagId)}
        aria-label={`${title}, ${state.label}. Open details`}>
        <div className="mcard-head">
          <h4 className="mcard-title">{title}</h4>
          <StatusChip state={state} />
        </div>
        {!dead ? (
          <>
            <div className="mcard-viz">{body}</div>
            {tag.kind !== 'FLOW' && tag.kind !== 'STATUS' && tag.kind !== 'CONTROL' && limitText(tag) && (
              <div className="mcard-limit">{limitText(tag)}</div>
            )}
            <SubReadings tag={tag} />
          </>
        ) : (
          <div className="mcard-dead">
            <Icon name="block" />
            <span>{tag.state === 'NOT_INTEGRATED' ? 'Site not yet integrated' : 'Planned for future installation'}</span>
          </div>
        )}
        <div className="mcard-foot">
          <span className="mcard-facility">{tag.facilityLabel}</span>
          {!dead && tag.quality !== 'GOOD' && <span className={`mquality ${String(tag.quality).toLowerCase()}`}>{tag.quality}</span>}
          {!dead && tag.stale && <span className="mcard-age">STALE{tag.staleAge != null ? ` · ${tag.staleAge}s` : ''}</span>}
        </div>
      </button>
      <button type="button" className="mcard-raise" onClick={() => onRaise?.(tagId)}
        aria-label={`Raise alarm for ${title}`}>
        <Icon name="add_alert" /> Raise alarm
      </button>
    </article>
  );
});

export default TagCard;
