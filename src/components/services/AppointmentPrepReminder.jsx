import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BellOff, CalendarClock, Edit2, Plus, Trash2 } from 'lucide-react';
import {
  APPOINTMENT_REMINDER_STORAGE_KEY,
  MAX_REMINDER_NOTES_LENGTH,
  STORAGE_DISCLOSURE,
  clearUnreadableReminderStorage,
  createAppointmentReminder,
  deleteAppointmentReminder,
  formatReminderDisplay,
  getLocalTimeZone,
  getTimezoneChoices,
  loadAppointmentReminders,
  updateAppointmentReminder,
} from '../../services/appointmentPrepReminderService.js';

const EMPTY_FORM = () => ({
  date: '',
  time: '',
  timezone: getLocalTimeZone(),
  notes: '',
});

const fieldStyle = {
  width: '100%',
  padding: '0.5rem 0.65rem',
  borderRadius: '0.5rem',
  border: '1px solid var(--border-main, #cbd5e1)',
  background: 'var(--bg-surface, #ffffff)',
  color: 'var(--text-primary, #0f172a)',
  fontSize: '0.9rem',
};

const labelStyle = {
  display: 'block',
  fontSize: '0.85rem',
  fontWeight: 600,
  marginBottom: '0.3rem',
  color: 'var(--text-primary, #0f172a)',
};

const hintStyle = {
  display: 'block',
  fontSize: '0.78rem',
  color: 'var(--text-secondary, #475569)',
  marginTop: '0.25rem',
};

