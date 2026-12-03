import { describe, it, expect, vi } from 'vitest';
import {
  APPOINTMENT_REMINDER_STORAGE_KEY,
  MAX_REMINDER_NOTES_LENGTH,
  MAX_REMINDERS_PER_BROWSER,
  clearUnreadableReminderStorage,
  createAppointmentReminder,
  deleteAppointmentReminder,
  describeReminderTiming,
  formatReminderDate,
  formatReminderDisplay,
  formatReminderTime,
  getTodayInTimeZone,
  loadAppointmentReminders,
  updateAppointmentReminder,
  validateAppointmentReminderInput,
} from './appointmentPrepReminderService.js';

const makeStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((key) => (data.has(key) ? data.get(key) : null)),
    setItem: vi.fn((key, value) => {
      data.set(key, String(value));
    }),
    removeItem: vi.fn((key) => {
      data.delete(key);
    }),
  };
};

describe('appointmentPrepReminderService (#1941)', () => {
  const TODAY = '2026-12-02';

  describe('date, time, timezone, and notes validation', () => {
    it('rejects empty, malformed, impossible calendar, and past dates', () => {
      const invalidCases = [
        '',
        '   ',
        '12-20-2026',
        '2026/12/20',
        'not-a-date',
        '2026-02-29', // 2026 is not a leap year
        '2026-02-30',
        '2026-04-31',
        '2026-13-01',
        '2026-00-10',
        '1899-12-31',
      ];

      for (const badDate of invalidCases) {
        const res = validateAppointmentReminderInput(
          { serviceId: 'passport', serviceName: 'Passport', date: badDate, timezone: 'Asia/Kolkata' },
          { today: TODAY }
        );
        expect(res.ok, `Expected "${badDate}" to be rejected`).toBe(false);
        expect(res.fieldErrors.date).toBeTruthy();
      }

      const pastRes = validateAppointmentReminderInput(
        { serviceId: 'passport', serviceName: 'Passport', date: '2026-12-01', timezone: 'Asia/Kolkata' },
        { today: TODAY }
      );
      expect(pastRes.ok).toBe(false);
      expect(pastRes.fieldErrors.date).toContain('past');
    });

    it('accepts leap day in leap year and today or future dates', () => {
      const leap = validateAppointmentReminderInput(
        { serviceId: 'passport', serviceName: 'Passport', date: '2028-02-29', timezone: 'Asia/Kolkata' },
        { today: TODAY }
      );
      expect(leap.ok).toBe(true);

      const sameDay = validateAppointmentReminderInput(
        { serviceId: 'passport', serviceName: 'Passport', date: TODAY, timezone: 'Asia/Kolkata' },
        { today: TODAY }
      );
      expect(sameDay.ok).toBe(true);
    });

    it('validates optional 24-hour time and rejects invalid times', () => {
      expect(
        validateAppointmentReminderInput(
          { serviceId: 'passport', date: '2026-12-10', time: '', timezone: 'Asia/Kolkata' },
          { today: TODAY }
        ).ok
      ).toBe(true);

      expect(
        validateAppointmentReminderInput(
          { serviceId: 'passport', date: '2026-12-10', time: '09:45', timezone: 'Asia/Kolkata' },
          { today: TODAY }
        ).ok
      ).toBe(true);

      for (const badTime of ['24:00', '12:60', '9:30', 'abc']) {
        const res = validateAppointmentReminderInput(
          { serviceId: 'passport', date: '2026-12-10', time: badTime, timezone: 'Asia/Kolkata' },
          { today: TODAY }
        );
        expect(res.ok, `Expected "${badTime}" to be rejected`).toBe(false);
        expect(res.fieldErrors.time).toBeTruthy();
      }
    });

    it('rejects invalid timezones and overly long notes, and sanitizes HTML from notes', () => {
      const badTz = validateAppointmentReminderInput(
        { serviceId: 'passport', date: '2026-12-10', timezone: 'Mars/Olympus' },
        { today: TODAY }
      );
      expect(badTz.ok).toBe(false);
      expect(badTz.fieldErrors.timezone).toBeTruthy();

      const tooLong = validateAppointmentReminderInput(
        {
          serviceId: 'passport',
          date: '2026-12-10',
          timezone: 'Asia/Kolkata',
          notes: 'a'.repeat(MAX_REMINDER_NOTES_LENGTH + 1),
        },
        { today: TODAY }
      );
      expect(tooLong.ok).toBe(false);
      expect(tooLong.fieldErrors.notes).toBeTruthy();

      const sanitized = validateAppointmentReminderInput(
        {
          serviceId: 'passport',
          date: '2026-12-10',
          timezone: 'Asia/Kolkata',
          notes: 'Carry <script>alert(1)</script>original Aadhaar',
        },
        { today: TODAY }
      );
      expect(sanitized.ok).toBe(true);
      expect(sanitized.value.notes).toBe('Carry original Aadhaar');
    });
  });

  describe('consistent timezone and date display', () => {
    it('formats calendar date without shifting day across UTC/negative offsets', () => {
      expect(formatReminderDate('2026-12-20', 'en-IN')).toContain('20 Dec 2026');
      expect(formatReminderTime('14:30', 'en-IN').toLowerCase()).toContain('2:30');
    });

    it('computes today in a given IANA timezone without UTC off-by-one drift', () => {
      // 2026-12-02T20:30:00Z is 2026-12-03 in Asia/Kolkata (UTC+5:30) and 2026-12-02 in America/New_York (UTC-5)
      const instant = new Date('2026-12-02T20:30:00Z');
      expect(getTodayInTimeZone('Asia/Kolkata', instant)).toBe('2026-12-03');
      expect(getTodayInTimeZone('America/New_York', instant)).toBe('2026-12-02');
    });

    it('displays explicit all-day and timed reminders with timezone context', () => {
      const allDay = formatReminderDisplay(
        { date: '2026-12-05', time: '', timezone: 'America/New_York' },
        { today: '2026-12-02' }
      );
      expect(allDay.dateLabel).toContain('5 Dec 2026');
      expect(allDay.timeLabel).toContain('No specific time');
      expect(allDay.timezoneLabel).toContain('America/New_York');
      expect(allDay.timingLabel).toBe('In 3 days');

      const timed = formatReminderDisplay(
        { date: '2026-12-03', time: '09:15', timezone: 'Asia/Kolkata' },
        { today: '2026-12-02' }
      );
      expect(timed.timingLabel).toBe('Tomorrow');
      expect(timed.timezoneLabel).toContain('Asia/Kolkata');

      expect(
        describeReminderTiming({ date: '2026-11-30', timezone: 'UTC' }, { today: '2026-12-02' })
      ).toBe('2 days ago');
    });
  });

  describe('CRUD lifecycle (create, read, edit, delete)', () => {
    it('creates, edits, and deletes reminders scoped by service without touching other services', () => {
      const storage = makeStorage();

      const first = createAppointmentReminder(
        {
          serviceId: 'passport',
          serviceName: 'Passport Seva',
          date: '2026-12-15',
          time: '10:30',
          timezone: 'Asia/Kolkata',
          notes: 'Bring 2 photocopies',
        },
        storage,
        { today: TODAY }
      );
      expect(first.ok).toBe(true);
      expect(first.reminders).toHaveLength(1);

      const other = createAppointmentReminder(
        {
          serviceId: 'ration-card',
          serviceName: 'Ration Card',
          date: '2026-12-20',
          time: '',
          timezone: 'Asia/Kolkata',
          notes: 'Verify address proof',
        },
        storage,
        { today: TODAY }
      );
      expect(other.ok).toBe(true);

      const loadedPassport = loadAppointmentReminders(storage, 'passport');
      expect(loadedPassport.ok).toBe(true);
      expect(loadedPassport.reminders).toHaveLength(1);

      const updated = updateAppointmentReminder(
        first.reminder.id,
        {
          serviceId: 'passport',
          serviceName: 'Passport Seva',
          date: '2026-12-18',
          time: '',
          timezone: 'UTC',
          notes: 'Rescheduled slot',
        },
        storage,
        { today: TODAY }
      );
      expect(updated.ok).toBe(true);
      expect(updated.reminder.date).toBe('2026-12-18');
      expect(updated.reminder.time).toBe('');
      expect(updated.reminder.timezone).toBe('UTC');
      expect(updated.reminder.notes).toBe('Rescheduled slot');

      const deleted = deleteAppointmentReminder(first.reminder.id, storage, 'passport');
      expect(deleted.ok).toBe(true);
      expect(deleted.reminders).toHaveLength(0);

      // Other service's reminder stays intact
      const loadedRation = loadAppointmentReminders(storage, 'ration-card');
      expect(loadedRation.reminders).toHaveLength(1);

      // Deleting the last reminder clears the storage key
      const deletedOther = deleteAppointmentReminder(other.reminder.id, storage, 'ration-card');
      expect(deletedOther.ok).toBe(true);
      expect(storage.data.has(APPOINTMENT_REMINDER_STORAGE_KEY)).toBe(false);
    });
  });

  describe('browser storage errors and recovery', () => {
    it('reports unavailable storage without crashing on read, create, edit, and delete', () => {
      expect(loadAppointmentReminders(null, 'passport')).toMatchObject({
        ok: false,
        problem: 'unavailable',
      });

      const throwingReadStorage = {
        getItem: () => {
          throw new Error('SecurityError');
        },
        setItem: vi.fn(),
      };
      expect(loadAppointmentReminders(throwingReadStorage, 'passport')).toMatchObject({
        ok: false,
        problem: 'unavailable',
      });
      expect(
        createAppointmentReminder(
          { serviceId: 'passport', date: '2026-12-15', timezone: 'Asia/Kolkata' },
          throwingReadStorage,
          { today: TODAY }
        )
      ).toMatchObject({ ok: false, problem: 'unavailable' });
    });

    it('preserves corrupted storage data instead of silently overwriting it, and clears only on explicit action', () => {
      const storage = makeStorage({
        [APPOINTMENT_REMINDER_STORAGE_KEY]: '{not-valid-json',
      });

      const loaded = loadAppointmentReminders(storage, 'passport');
      expect(loaded.ok).toBe(false);
      expect(loaded.problem).toBe('unreadable');
      expect(storage.data.get(APPOINTMENT_REMINDER_STORAGE_KEY)).toBe('{not-valid-json');

      const createAttempt = createAppointmentReminder(
        { serviceId: 'passport', date: '2026-12-15', timezone: 'Asia/Kolkata' },
        storage,
        { today: TODAY }
      );
      expect(createAttempt.ok).toBe(false);
      expect(createAttempt.problem).toBe('unreadable');
      expect(storage.data.get(APPOINTMENT_REMINDER_STORAGE_KEY)).toBe('{not-valid-json');

      const cleared = clearUnreadableReminderStorage(storage);
      expect(cleared.ok).toBe(true);
      expect(storage.data.has(APPOINTMENT_REMINDER_STORAGE_KEY)).toBe(false);
    });

    it('reports QuotaExceededError on write without mutating prior stored reminders', () => {
      const existing = JSON.stringify([
        {
          id: 'r1',
          serviceId: 'passport',
          serviceName: 'Passport',
          date: '2026-12-15',
          time: '09:00',
          timezone: 'Asia/Kolkata',
          notes: 'Original',
        },
      ]);
      const storage = {
        getItem: () => existing,
        setItem: vi.fn(() => {
          throw new Error('QuotaExceededError');
        }),
        removeItem: vi.fn(() => {
          throw new Error('QuotaExceededError');
        }),
      };

      const createRes = createAppointmentReminder(
        { serviceId: 'passport', date: '2026-12-18', timezone: 'Asia/Kolkata' },
        storage,
        { today: TODAY }
      );
      expect(createRes.ok).toBe(false);
      expect(createRes.problem).toBe('write_failed');

      const updateRes = updateAppointmentReminder(
        'r1',
        { serviceId: 'passport', date: '2026-12-19', timezone: 'Asia/Kolkata' },
        storage,
        { today: TODAY }
      );
      expect(updateRes.ok).toBe(false);
      expect(updateRes.problem).toBe('write_failed');

      const deleteRes = deleteAppointmentReminder('r1', storage, 'passport');
      expect(deleteRes.ok).toBe(false);
      expect(deleteRes.problem).toBe('write_failed');
    });

    it('rejects exceeding maximum reminders per browser', () => {
      const fullList = Array.from({ length: MAX_REMINDERS_PER_BROWSER }, (_, idx) => ({
        id: `r_${idx}`,
        serviceId: 'passport',
        serviceName: 'Passport',
        date: '2026-12-20',
        time: '',
        timezone: 'Asia/Kolkata',
        notes: '',
      }));
      const storage = makeStorage({
        [APPOINTMENT_REMINDER_STORAGE_KEY]: JSON.stringify(fullList),
      });

      const res = createAppointmentReminder(
        { serviceId: 'passport', date: '2026-12-21', timezone: 'Asia/Kolkata' },
        storage,
        { today: TODAY }
      );
      expect(res.ok).toBe(false);
      expect(res.problem).toBe('limit');
    });
  });
});
