/**
 * src/pages/CounterAppointmentWorkspace.jsx
 *
 * Citizen appointment booking and cancellation for civic counters (#2844).
 * Pick a counter and date, choose a free slot, get a confirmation code, then cancel or
 * reschedule. Administrators control daily capacity and closed dates. Appointments carry no
 * name or phone number. Records stay on this device in this build.
 */

import { useState } from 'react';
import { useOptionalAuth } from '../context/AuthContext';
import {
  BOOKING_STATUS,
  CounterAppointmentError,
  addDays,
  bookAppointment,
  cancelAppointment,
  capacityForDate,
  dayUsage,
  getSlots,
  listBookings,
  localNow,
  rescheduleAppointment,
  searchCounters,
  setDailyCapacity,
  updateCounter,
} from '../services/counterAppointmentService.js';
import { getDeviceHolderId, loadCounterState, saveCounterState } from '../services/counterAppointmentStorage.js';

const panel = { padding: '1.25rem', marginBottom: '1.25rem' };
const field = { width: '100%', padding: '0.5rem', minHeight: 44 };
const btn = { minHeight: 44 };

const errorText = (err) =>
  err instanceof CounterAppointmentError ? [err.message, ...(err.details || []).filter((d) => d.includes(' '))].join(' ') : 'Something went wrong. Please try again.';

const clock = () => localNow(new Date().toISOString());

