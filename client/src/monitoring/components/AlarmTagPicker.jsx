import { useState } from 'react';
import { ALARM_TAGS } from './alarmMeta.js';
import { Icon } from './primitives.jsx';

export default function AlarmTagPicker({ value = [], onChange, label = 'Issue tags (optional)' }) {
  const [custom, setCustom] = useState('');
  const toggle = (tag) => onChange(value.includes(tag) ? value.filter((t) => t !== tag) : [...value, tag]);
  const addCustom = () => {
    const next = custom.trim();
    if (!next || value.includes(next) || value.length >= 12) return;
    onChange([...value, next]);
    setCustom('');
  };
  return (
    <div className="field alarm-tag-field">
      <span>{label}</span>
      <div className="alarm-tag-picker" role="group" aria-label={label}>
        {ALARM_TAGS.map((tag) => (
          <button
            key={tag}
            type="button"
            className={`alarm-tag-option${value.includes(tag) ? ' on' : ''}`}
            aria-pressed={value.includes(tag)}
            onClick={() => toggle(tag)}
          >{tag}</button>
        ))}
      </div>
      {value.some((t) => !ALARM_TAGS.includes(t)) && (
        <div className="alarm-tag-picker" aria-label="Custom tags">
          {value.filter((t) => !ALARM_TAGS.includes(t)).map((tag) => (
            <button key={tag} type="button" className="alarm-tag-option on" onClick={() => toggle(tag)} aria-label={`Remove ${tag}`}>
              {tag} <Icon name="close" />
            </button>
          ))}
        </div>
      )}
      <div className="alarm-tag-custom">
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }}
          maxLength={40}
          placeholder="Add a custom tag"
          aria-label="Add a custom tag"
        />
        <button type="button" className="btn sm ghost" onClick={addCustom} disabled={!custom.trim() || value.length >= 12}>Add</button>
      </div>
      <small className="muted">Select up to 12 tags.</small>
    </div>
  );
}
