import { describe, it, expect } from 'vitest';
import {
  CORRECTION_STATUS,
  OfficeHoursError,
  addHoliday,
  closureReason,
  createOffice,
  createSampleOfficeHoursState,
  dayKeyOf,
  freshnessOf,
  getOfficeStatus,
  isValidDate,
  migrateOfficeHoursState,
  nthWeekdayOfMonth,
  removeHoliday,
  resolveCorrection,
  searchOffices,
  submitCorrection,
  toPublicOffice,
  updateOffice,
  upcomingHolidays,
  validateOfficeInput,
} from './officeServiceHoursService.js';

const NOW = '2026-12-09T10:00:00.000Z';
const admin = { actorId: 'admin-1', role: 'admin' };
const citizen = { actorId: 'cit-1', role: 'citizen' };

const weekday = { open: '10:00', close: '17:00' };
const validInput = (over = {}) => ({
  name: 'Test Ward Office',
  jurisdiction: 'Test City',
  weeklyHours: { mon: weekday, tue: weekday, wed: weekday, thu: weekday, fri: weekday, sat: null, sun: null },
  counters: [{ name: 'Certificates', open: '10:30', close: '15:30' }],
  holidays: [{ date: '2026-12-25', label: 'Sample closure', scope: 'national' }],
  source: { name: 'Synthetic test notice', kind: 'official_notice', url: 'https://example.org/notice' },
  lastVerifiedAt: '2026-12-01T09:00:00.000Z',
  ...over,
});

const expectCode = (fn, code) => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(OfficeHoursError);
    expect(err.code).toBe(code);
    return err;
  }
  throw new Error(`expected ${code}`);
};

describe('date helpers', () => {
  it('validates real calendar dates only', () => {
    expect(isValidDate('2026-12-09')).toBe(true);
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('09-12-2026')).toBe(false);
    expect(isValidDate(null)).toBe(false);
  });

  it('finds the weekday and the occurrence in the month', () => {
    expect(dayKeyOf('2026-12-09')).toBe('wed');
    expect(dayKeyOf('2026-12-13')).toBe('sun');
    expect(nthWeekdayOfMonth('2026-12-12')).toBe(2); // second Saturday
    expect(nthWeekdayOfMonth('2026-12-05')).toBe(1);
  });
});

describe('validateOfficeInput', () => {
  it('accepts a complete record and normalises it', () => {
    const r = validateOfficeInput(validInput(), { now: NOW });
    expect(r.ok).toBe(true);
    expect(r.value.counters[0].counterId).toBe('ctr-certificates');
    expect(r.value.weeklyHours.sat).toBeNull();
  });

  it('reports every problem with a useful message', () => {
    const r = validateOfficeInput(
      validInput({
        name: 'ab',
        jurisdiction: '',
        weeklyHours: { mon: { open: '17:00', close: '10:00' }, tue: { open: '9am', close: '5pm' } },
        counters: [{ name: 'A', open: '10:00', close: '11:00' }],
        holidays: [{ date: '2026-02-31', label: 'Bad' }],
        source: { name: '', kind: 'blog' },
        lastVerifiedAt: 'yesterday',
      }),
      { now: NOW }
    );
    expect(r.ok).toBe(false);
    const text = r.errors.join(' | ');
    expect(text).toContain('Office name');
    expect(text).toContain('Jurisdiction is required');
    expect(text).toContain('closing time must be after');
    expect(text).toContain('must be HH:MM');
    expect(text).toContain('counter');
    expect(text).toContain('real YYYY-MM-DD');
    expect(text).toContain('official source name');
    expect(text).toContain('source.kind');
    expect(text).toContain('lastVerifiedAt');
  });

  it('rejects a future verification time, duplicate counters and duplicate holiday dates', () => {
    const r = validateOfficeInput(
      validInput({
        lastVerifiedAt: '2027-01-01T00:00:00.000Z',
        counters: [
          { name: 'Tax', open: '10:00', close: '12:00' },
          { name: 'tax', open: '10:00', close: '12:00' },
        ],
        holidays: [
          { date: '2026-12-25', label: 'One' },
          { date: '2026-12-25', label: 'Two' },
        ],
      }),
      { now: NOW }
    );
    expect(r.errors.join(' ')).toContain('cannot be in the future');
    expect(r.errors.join(' ')).toContain('Duplicate counter name');
    expect(r.errors.join(' ')).toContain('Duplicate holiday date');
  });

  it('blocks personal data and unsafe links', () => {
    const pii = validateOfficeInput(validInput({ notes: 'call 9876543210 or a@b.co' }), { now: NOW });
    expect(pii.ok).toBe(false);
    expect(pii.errors.join(' ')).toContain('Personal data');
    const link = validateOfficeInput(validInput({ source: { name: 'Notice', kind: 'gazette', url: 'javascript:alert(1)' } }), { now: NOW });
    expect(link.errors.join(' ')).toContain('http or https');
  });

  it('strips markup characters from text', () => {
    const r = validateOfficeInput(validInput({ name: 'Ward <b>Office</b>' }), { now: NOW });
    expect(r.value.name).not.toContain('<');
  });

  it('handles non-object input without throwing', () => {
    expect(validateOfficeInput(null).ok).toBe(false);
    expect(validateOfficeInput('x').ok).toBe(false);
  });
});

