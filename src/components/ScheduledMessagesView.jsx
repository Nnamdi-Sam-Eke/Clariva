import { useMemo, useState } from 'react';
import {
  MESSAGE_PRESETS,
  SCHEDULE_TRIGGERS,
  TEMPLATE_TOKENS,
  validateScheduledDraft,
} from '../lib/scheduledMessages';

function defaultDateTimeLocal(hoursAhead = 1) {
  const dt = new Date(Date.now() + hoursAhead * 3600000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export default function ScheduledMessagesView({
  role,
  isSubagent = false,
  listings = [],
  guests = [],
  owners = [],
  agents = [],
  schedules = [],
  onSaveSchedule,
  onToggleStatus,
  onDeleteSchedule,
  onSendNow,
  onRunDue,
}) {
  const audienceOptions = role === 'owner'
    ? [
      { id: 'guest', label: 'Clients / Guests' },
      { id: 'agent', label: 'Managing Agent' },
    ]
    : [
      { id: 'guest', label: 'Clients / Guests' },
      { id: 'owner', label: 'Property Owner' },
      { id: 'agent', label: 'Partner / Co-agent' },
    ];

  const [editingId, setEditingId] = useState(null);
  const [title, setTitle] = useState('');
  const [audience, setAudience] = useState('guest');
  const [recipientId, setRecipientId] = useState('');
  const [listingId, setListingId] = useState('');
  const [trigger, setTrigger] = useState('before_check_in');
  const [offsetDays, setOffsetDays] = useState(1);
  const [sendTime, setSendTime] = useState('12:00');
  const [sendAt, setSendAt] = useState(() => defaultDateTimeLocal(2));
  const [body, setBody] = useState('');
  const [formError, setFormError] = useState('');
  const [filter, setFilter] = useState('all');

  const triggerMeta = SCHEDULE_TRIGGERS.find((item) => item.id === trigger) || SCHEDULE_TRIGGERS[0];

  const recipientOptions = useMemo(() => {
    if (audience === 'guest') return guests;
    if (audience === 'owner') return owners;
    return agents;
  }, [agents, audience, guests, owners]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setAudience('guest');
    setRecipientId('');
    setListingId('');
    setTrigger('before_check_in');
    setOffsetDays(1);
    setSendTime('12:00');
    setSendAt(defaultDateTimeLocal(2));
    setBody('');
    setFormError('');
  };

  const applyPreset = (preset) => {
    setEditingId(null);
    setTitle(preset.title);
    const nextAudience = audienceOptions.some((opt) => opt.id === preset.audience) ? preset.audience : audienceOptions[0].id;
    setAudience(nextAudience);
    setRecipientId('');
    setTrigger(nextAudience === 'guest' ? preset.trigger : 'one_time');
    setOffsetDays(preset.offsetDays || 0);
    setSendTime(preset.sendTime || '09:00');
    if (preset.trigger === 'one_time' || nextAudience !== 'guest') {
      setSendAt(defaultDateTimeLocal(24));
    }
    setBody(preset.body);
    setFormError('');
  };

  const startEdit = (item) => {
    setEditingId(item.id);
    setTitle(item.title || '');
    setAudience(item.audience || 'guest');
    setRecipientId(item.recipientId || '');
    setListingId(item.listingId || '');
    setTrigger(item.trigger || 'one_time');
    setOffsetDays(item.offsetDays ?? 0);
    setSendTime(item.sendTime || '09:00');
    setSendAt(item.sendAt || defaultDateTimeLocal(2));
    setBody(item.body || '');
    setFormError('');
  };

  const handleAudienceChange = (nextAudience) => {
    setAudience(nextAudience);
    setRecipientId('');
    if (nextAudience !== 'guest' && trigger !== 'one_time') {
      setTrigger('one_time');
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const draft = {
      id: editingId || undefined,
      title: title.trim(),
      audience,
      recipientId,
      listingId,
      trigger,
      offsetDays: Number(offsetDays) || 0,
      sendTime,
      sendAt: trigger === 'one_time' ? sendAt : '',
      body: body.trim(),
    };
    const error = validateScheduledDraft(draft);
    if (error) {
      setFormError(error);
      return;
    }
    onSaveSchedule?.(draft);
    resetForm();
  };

  const filteredSchedules = schedules.filter((item) => {
    if (filter === 'all') return true;
    return item.status === filter;
  });

  const describeSchedule = (item) => {
    if (item.trigger === 'one_time') {
      const parsed = new Date(item.sendAt);
      const label = Number.isNaN(parsed.getTime()) ? item.sendAt : parsed.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      return `Scheduled · ${label}`;
    }
    const meta = SCHEDULE_TRIGGERS.find((t) => t.id === item.trigger);
    const dayText = item.offsetDays > 0 ? `${item.offsetDays} day${item.offsetDays === 1 ? '' : 's'} ` : '';
    return `Auto · ${dayText}${meta?.label?.toLowerCase() || item.trigger} at ${item.sendTime || '09:00'}`;
  };

  const recipientLabel = (item) => {
    if (item.audience === 'guest') {
      if (!item.recipientId) return 'All confirmed guests';
      return guests.find((g) => g.id === item.recipientId)?.name || 'Guest';
    }
    if (item.audience === 'owner') {
      return owners.find((o) => o.id === item.recipientId)?.name || 'All linked owners';
    }
    return agents.find((a) => a.id === item.recipientId)?.name || 'All linked agents';
  };

  return (
    <section className="view active scheduled-messages-view" aria-label="Automatic and scheduled messages">
      <div className="page-head">
        <div>
          <h1 className="page-title">Scheduled messages</h1>
          <p className="page-sub">
            {role === 'owner'
              ? 'Automate guest stay reminders or send timed updates directly to your managing agent.'
              : isSubagent
                ? 'Schedule automatic guest messages or timed check-ins with the owner.'
                : 'Automate check-in instructions, reminders, and timed updates to owners or co-agents.'}
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-ghost" onClick={onRunDue}>
            Check &amp; send due
          </button>
        </div>
      </div>

      <div className="scheduled-layout">
        <form className="card scheduled-composer" onSubmit={handleSubmit}>
          <div className="scheduled-card-head">
            <h2>{editingId ? 'Edit scheduled message' : 'Create automation'}</h2>
            {editingId && (
              <button type="button" className="chip-link" onClick={resetForm}>Cancel edit</button>
            )}
          </div>

          <div className="scheduled-presets" aria-label="Starter templates">
            {MESSAGE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="scheduled-preset-btn"
                onClick={() => applyPreset(preset)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <label className="drawer-label" htmlFor="sched-title">Label</label>
          <input
            id="sched-title"
            className="drawer-input"
            placeholder="e.g. Day-before arrival guide"
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
          />

          <div className="scheduled-grid-2">
            <div>
              <label className="drawer-label" htmlFor="sched-audience">Recipient type</label>
              <select
                id="sched-audience"
                className="drawer-input"
                value={audience}
                onChange={(e) => handleAudienceChange(e.target.value)}
              >
                {audienceOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="drawer-label" htmlFor="sched-recipient">Recipient</label>
              <select
                id="sched-recipient"
                className="drawer-input"
                value={recipientId}
                onChange={(e) => setRecipientId(e.target.value)}
              >
                <option value="">
                  {audience === 'guest' ? 'All confirmed guests' : audience === 'owner' ? 'All linked owners' : 'All linked agents'}
                </option>
                {recipientOptions.map((person) => (
                  <option key={person.id} value={person.id}>{person.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="scheduled-grid-2">
            <div>
              <label className="drawer-label" htmlFor="sched-listing">Property (optional)</label>
              <select
                id="sched-listing"
                className="drawer-input"
                value={listingId}
                onChange={(e) => setListingId(e.target.value)}
              >
                <option value="">All my properties</option>
                {listings.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="drawer-label" htmlFor="sched-trigger">When to send</label>
              <select
                id="sched-trigger"
                className="drawer-input"
                value={trigger}
                onChange={(e) => setTrigger(e.target.value)}
              >
                {SCHEDULE_TRIGGERS.filter((t) => audience === 'guest' || t.id === 'one_time').map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </div>
          </div>

          {trigger === 'one_time' ? (
            <div>
              <label className="drawer-label" htmlFor="sched-send-at">Date &amp; time</label>
              <input
                id="sched-send-at"
                type="datetime-local"
                className="drawer-input"
                value={sendAt}
                onChange={(e) => setSendAt(e.target.value)}
              />
            </div>
          ) : (
            <div className="scheduled-grid-2">
              {triggerMeta.needsOffset ? (
                <div>
                  <label className="drawer-label" htmlFor="sched-offset">Days offset</label>
                  <input
                    id="sched-offset"
                    type="number"
                    min="0"
                    max="30"
                    className="drawer-input"
                    value={offsetDays}
                    onChange={(e) => setOffsetDays(e.target.value)}
                  />
                </div>
              ) : (
                <div className="readonly-note" style={{ alignSelf: 'end', paddingBottom: 8 }}>
                  Sends automatically on the day
                </div>
              )}
              <div>
                <label className="drawer-label" htmlFor="sched-time">Time of day</label>
                <input
                  id="sched-time"
                  type="time"
                  className="drawer-input"
                  value={sendTime}
                  onChange={(e) => setSendTime(e.target.value)}
                />
              </div>
            </div>
          )}

          <div>
            <label className="drawer-label" htmlFor="sched-body">Message</label>
            <textarea
              id="sched-body"
              rows="4"
              maxLength={2000}
              className="drawer-input drawer-textarea"
              placeholder="Write your message… tap a token below to insert stay details automatically."
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <div className="scheduled-tokens" aria-label="Insert placeholder">
              {TEMPLATE_TOKENS.slice(0, 8).map((token) => (
                <button
                  key={token}
                  type="button"
                  className="scheduled-token-btn"
                  onClick={() => setBody((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`)}
                >
                  {token}
                </button>
              ))}
            </div>
          </div>

          {formError && <div className="booking-error" role="alert">{formError}</div>}

          <button type="submit" className="btn btn-primary" style={{ justifyContent: 'center' }}>
            {editingId ? 'Save schedule' : 'Schedule message'}
          </button>
        </form>

        <div className="card scheduled-list-card">
          <div className="scheduled-card-head">
            <h2>Queue ({filteredSchedules.length})</h2>
            <div className="scheduled-filter-tabs" role="tablist" aria-label="Filter scheduled messages">
              {['all', 'active', 'paused', 'sent'].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab}
                  className={`scheduled-tab ${filter === tab ? 'active' : ''}`}
                  onClick={() => setFilter(tab)}
                >
                  {tab[0].toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>
          </div>

          {filteredSchedules.length === 0 ? (
            <div className="empty-state">
              <p>No {filter === 'all' ? '' : `${filter} `}scheduled messages yet.</p>
              <small>Pick a starter template on the left to send timed welcome notes, check-out reminders, or updates.</small>
            </div>
          ) : (
            <div className="scheduled-list">
              {filteredSchedules.map((item) => (
                <article key={item.id} className={`scheduled-item is-${item.status || 'active'}`}>
                  <div className="scheduled-item-head">
                    <div>
                      <strong>{item.title}</strong>
                      <div className="scheduled-item-meta">
                        <span>{describeSchedule(item)}</span>
                        <span>·</span>
                        <span>To {recipientLabel(item)}</span>
                        {item.listingId && (
                          <>
                            <span>·</span>
                            <span>{listings.find((l) => l.id === item.listingId)?.name || 'Property'}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className={`scheduled-status-badge status-${item.status || 'active'}`}>
                      {item.status || 'active'}
                    </span>
                  </div>
                  <p className="scheduled-item-body">{item.body}</p>
                  <div className="scheduled-item-foot">
                    <span className="readonly-note">
                      {item.sentCount ? `Sent ${item.sentCount}×` : 'Not sent yet'}
                    </span>
                    <div className="scheduled-item-actions">
                      <button type="button" className="btn btn-ghost" onClick={() => onSendNow?.(item)}>Send now</button>
                      <button type="button" className="btn btn-ghost" onClick={() => startEdit(item)}>Edit</button>
                      {item.status !== 'sent' && (
                        <button type="button" className="btn btn-ghost" onClick={() => onToggleStatus?.(item.id)}>
                          {item.status === 'paused' ? 'Resume' : 'Pause'}
                        </button>
                      )}
                      <button type="button" className="btn btn-danger-outline" onClick={() => onDeleteSchedule?.(item.id)}>
                        Delete
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