export default function AppointmentPrepReminder({
  serviceId,
  serviceName = '',
  checklistItems = [],
  storage,
  today,
  disabled = false,
}) {
  const baseId = useId();
  const headingId = `${baseId}-heading`;
  const dateInputId = `${baseId}-date`;
  const dateHintId = `${baseId}-date-hint`;
  const dateErrorId = `${baseId}-date-error`;
  const timeInputId = `${baseId}-time`;
  const timeHintId = `${baseId}-time-hint`;
  const timeErrorId = `${baseId}-time-error`;
  const tzSelectId = `${baseId}-timezone`;
  const tzErrorId = `${baseId}-timezone-error`;
  const notesInputId = `${baseId}-notes`;
  const notesHintId = `${baseId}-notes-hint`;
  const notesErrorId = `${baseId}-notes-error`;
  const errorBannerId = `${baseId}-error-banner`;
  // Separate from errorBannerId: both banners can be on screen at once, and a failed save must
  // move focus to its own message, not to the load problem above it (#1961).
  const loadErrorBannerId = `${baseId}-load-error`;
  const listHeadingId = `${baseId}-list-heading`;
  const submitButtonId = `${baseId}-submit`;
  // Per-reminder controls, so focus can go back to the control a person came from (#1961).
  const editButtonId = (id) => `${baseId}-edit-${id}`;
  const deleteButtonId = (id) => `${baseId}-delete-${id}`;
  const cancelDeleteButtonId = (id) => `${baseId}-cancel-delete-${id}`;

  const [loadState, setLoadState] = useState(() =>
    loadAppointmentReminders(storage, serviceId)
  );
  const [form, setForm] = useState(() => EMPTY_FORM());
  const [editingId, setEditingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formErrors, setFormErrors] = useState([]);
  const [storageError, setStorageError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const focusTargetRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onStorage = (event) => {
      if (event.key === null || event.key === APPOINTMENT_REMINDER_STORAGE_KEY) {
        setLoadState(loadAppointmentReminders(storage, serviceId));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [serviceId, storage]);

  useEffect(() => {
    if (!focusTargetRef.current) return;
    const el = document.getElementById(focusTargetRef.current);
    el?.focus();
    focusTargetRef.current = null;
  });

  const timezoneChoices = useMemo(
    () => getTimezoneChoices(form.timezone),
    [form.timezone]
  );

  const reminders = loadState.ok ? loadState.reminders : [];

  const reloadReminders = () => {
    const fresh = loadAppointmentReminders(storage, serviceId);
    setLoadState(fresh);
    if (fresh.ok) {
      setStorageError('');
      setStatusMessage('Loaded saved reminders from this browser.');
    }
  };

  const handleClearUnreadable = () => {
    const cleared = clearUnreadableReminderStorage(storage);
    if (!cleared.ok) {
      setStorageError(cleared.error);
      return;
    }
    setLoadState({ ok: true, problem: null, reminders: [], skipped: 0 });
    setStorageError('');
    setStatusMessage('Cleared unreadable reminder data in this browser.');
  };

  const handleFieldChange = (field) => (event) => {
    const { value } = event.target;
    setForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleCopyChecklistToNotes = () => {
    const cleanItems = (checklistItems || [])
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean);
    if (cleanItems.length === 0) return;

    const checklistSummary = cleanItems.map((item) => `- ${item}`).join('\n');
    const nextNotes = form.notes.trim()
      ? `${form.notes.trim()}\n${checklistSummary}`
      : checklistSummary;

    setForm((prev) => ({
      ...prev,
      notes: nextNotes.slice(0, MAX_REMINDER_NOTES_LENGTH),
    }));
    setStatusMessage('Copied checklist items into preparation notes.');
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (disabled) return;

    setStorageError('');
    setFormErrors([]);
    setFieldErrors({});

    const payload = {
      serviceId,
      serviceName: serviceName || serviceId,
      date: form.date,
      time: form.time,
      timezone: form.timezone,
      notes: form.notes,
    };
    const options = today ? { today } : {};

    const result = editingId
      ? updateAppointmentReminder(editingId, payload, storage, options)
      : createAppointmentReminder(payload, storage, options);

    if (!result.ok) {
      if (result.problem === 'validation') {
        setFieldErrors(result.fieldErrors || {});
        setFormErrors(result.errors || []);
        focusTargetRef.current = errorBannerId;
      } else {
        setStorageError(result.errors?.[0] || 'Could not save reminder in browser storage.');
        focusTargetRef.current = errorBannerId;
      }
      return;
    }

    setLoadState({
      ok: true,
      problem: null,
      reminders: result.reminders,
      skipped: 0,
    });
    const display = formatReminderDisplay(result.reminder, options);
    setStatusMessage(
      editingId
        ? `Reminder updated for ${display.dateLabel}.`
        : `Reminder saved locally for ${display.dateLabel}.`
    );
    setEditingId(null);
    setConfirmDeleteId(null);
    setForm(EMPTY_FORM());
  };

  const handleStartEdit = (reminder) => {
    setEditingId(reminder.id);
    setConfirmDeleteId(null);
    setFieldErrors({});
    setFormErrors([]);
    setStorageError('');
    setForm({
      date: reminder.date,
      time: reminder.time || '',
      timezone: reminder.timezone || getLocalTimeZone(),
      notes: reminder.notes || '',
    });
    setStatusMessage(`Editing reminder for ${formatReminderDisplay(reminder, today ? { today } : {}).dateLabel}.`);
    focusTargetRef.current = dateInputId;
  };

  const handleCancelEdit = () => {
    // The Cancel edit button disappears, so focus goes back to the reminder's Edit button (#1961).
    focusTargetRef.current = editingId && reminders.some((r) => r.id === editingId)
      ? editButtonId(editingId)
      : submitButtonId;
    setEditingId(null);
    setFieldErrors({});
    setFormErrors([]);
    setForm(EMPTY_FORM());
    setStatusMessage('Edit cancelled.');
  };

  const handleAskDelete = (reminder) => {
    setConfirmDeleteId(reminder.id);
    // The Delete button is replaced by the confirmation; focus the safe choice, Cancel (#1961).
    focusTargetRef.current = cancelDeleteButtonId(reminder.id);
    setStatusMessage(
      `Delete the reminder on ${formatReminderDisplay(reminder, today ? { today } : {}).dateLabel}? Choose Yes, delete or Cancel.`
    );
  };

  const handleCancelDelete = (reminder) => {
    setConfirmDeleteId(null);
    focusTargetRef.current = deleteButtonId(reminder.id);
    setStatusMessage('Delete cancelled. The reminder is kept.');
  };

  const handleConfirmDelete = (id) => {
    if (disabled) return;
    setStorageError('');
    const result = deleteAppointmentReminder(id, storage, serviceId);
    if (!result.ok) {
      setStorageError(result.errors?.[0] || 'Could not delete reminder from browser storage.');
      focusTargetRef.current = errorBannerId;
      return;
    }
    setLoadState({
      ok: true,
      problem: null,
      reminders: result.reminders,
      skipped: 0,
    });
    if (editingId === id) {
      setEditingId(null);
      setForm(EMPTY_FORM());
    }
    setConfirmDeleteId(null);
    setStatusMessage('Reminder deleted from this browser.');
    // The reminder and its buttons are gone: focus the list heading rather than the top of the page.
    focusTargetRef.current = listHeadingId;
  };

  const dateDescribedBy = [dateHintId, fieldErrors.date ? dateErrorId : null]
    .filter(Boolean)
    .join(' ');
  const timeDescribedBy = [timeHintId, fieldErrors.time ? timeErrorId : null]
    .filter(Boolean)
    .join(' ');
  const notesDescribedBy = [notesHintId, fieldErrors.notes ? notesErrorId : null]
    .filter(Boolean)
    .join(' ');

  return (
    <section
      aria-labelledby={headingId}
      style={{
        marginTop: '1.25rem',
        padding: '1.15rem',
        borderRadius: '0.85rem',
        border: '1px solid var(--border-main, rgba(148, 163, 184, 0.35))',
        background: 'var(--glass-bg, rgba(15, 23, 42, 0.03))',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          marginBottom: '0.35rem',
        }}
      >
        <CalendarClock size={18} aria-hidden="true" color="var(--accent-main, #0284c7)" />
        <h3 id={headingId} style={{ margin: 0, fontSize: '1.05rem' }}>
          Appointment preparation reminder
        </h3>
      </div>

      <p
        style={{
          margin: '0 0 0.85rem',
          fontSize: '0.85rem',
          color: 'var(--text-secondary, #475569)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.4rem',
        }}
      >
        <BellOff size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: '0.15rem' }} />
        <span>
          {STORAGE_DISCLOSURE} Clearing browser site data removes saved reminders.
        </span>
      </p>

      {disabled && (
        <p style={{ margin: '0 0 0.85rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
          Reminder saving is disabled in draft preview.
        </p>
      )}

      {!loadState.ok && (
        <div
          id={loadErrorBannerId}
          role="alert"
          tabIndex={-1}
          style={{
            padding: '0.75rem 0.9rem',
            marginBottom: '0.9rem',
            borderRadius: '0.6rem',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            background: 'rgba(239, 68, 68, 0.08)',
            fontSize: '0.86rem',
          }}
        >
          <p style={{ margin: '0 0 0.5rem' }}>{loadState.error}</p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={reloadReminders}>
              Retry loading
            </button>
            {loadState.problem === 'unreadable' && (
              <button type="button" className="btn btn-secondary" onClick={handleClearUnreadable}>
                Clear unreadable data
              </button>
            )}
          </div>
        </div>
      )}

      {(formErrors.length > 0 || storageError) && (
        <div
          id={errorBannerId}
          role="alert"
          tabIndex={-1}
          style={{
            padding: '0.75rem 0.9rem',
            marginBottom: '0.9rem',
            borderRadius: '0.6rem',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            background: 'rgba(239, 68, 68, 0.08)',
            fontSize: '0.86rem',
          }}
        >
          {storageError && <p style={{ margin: 0 }}>{storageError}</p>}
          {formErrors.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: '1.15rem' }}>
              {formErrors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '0.85rem' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '0.75rem',
          }}
        >
          <div>
            <label htmlFor={dateInputId} style={labelStyle}>
              Appointment date (required)
            </label>
            <input
              id={dateInputId}
              name="appointmentDate"
              type="date"
              required
              disabled={disabled}
              value={form.date}
              onChange={handleFieldChange('date')}
              aria-invalid={Boolean(fieldErrors.date)}
              aria-describedby={dateDescribedBy}
              style={fieldStyle}
            />
            <span id={dateHintId} style={hintStyle}>
              Format: YYYY-MM-DD (today or later)
            </span>
            {fieldErrors.date && (
              <span id={dateErrorId} style={{ ...hintStyle, color: '#dc2626', fontWeight: 600 }}>
                {fieldErrors.date}
              </span>
            )}
          </div>

          <div>
            <label htmlFor={timeInputId} style={labelStyle}>
              Appointment time (optional)
            </label>
            <input
              id={timeInputId}
              name="appointmentTime"
              type="time"
              disabled={disabled}
              value={form.time}
              onChange={handleFieldChange('time')}
              aria-invalid={Boolean(fieldErrors.time)}
              aria-describedby={timeDescribedBy}
              style={fieldStyle}
            />
            <span id={timeHintId} style={hintStyle}>
              Leave blank if you only have a date
            </span>
            {fieldErrors.time && (
              <span id={timeErrorId} style={{ ...hintStyle, color: '#dc2626', fontWeight: 600 }}>
                {fieldErrors.time}
              </span>
            )}
          </div>

          <div>
            <label htmlFor={tzSelectId} style={labelStyle}>
              Timezone
            </label>
            <select
              id={tzSelectId}
              name="appointmentTimezone"
              disabled={disabled}
              value={form.timezone}
              onChange={handleFieldChange('timezone')}
              aria-invalid={Boolean(fieldErrors.timezone)}
              aria-describedby={fieldErrors.timezone ? tzErrorId : undefined}
              style={fieldStyle}
            >
              {timezoneChoices.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
            {fieldErrors.timezone && (
              <span id={tzErrorId} style={{ ...hintStyle, color: '#dc2626', fontWeight: 600 }}>
                {fieldErrors.timezone}
              </span>
            )}
          </div>
        </div>

        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.5rem',
              marginBottom: '0.3rem',
            }}
          >
            <label htmlFor={notesInputId} style={{ ...labelStyle, marginBottom: 0 }}>
              Preparation notes (optional)
            </label>
            {checklistItems.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={disabled}
                onClick={handleCopyChecklistToNotes}
                style={{ fontSize: '0.78rem', padding: '0.25rem 0.6rem' }}
              >
                Include checklist items
              </button>
            )}
          </div>
          <textarea
            id={notesInputId}
            name="preparationNotes"
            rows={3}
            disabled={disabled}
            maxLength={MAX_REMINDER_NOTES_LENGTH}
            value={form.notes}
            onChange={handleFieldChange('notes')}
            placeholder="e.g., Carry originals, 2 self-attested copies, reach counter 15 minutes early"
            aria-invalid={Boolean(fieldErrors.notes)}
            aria-describedby={notesDescribedBy}
            style={{ ...fieldStyle, resize: 'vertical' }}
          />
          <span id={notesHintId} style={hintStyle}>
            Avoid entering ID numbers or passwords. {form.notes.length}/{MAX_REMINDER_NOTES_LENGTH} characters.
          </span>
          {fieldErrors.notes && (
            <span id={notesErrorId} style={{ ...hintStyle, color: '#dc2626', fontWeight: 600 }}>
              {fieldErrors.notes}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            id={submitButtonId}
            type="submit"
            className="btn btn-primary"
            disabled={disabled}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
          >
            <Plus size={15} aria-hidden="true" />
            {editingId ? 'Save changes' : 'Save reminder'}
          </button>

          {editingId && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={disabled}
              onClick={handleCancelEdit}
            >
              Cancel edit
            </button>
          )}
        </div>
      </form>

      <p
        role="status"
        aria-live="polite"
        style={{
          margin: '0.75rem 0 0',
          minHeight: '1.2em',
          fontSize: '0.84rem',
          color: 'var(--text-secondary, #475569)',
        }}
      >
        {statusMessage}
      </p>

      <div style={{ marginTop: '0.85rem' }}>
        <h4 id={listHeadingId} tabIndex={-1} style={{ margin: '0 0 0.5rem', fontSize: '0.92rem' }}>
          Saved local reminders for {serviceName || 'this service'} ({reminders.length})
        </h4>
        {reminders.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary, #475569)' }}>
            No appointment reminders saved on this device for this service yet.
          </p>
        ) : (
          <ul
            aria-label={`Saved reminders for ${serviceName || 'this service'}`}
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'grid',
              gap: '0.65rem',
            }}
          >
            {reminders.map((reminder) => {
              const display = formatReminderDisplay(
                reminder,
                today ? { today } : undefined
              );
              const isConfirmingDelete = confirmDeleteId === reminder.id;

              return (
                <li
                  key={reminder.id}
                  style={{
                    padding: '0.75rem 0.9rem',
                    borderRadius: '0.65rem',
                    border: '1px solid var(--border-main, rgba(148, 163, 184, 0.35))',
                    background: 'var(--bg-surface, rgba(255, 255, 255, 0.04))',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '0.75rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                        <time dateTime={reminder.time ? `${reminder.date}T${reminder.time}` : reminder.date}>
                          {display.dateLabel}
                        </time>
                        {display.timingLabel && (
                          <span
                            style={{
                              marginLeft: '0.5rem',
                              fontSize: '0.78rem',
                              fontWeight: 600,
                              color: 'var(--accent-main, #0284c7)',
                            }}
                          >
                            ({display.timingLabel})
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary, #475569)', marginTop: '0.15rem' }}>
                        {display.timeLabel} · {display.timezoneLabel}
                      </div>
                      {reminder.notes && (
                        <p
                          style={{
                            margin: '0.45rem 0 0',
                            fontSize: '0.86rem',
                            whiteSpace: 'pre-line',
                          }}
                        >
                          {reminder.notes}
                        </p>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <button
                        id={editButtonId(reminder.id)}
                        type="button"
                        className="btn btn-secondary"
                        disabled={disabled}
                        aria-label={`Edit reminder on ${display.dateLabel}`}
                        onClick={() => handleStartEdit(reminder)}
                        style={{
                          fontSize: '0.8rem',
                          padding: '0.3rem 0.65rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                        }}
                      >
                        <Edit2 size={13} aria-hidden="true" />
                        Edit
                      </button>

                      {!isConfirmingDelete ? (
                        <button
                          id={deleteButtonId(reminder.id)}
                          type="button"
                          className="btn btn-secondary"
                          disabled={disabled}
                          aria-label={`Delete reminder on ${display.dateLabel}`}
                          onClick={() => handleAskDelete(reminder)}
                          style={{
                            fontSize: '0.8rem',
                            padding: '0.3rem 0.65rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                          }}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                          Delete
                        </button>
                      ) : (
                        <span style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={disabled}
                            aria-label={`Yes, delete the reminder on ${display.dateLabel}`}
                            onClick={() => handleConfirmDelete(reminder.id)}
                            style={{ fontSize: '0.8rem', padding: '0.3rem 0.65rem' }}
                          >
                            Yes, delete
                          </button>
                          <button
                            id={cancelDeleteButtonId(reminder.id)}
                            type="button"
                            className="btn btn-secondary"
                            disabled={disabled}
                            aria-label={`Cancel deleting the reminder on ${display.dateLabel}`}
                            onClick={() => handleCancelDelete(reminder)}
                            style={{ fontSize: '0.8rem', padding: '0.3rem 0.65rem' }}
                          >
                            Cancel
                          </button>
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