describe('createOffice and updateOffice', () => {
  it('creates a record with a history entry and rejects duplicates', () => {
    const { state, office } = createOffice(migrateOfficeHoursState({}), validInput(), admin, { now: NOW });
    expect(office.officeId).toBe('test-city--test-ward-office');
    expect(office.history).toHaveLength(1);
    expect(office.history[0].actorId).toBe('admin-1');
    expectCode(() => createOffice(state, validInput({ name: 'TEST ward office' }), admin, { now: NOW }), 'DUPLICATE');
  });

  it('blocks citizens and anonymous callers from editing', () => {
    expectCode(() => createOffice({}, validInput(), citizen, { now: NOW }), 'FORBIDDEN');
    expectCode(() => createOffice({}, validInput(), null, { now: NOW }), 'FORBIDDEN');
    const { state } = createOffice({}, validInput(), admin, { now: NOW });
    expectCode(() => updateOffice(state, 'test-city--test-ward-office', { notes: 'x' }, citizen, { now: NOW }), 'FORBIDDEN');
    expectCode(() => updateOffice(state, 'test-city--test-ward-office', { notes: 'x' }, { role: 'admin' }, { now: NOW }), 'FORBIDDEN');
  });

  it('returns the full list of validation errors on invalid input', () => {
    const err = expectCode(() => createOffice({}, validInput({ name: '' }), admin, { now: NOW }), 'INVALID_INPUT');
    expect(err.details.length).toBeGreaterThan(0);
  });

  it('records exactly which fields changed and newest history first', () => {
    const { state } = createOffice({}, validInput(), admin, { now: '2026-12-02T00:00:00.000Z' });
    const patch = { weeklyHours: { ...validInput().weeklyHours, sat: { open: '10:00', close: '13:00' } }, changeNote: 'Saturday counter added.' };
    const r = updateOffice(state, 'test-city--test-ward-office', patch, admin, { now: NOW });
    expect(r.changedFields).toEqual(['weeklyHours']);
    expect(r.office.history).toHaveLength(2);
    expect(r.office.history[0]).toMatchObject({ action: 'updated', fields: ['weeklyHours'], summary: 'Saturday counter added.', at: NOW });
    expect(r.office.updatedAt).toBe(NOW);
  });

  it('refuses a no-op update and a rename that collides', () => {
    let { state } = createOffice({}, validInput(), admin, { now: NOW });
    expectCode(() => updateOffice(state, 'test-city--test-ward-office', {}, admin, { now: NOW }), 'NO_CHANGE');
    ({ state } = createOffice(state, validInput({ name: 'Other Office' }), admin, { now: NOW }));
    expectCode(() => updateOffice(state, 'test-city--other-office', { name: 'Test Ward Office' }, admin, { now: NOW }), 'DUPLICATE');
    expectCode(() => updateOffice(state, 'missing', { notes: 'a' }, admin, { now: NOW }), 'NOT_FOUND');
  });

  it('does not mutate the input state', () => {
    const { state } = createOffice({}, validInput(), admin, { now: NOW });
    const before = JSON.stringify(state);
    updateOffice(state, 'test-city--test-ward-office', { notes: 'changed' }, admin, { now: NOW });
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe('holidays', () => {
  const base = () => createOffice({}, validInput(), admin, { now: NOW });

  it('adds, keeps sorted, rejects duplicates, and removes', () => {
    let { state } = base();
    const id = 'test-city--test-ward-office';
    ({ state } = addHoliday(state, id, { date: '2026-12-10', label: 'Early closure', scope: 'local' }, admin, { now: NOW }));
    const office = state.offices[0];
    expect(office.holidays.map((h) => h.date)).toEqual(['2026-12-10', '2026-12-25']);
    expectCode(() => addHoliday(state, id, { date: '2026-12-10', label: 'Again' }, admin, { now: NOW }), 'DUPLICATE');
    expectCode(() => addHoliday(state, id, { date: '2026-13-10', label: 'Bad date' }, admin, { now: NOW }), 'INVALID_INPUT');
    ({ state } = removeHoliday(state, id, '2026-12-10', admin, { now: NOW }));
    expect(state.offices[0].holidays).toHaveLength(1);
    expectCode(() => removeHoliday(state, id, '2030-01-01', admin, { now: NOW }), 'NOT_FOUND');
    expectCode(() => addHoliday(state, id, { date: '2026-12-11', label: 'X1' }, citizen, { now: NOW }), 'FORBIDDEN');
  });
});

describe('status resolution', () => {
  const office = createOffice({}, validInput({ nthClosures: [{ day: 'mon', nth: [2] }] }), admin, { now: NOW }).office;

  it('is open inside hours and closed outside them', () => {
    expect(getOfficeStatus(office, { date: '2026-12-09', time: '11:00' }).state).toBe('open');
    expect(getOfficeStatus(office, { date: '2026-12-09', time: '09:59' }).state).toBe('closed');
    expect(getOfficeStatus(office, { date: '2026-12-09', time: '17:00' }).state).toBe('closed');
  });

  it('is closed on weekly off days and on holidays with the reason', () => {
    const sat = getOfficeStatus(office, { date: '2026-12-12', time: '11:00' });
    expect(sat.state).toBe('closed');
    expect(sat.closure.kind).toBe('weekly_off');
    const xmas = getOfficeStatus(office, { date: '2026-12-25', time: '11:00' });
    expect(xmas.reason).toContain('Sample closure');
    expect(xmas.closure.kind).toBe('holiday');
  });

  it('applies occurrence-based closures', () => {
    expect(closureReason(office, '2026-12-14')?.kind).toBe('weekly_off'); // second Monday
    expect(closureReason(office, '2026-12-07')).toBeNull(); // first Monday
  });

  it('resolves counters individually', () => {
    const early = getOfficeStatus(office, { date: '2026-12-09', time: '10:15' });
    expect(early.counters[0].state).toBe('closed');
    const mid = getOfficeStatus(office, { date: '2026-12-09', time: '11:00' });
    expect(mid.counters[0].state).toBe('open');
  });

  it('marks an unavailable counter closed even in hours', () => {
    const o = createOffice({}, validInput({ counters: [{ name: 'Help desk', open: '10:00', close: '16:00', available: false }] }), admin, { now: NOW }).office;
    expect(getOfficeStatus(o, { date: '2026-12-09', time: '11:00' }).counters[0].state).toBe('closed');
  });

  it('returns unknown for bad input instead of throwing', () => {
    expect(getOfficeStatus(office, { date: 'x', time: '11:00' }).state).toBe('unknown');
    expect(getOfficeStatus(office, { date: '2026-12-09', time: '25:00' }).state).toBe('unknown');
    expect(getOfficeStatus(null, { date: '2026-12-09', time: '11:00' }).state).toBe('unknown');
  });

  it('lists upcoming holidays', () => {
    expect(upcomingHolidays(office, '2026-12-01', 5)).toHaveLength(1);
    expect(upcomingHolidays(office, '2027-01-01', 5)).toHaveLength(0);
  });
});

describe('freshness', () => {
  const office = { lastVerifiedAt: '2026-12-01T00:00:00.000Z' };
  it('flags stale and unreadable verification dates', () => {
    expect(freshnessOf(office, '2026-12-09T00:00:00.000Z')).toEqual({ label: 'fresh', days: 8 });
    expect(freshnessOf(office, '2027-04-01T00:00:00.000Z').label).toBe('stale');
    expect(freshnessOf({ lastVerifiedAt: 'bad' }, NOW).label).toBe('unverified');
  });
});

describe('corrections and moderation', () => {
  const setup = () => createOffice({}, validInput(), admin, { now: NOW });
  const id = 'test-city--test-ward-office';

  it('lets a citizen report without changing the published record', () => {
    const { state } = setup();
    const r = submitCorrection(state, id, { field: 'weekly_hours', message: 'Saturday counter is closed now.' }, { now: NOW, reporterId: 'cit-1' });
    expect(r.correction.status).toBe(CORRECTION_STATUS.PENDING);
    expect(r.state.offices[0]).toEqual(state.offices[0]);
  });

  it('validates the report and blocks duplicates and personal data', () => {
    const { state } = setup();
    expectCode(() => submitCorrection(state, id, { field: 'nope', message: 'short' }, { now: NOW }), 'INVALID_INPUT');
    expectCode(() => submitCorrection(state, id, { field: 'other', message: 'Call me on 9876543210 please' }, { now: NOW }), 'INVALID_INPUT');
    expectCode(() => submitCorrection(state, 'missing', { field: 'other', message: 'A long enough note.' }, { now: NOW }), 'NOT_FOUND');
    const first = submitCorrection(state, id, { field: 'other', message: 'The counter moved upstairs.' }, { now: NOW });
    expectCode(() => submitCorrection(first.state, id, { field: 'other', message: 'the counter moved upstairs.' }, { now: NOW }), 'DUPLICATE');
  });

  it('only an admin resolves, once, and the decision is recorded in history', () => {
    const { state } = setup();
    const { state: s2, correction } = submitCorrection(state, id, { field: 'counter', message: 'Counter hours differ on the notice.' }, { now: NOW });
    expectCode(() => resolveCorrection(s2, correction.correctionId, 'accepted', '', citizen, { now: NOW }), 'FORBIDDEN');
    expectCode(() => resolveCorrection(s2, correction.correctionId, 'maybe', '', admin, { now: NOW }), 'INVALID_INPUT');
    const r = resolveCorrection(s2, correction.correctionId, 'accepted', 'Checked the notice.', admin, { now: NOW });
    expect(r.correction).toMatchObject({ status: 'accepted', resolvedBy: 'admin-1' });
    expect(r.state.offices[0].history[0].action).toBe('correction_accepted');
    expectCode(() => resolveCorrection(r.state, correction.correctionId, 'rejected', '', admin, { now: NOW }), 'CONFLICT');
    expectCode(() => resolveCorrection(r.state, 'nope', 'rejected', '', admin, { now: NOW }), 'NOT_FOUND');
  });
});

describe('state handling', () => {
  it('migrates junk safely', () => {
    expect(migrateOfficeHoursState(null).offices).toEqual([]);
    expect(migrateOfficeHoursState({ offices: 'x' }).offices).toEqual([]);
    expect(migrateOfficeHoursState({ offices: [null, { officeId: 'a' }] }).offices).toEqual([]);
  });

  it('ships clearly synthetic sample records that pass validation and search', () => {
    const state = createSampleOfficeHoursState();
    expect(state.offices.length).toBeGreaterThanOrEqual(2);
    for (const o of state.offices) {
      expect(o.source.kind).toBe('synthetic_fixture');
      expect(validateOfficeInput(o, {}).ok).toBe(true);
    }
    expect(searchOffices(state, { query: 'zonal' })).toHaveLength(1);
    expect(searchOffices(state, { jurisdiction: 'sample city' })).toHaveLength(1);
    expect(searchOffices(state, { query: 'nothing here' })).toHaveLength(0);
  });

  it('public projection keeps history but drops nothing sensitive', () => {
    const o = createSampleOfficeHoursState().offices[0];
    const pub = toPublicOffice(o);
    expect(pub.history[0]).not.toHaveProperty('actorId');
  });
});
