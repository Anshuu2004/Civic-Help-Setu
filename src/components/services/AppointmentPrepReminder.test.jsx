import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import AppointmentPrepReminder from './AppointmentPrepReminder.jsx';
import { APPOINTMENT_REMINDER_STORAGE_KEY } from '../../services/appointmentPrepReminderService.js';

const makeStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((key) => (data.has(key) ? data.get(key) : null)),
    setItem: vi.fn((key, value) => data.set(key, String(value))),
    removeItem: vi.fn((key) => data.delete(key)),
  };
};

describe('AppointmentPrepReminder markup and states (#1941)', () => {
  const TODAY = '2026-12-02';

  it('renders accessible form labels, polite status region, and local-only storage disclosure', () => {
    const html = renderToStaticMarkup(
      <AppointmentPrepReminder
        serviceId="passport-seva"
        serviceName="Passport Seva"
        checklistItems={['Original Aadhaar Card', '2 self-attested photocopies']}
        storage={makeStorage()}
        today={TODAY}
      />
    );

    expect(html).toContain('Appointment preparation reminder');
    expect(html).toContain('Saved locally in this browser on this device only');
    expect(html).toContain('No notifications are sent and no data is transmitted');
    expect(html).toContain('<label for="');
    expect(html).toContain('Appointment date (required)');
    expect(html).toContain('Appointment time (optional)');
    expect(html).toContain('Timezone');
    expect(html).toContain('Preparation notes (optional)');
    expect(html).toContain('Include checklist items');
    expect(html).toContain('Save reminder');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('No appointment reminders saved on this device for this service yet.');
    expect(html).not.toContain('role="alert"');
  });

  it('renders saved reminders with consistent date, optional time, timezone, notes, and edit/delete controls', () => {
    const saved = JSON.stringify([
      {
        id: 'rem_1',
        serviceId: 'passport-seva',
        serviceName: 'Passport Seva',
        date: '2026-12-20',
        time: '10:30',
        timezone: 'America/New_York',
        notes: 'Carry original Aadhaar & 2 copies',
      },
      {
        id: 'rem_2',
        serviceId: 'passport-seva',
        serviceName: 'Passport Seva',
        date: '2026-12-25',
        time: '',
        timezone: 'Asia/Kolkata',
        notes: '',
      },
      {
        id: 'rem_other',
        serviceId: 'ration-card',
        serviceName: 'Ration Card',
        date: '2026-12-18',
        time: '09:00',
        timezone: 'Asia/Kolkata',
        notes: 'Should not appear for passport-seva',
      },
    ]);

    const html = renderToStaticMarkup(
      <AppointmentPrepReminder
        serviceId="passport-seva"
        serviceName="Passport Seva"
        storage={makeStorage({ [APPOINTMENT_REMINDER_STORAGE_KEY]: saved })}
        today={TODAY}
      />
    );

    expect(html).toContain('Saved local reminders for Passport Seva (2)');
    expect(html).toContain('20 Dec 2026');
    expect(html).toContain('America/New_York');
    expect(html).toContain('Carry original Aadhaar &amp; 2 copies');
    expect(html).toContain('25 Dec 2026');
    expect(html).toContain('No specific time (all day)');
    expect(html).toContain('Asia/Kolkata');
    expect(html).toContain('Edit reminder on');
    expect(html).toContain('Delete reminder on');
    expect(html).not.toContain('Should not appear for passport-seva');
  });

  it('renders an accessible alert and recovery controls when stored reminder data is unreadable', () => {
    const html = renderToStaticMarkup(
      <AppointmentPrepReminder
        serviceId="passport-seva"
        serviceName="Passport Seva"
        storage={makeStorage({ [APPOINTMENT_REMINDER_STORAGE_KEY]: '{broken-json' })}
        today={TODAY}
      />
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('could not be read');
    expect(html).toContain('Retry loading');
    expect(html).toContain('Clear unreadable data');
  });

  it('renders an accessible alert when browser storage is unavailable', () => {
    const html = renderToStaticMarkup(
      <AppointmentPrepReminder
        serviceId="passport-seva"
        serviceName="Passport Seva"
        storage={null}
        today={TODAY}
      />
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('Browser storage is unavailable');
    expect(html).toContain('Retry loading');
  });

  it('disables controls in draft preview mode', () => {
    const html = renderToStaticMarkup(
      <AppointmentPrepReminder
        serviceId="passport-seva"
        serviceName="Passport Seva"
        storage={makeStorage()}
        today={TODAY}
        disabled
      />
    );

    expect(html).toContain('Reminder saving is disabled in draft preview.');
    expect(html).toContain('disabled=""');
  });
});