export default function CounterAppointmentWorkspace() {
  const auth = useOptionalAuth();
  const isAdmin = auth?.user?.role === 'admin';
  const [holderId] = useState(() => auth?.user?.id || getDeviceHolderId());
  const actor = { actorId: holderId, role: isAdmin ? 'admin' : 'citizen' };

  const [load, setLoad] = useState(() => loadCounterState());
  const [state, setState] = useState(load.state);
  const [query, setQuery] = useState('');
  const [counterId, setCounterId] = useState(load.state.counters[0]?.counterId || null);
  const [date, setDate] = useState(() => clock().date);
  const [slot, setSlot] = useState('');
  const [purpose, setPurpose] = useState('');
  const [message, setMessage] = useState({ kind: '', text: '' });
  const [confirmation, setConfirmation] = useState(null);
  const [moving, setMoving] = useState(null); // { bookingId, date, time }
  const [capacityInput, setCapacityInput] = useState('');
  const [settings, setSettings] = useState(null);

  const now = clock();
  const counters = searchCounters(state, { query });
  const counter = state.counters.find((c) => c.counterId === counterId) || counters[0] || null;
  const slotInfo = counter ? getSlots(state, counter.counterId, date, now) : null;
  const mine = listBookings(state, { actorId: holderId, role: 'citizen' });
  const moveInfo = moving && counter ? getSlots(state, counterOf(state, moving.bookingId), moving.date, now, { ignoreBookingId: moving.bookingId }) : null;

  function counterOf(s, bookingId) {
    return s.bookings.find((b) => b.bookingId === bookingId)?.counterId;
  }

  const persist = (next, okText) => {
    const saved = saveCounterState(next);
    setState(next);
    setMessage(saved.ok ? { kind: 'ok', text: okText } : { kind: 'error', text: saved.error });
  };

  const run = (fn, okText) => {
    try {
      const result = fn();
      persist(result.state, okText);
      return result;
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err) });
      return null;
    }
  };

  const retry = () => {
    const next = loadCounterState();
    setLoad(next);
    setState(next.state);
    setCounterId(next.state.counters[0]?.counterId || null);
    setMessage({ kind: '', text: '' });
  };

  const pickCounter = (id) => {
    setCounterId(id);
    setSlot('');
    setConfirmation(null);
    setSettings(null);
  };

  const onBook = (event) => {
    event.preventDefault();
    if (!slot) {
      setMessage({ kind: 'error', text: 'Choose a time slot first.' });
      return;
    }
    const result = run(() => bookAppointment(state, counter.counterId, { date, time: slot, purpose }, actor, { now: clock() }), 'Appointment confirmed. Keep your confirmation code.');
    if (result) {
      setConfirmation(result.booking);
      setSlot('');
      setPurpose('');
    }
  };

  const onCancel = (booking) => {
    run(() => cancelAppointment(state, booking.bookingId, actor, { now: clock(), reason: 'Cancelled by holder.' }), `Appointment ${booking.code} cancelled. The slot is free again.`);
  };

  const onMove = (event) => {
    event.preventDefault();
    if (!moving.time) {
      setMessage({ kind: 'error', text: 'Choose a new time slot.' });
      return;
    }
    const result = run(() => rescheduleAppointment(state, moving.bookingId, { date: moving.date, time: moving.time }, actor, { now: clock() }), 'Appointment rescheduled. The same confirmation code applies.');
    if (result) setMoving(null);
  };

  const adminDate = date;
  const usage = counter ? dayUsage(state, counter.counterId, adminDate) : null;
  const dayBookings = counter && isAdmin ? listBookings(state, actor, { counterId: counter.counterId, date: adminDate }).filter((b) => b.status === BOOKING_STATUS.CONFIRMED) : [];

  const startSettings = () =>
    setSettings({ dailyCapacity: String(counter.dailyCapacity), capacityPerSlot: String(counter.capacityPerSlot), cancelCutoffHours: String(counter.cancelCutoffHours), note: '' });

  const saveSettings = (event) => {
    event.preventDefault();
    run(
      () =>
        updateCounter(
          state,
          counter.counterId,
          {
            dailyCapacity: Number(settings.dailyCapacity),
            capacityPerSlot: Number(settings.capacityPerSlot),
            cancelCutoffHours: Number(settings.cancelCutoffHours),
            lastVerifiedAt: new Date().toISOString(),
            changeNote: settings.note,
          },
          actor,
          { now: clock() }
        ),
      'Counter settings saved and added to the history.'
    );
  };

  const label = (name, children, id) => (
    <div>
      <label htmlFor={id} style={{ display: 'block', fontWeight: 600 }}>{name}</label>
      {children}
    </div>
  );

  return (
    <main className="section" aria-labelledby="ca-heading">
      <div className="container" style={{ maxWidth: 1120, margin: '0 auto' }}>
        <header className="glass-panel" style={panel}>
          <h1 id="ca-heading" style={{ margin: 0, fontSize: '1.65rem' }}>Book a counter appointment</h1>
          <p style={{ marginTop: '0.4rem', opacity: 0.85 }}>
            Pick a counter, date and time, get a confirmation code, and cancel or reschedule if plans change.
            No name or phone number is needed. Counters shown here are synthetic samples, not real offices.
          </p>
        </header>

        {!load.ok && (
          <div role="alert" className="glass-panel" style={{ ...panel, borderLeft: '4px solid #ef4444' }}>
            <p style={{ margin: 0 }}>{load.error}</p>
            <button type="button" className="btn btn-secondary" style={{ ...btn, marginTop: '0.75rem' }} onClick={retry}>Retry loading</button>
          </div>
        )}

        {message.text && (
          <div role={message.kind === 'error' ? 'alert' : 'status'} aria-live="polite" className="glass-panel" style={{ ...panel, borderLeft: `4px solid ${message.kind === 'error' ? '#ef4444' : '#10b981'}` }}>
            {message.text}
          </div>
        )}

        <section className="glass-panel" style={panel} aria-labelledby="ca-find">
          <h2 id="ca-find" style={{ marginTop: 0, fontSize: '1.1rem' }}>Choose a counter</h2>
          {label('Counter or area name', <input id="ca-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type part of a name" style={field} />, 'ca-q')}
          {counters.length === 0 ? (
            <p role="status" style={{ marginBottom: 0 }}>
              {state.counters.length === 0 ? 'No counters accept appointments yet.' : 'No counter matches this search. Try a shorter name.'}
            </p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: '0.75rem 0 0', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {counters.map((c) => (
                <li key={c.counterId}>
                  <button type="button" className={`btn ${counter?.counterId === c.counterId ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={counter?.counterId === c.counterId} style={btn} onClick={() => pickCounter(c.counterId)}>
                    {c.name} ({c.jurisdiction})
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {counter && (
          <>
            <section className="glass-panel" style={panel} aria-labelledby="ca-book">
              <h2 id="ca-book" style={{ marginTop: 0, fontSize: '1.1rem' }}>Book {counter.name}</h2>
              <p style={{ opacity: 0.85 }}>
                Slots are {counter.slotMinutes} minutes, {counter.open} to {counter.close}, bookable up to {counter.bookingWindowDays} days ahead.
                Changes are allowed until {counter.cancelCutoffHours} hour(s) before the visit. Source: {counter.source.name}.
              </p>
              <form onSubmit={onBook} style={{ display: 'grid', gap: '0.75rem' }}>
                {label('Date', <input id="ca-date" type="date" value={date} min={now.date} max={addDays(now.date, counter.bookingWindowDays)} onChange={(e) => { setDate(e.target.value); setSlot(''); }} style={field} />, 'ca-date')}
                {slotInfo.problem ? (
                  <p role="status">{slotInfo.problem} Choose another date.</p>
                ) : (
                  <fieldset style={{ border: '1px solid rgba(148,163,184,0.3)', padding: '0.5rem' }}>
                    <legend>Available times ({slotInfo.dayRemaining} left today for this counter)</legend>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      {slotInfo.slots.map((s) => (
                        <button
                          key={s.time}
                          type="button"
                          className={`btn ${slot === s.time ? 'btn-primary' : 'btn-secondary'}`}
                          aria-pressed={slot === s.time}
                          disabled={!s.available}
                          style={btn}
                          onClick={() => setSlot(s.time)}
                        >
                          {s.time} {s.available ? `(${s.remaining} left)` : s.past ? '(passed)' : '(full)'}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
                {label('What is the visit for?', <input id="ca-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={80} required placeholder="For example: income certificate" style={field} />, 'ca-purpose')}
                <div><button type="submit" className="btn btn-primary" style={btn}>Confirm appointment</button></div>
              </form>
              {confirmation && (
                <div role="status" className="glass-panel" style={{ marginTop: '1rem', padding: '1rem', borderLeft: '4px solid #10b981' }}>
                  <h3 style={{ marginTop: 0 }}>Confirmed: {confirmation.code}</h3>
                  <p style={{ marginBottom: 0 }}>{counter.name}, {confirmation.date} at {confirmation.time}. Purpose: {confirmation.purpose}. Bring this code.</p>
                </div>
              )}
            </section>

            <section className="glass-panel" style={panel} aria-labelledby="ca-mine">
              <h2 id="ca-mine" style={{ marginTop: 0, fontSize: '1.1rem' }}>My appointments</h2>
              {mine.length === 0 ? (
                <p>You have no appointments on this device.</p>
              ) : (
                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                  {mine.map((b) => (
                    <li key={b.bookingId} style={{ padding: '0.75rem 0', borderBottom: '1px solid rgba(148,163,184,0.25)' }}>
                      <strong>{b.code}</strong> - {state.counters.find((c) => c.counterId === b.counterId)?.name}, {b.date} {b.time} ({b.status})
                      {b.status === BOOKING_STATUS.CONFIRMED && (
                        <div style={{ marginTop: '0.5rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <button type="button" className="btn btn-secondary" style={btn} aria-label={`Reschedule ${b.code}`} onClick={() => setMoving({ bookingId: b.bookingId, date: b.date, time: '' })}>Reschedule</button>
                          <button type="button" className="btn btn-secondary" style={btn} aria-label={`Cancel ${b.code}`} onClick={() => onCancel(b)}>Cancel</button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {moving && moveInfo && (
                <form onSubmit={onMove} style={{ display: 'grid', gap: '0.75rem', marginTop: '1rem' }} aria-label="Reschedule appointment">
                  <h3 style={{ margin: 0 }}>Choose a new time</h3>
                  {label('New date', <input id="ca-move-date" type="date" value={moving.date} min={now.date} onChange={(e) => setMoving({ ...moving, date: e.target.value, time: '' })} style={field} />, 'ca-move-date')}
                  {moveInfo.problem ? (
                    <p role="status">{moveInfo.problem} Choose another date.</p>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      {moveInfo.slots.map((s) => (
                        <button key={s.time} type="button" className={`btn ${moving.time === s.time ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={moving.time === s.time} disabled={!s.available} style={btn} onClick={() => setMoving({ ...moving, time: s.time })}>
                          {s.time} {s.available ? `(${s.remaining} left)` : s.past ? '(passed)' : '(full)'}
                        </button>
                      ))}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button type="submit" className="btn btn-primary" style={btn}>Confirm new time</button>
                    <button type="button" className="btn btn-secondary" style={btn} onClick={() => setMoving(null)}>Keep current time</button>
                  </div>
                </form>
              )}
            </section>

            {isAdmin && usage && (
              <section className="glass-panel" style={panel} aria-labelledby="ca-admin">
                <h2 id="ca-admin" style={{ marginTop: 0, fontSize: '1.1rem' }}>Administrator tools for {counter.name}</h2>
                <p>
                  {adminDate}: {usage.booked} booked of {usage.capacity} ({usage.remaining} free).
                  {capacityForDate(counter, adminDate) === 0 && ' No appointments are offered on this date.'}
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => setDailyCapacity(state, counter.counterId, adminDate, Number(capacityInput), actor, { now: clock() }), `Capacity for ${adminDate} saved.`);
                  }}
                  style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'end' }}
                >
                  {label(`Capacity for ${adminDate}`, <input id="ca-cap" type="number" min="0" max="500" required value={capacityInput} onChange={(e) => setCapacityInput(e.target.value)} style={{ ...field, width: 160 }} />, 'ca-cap')}
                  <button type="submit" className="btn btn-primary" style={btn}>Set capacity</button>
                  <button type="button" className="btn btn-secondary" style={btn} onClick={() => run(() => setDailyCapacity(state, counter.counterId, adminDate, null, actor, { now: clock() }), `Capacity override for ${adminDate} cleared.`)}>Clear override</button>
                </form>

                <h3 style={{ fontSize: '1rem' }}>Bookings on {adminDate}</h3>
                {dayBookings.length === 0 ? <p>No confirmed bookings on this date.</p> : (
                  <ul>
                    {dayBookings.map((b) => (
                      <li key={b.bookingId}>
                        {b.time} - {b.code} - {b.purpose}{' '}
                        <button type="button" className="btn btn-secondary" style={{ minHeight: 36 }} aria-label={`Cancel booking ${b.code} as administrator`} onClick={() => run(() => cancelAppointment(state, b.bookingId, actor, { now: clock(), reason: 'Cancelled by administrator.' }), `Booking ${b.code} cancelled.`)}>Cancel</button>
                      </li>
                    ))}
                  </ul>
                )}

                <h3 style={{ fontSize: '1rem' }}>Counter settings</h3>
                {!settings ? (
                  <button type="button" className="btn btn-secondary" style={btn} onClick={startSettings}>Edit settings</button>
                ) : (
                  <form onSubmit={saveSettings} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
                    {label('Default daily capacity', <input id="ca-s-day" type="number" min="1" max="500" value={settings.dailyCapacity} onChange={(e) => setSettings({ ...settings, dailyCapacity: e.target.value })} style={field} />, 'ca-s-day')}
                    {label('Capacity per slot', <input id="ca-s-slot" type="number" min="1" max="20" value={settings.capacityPerSlot} onChange={(e) => setSettings({ ...settings, capacityPerSlot: e.target.value })} style={field} />, 'ca-s-slot')}
                    {label('Change cut-off (hours)', <input id="ca-s-cut" type="number" min="0" max="48" value={settings.cancelCutoffHours} onChange={(e) => setSettings({ ...settings, cancelCutoffHours: e.target.value })} style={field} />, 'ca-s-cut')}
                    {label('Change note', <input id="ca-s-note" maxLength={240} value={settings.note} onChange={(e) => setSettings({ ...settings, note: e.target.value })} style={field} />, 'ca-s-note')}
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button type="submit" className="btn btn-primary" style={btn}>Save settings</button>
                      <button type="button" className="btn btn-secondary" style={btn} onClick={() => setSettings(null)}>Cancel</button>
                    </div>
                  </form>
                )}

                <h3 style={{ fontSize: '1rem' }}>Change history</h3>
                <ol>
                  {counter.history.map((h, i) => (
                    <li key={`${h.at}-${i}`}><time dateTime={h.at}>{h.at.slice(0, 10)}</time> - {h.action}: {h.summary}</li>
                  ))}
                </ol>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
