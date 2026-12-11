// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import AppointmentPrepReminder from './AppointmentPrepReminder.jsx';
import { APPOINTMENT_REMINDER_STORAGE_KEY } from '../../services/appointmentPrepReminderService.js';

// Interaction tests for the reminder (#1961): create, validate, edit, delete, focus, and recovery from
// storage problems. AppointmentPrepReminder.test.jsx covers the static markup.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const TODAY = '2026-12-02';
let root;
let host;

const makeStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((key) => (data.has(key) ? data.get(key) : null)),
    setItem: vi.fn((key, value) => data.set(key, String(value))),
    removeItem: vi.fn((key) => data.delete(key)),
  };
};
const savedReminders = (storage) => JSON.parse(storage.data.get(APPOINTMENT_REMINDER_STORAGE_KEY) || '[]');

const mount = (storage) => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <AppointmentPrepReminder
        serviceId="passport-seva"
        serviceName="Passport Seva"
        checklistItems={['Original Aadhaar Card', '2 self-attested photocopies']}
        storage={storage}
        today={TODAY}
      />
    )
  );
};

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const field = (labelStart) => {
  const label = [...host.querySelectorAll('label')].find((l) => l.textContent.trim().startsWith(labelStart));
  return document.getElementById(label.htmlFor);
};
const button = (text) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
const buttonByLabel = (start) => [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '').startsWith(start));
const status = () => host.querySelector('p[role="status"]').textContent;
const alerts = () => [...host.querySelectorAll('[role="alert"]')];
const items = () => [...host.querySelectorAll('ul[aria-label^="Saved reminders"] > li')];

// Sets a value on a React-controlled field the way a browser does.
const fill = (el, value) =>
  act(() => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
const click = (el) => act(() => el.click());

const createReminder = (date, { time = '', notes = '' } = {}) => {
  fill(field('Appointment date'), date);
  if (time) fill(field('Appointment time'), time);
  if (notes) fill(field('Preparation notes'), notes);
  click(button('Save reminder'));
};

describe('AppointmentPrepReminder interactions (#1961)', () => {
  it('saves a reminder locally and lists it, without claiming to notify', () => {
    const storage = makeStorage();
    mount(storage);
    expect(host.textContent).toContain('No notifications are sent');

    createReminder('2026-12-20', { time: '10:30', notes: 'Carry the original and two copies' });

    expect(items()).toHaveLength(1);
    expect(items()[0].textContent).toContain('Carry the original and two copies');
    expect(status()).toMatch(/^Reminder saved locally for /);
    const [saved] = savedReminders(storage);
    expect(saved).toMatchObject({ serviceId: 'passport-seva', date: '2026-12-20', time: '10:30' });
    // The form is cleared for the next reminder.
    expect(field('Appointment date').value).toBe('');
  });

  it('copies checklist items into the notes', () => {
    mount(makeStorage());
    click(button('Include checklist items'));
    expect(field('Preparation notes').value).toBe('- Original Aadhaar Card\n- 2 self-attested photocopies');
    expect(status()).toBe('Copied checklist items into preparation notes.');
  });

  it('refuses a missing or past date, focuses the error, and saves once it is fixed', () => {
    const storage = makeStorage();
    mount(storage);

    click(button('Save reminder'));
    expect(alerts()).toHaveLength(1);
    expect(document.activeElement).toBe(alerts()[0]);
    expect(field('Appointment date').getAttribute('aria-invalid')).toBe('true');
    expect(storage.setItem).not.toHaveBeenCalled();

    createReminder('2026-11-01');
    expect(alerts()).toHaveLength(1);
    expect(items()).toHaveLength(0);

    createReminder('2026-12-20');
    expect(alerts()).toHaveLength(0);
    expect(items()).toHaveLength(1);
    expect(field('Appointment date').getAttribute('aria-invalid')).toBe('false');
  });

  it('edits a reminder: focus moves to the date, and Save changes updates it in place', () => {
    const storage = makeStorage();
    mount(storage);
    createReminder('2026-12-20', { notes: 'Old note' });

    click(buttonByLabel('Edit reminder on'));
    expect(document.activeElement).toBe(field('Appointment date'));
    expect(field('Preparation notes').value).toBe('Old note');

    fill(field('Preparation notes'), 'New note');
    fill(field('Appointment date'), '2026-12-22');
    click(button('Save changes'));

    expect(items()).toHaveLength(1);
    expect(items()[0].textContent).toContain('New note');
    expect(status()).toMatch(/^Reminder updated for /);
    expect(savedReminders(storage)[0]).toMatchObject({ date: '2026-12-22', notes: 'New note' });
    expect(button('Save reminder')).toBeTruthy();
  });

  it('returns focus to the Edit button when an edit is cancelled', () => {
    mount(makeStorage());
    createReminder('2026-12-20');
    const edit = buttonByLabel('Edit reminder on');
    click(edit);
    click(button('Cancel edit'));
    expect(button('Cancel edit')).toBeUndefined();
    expect(document.activeElement).toBe(buttonByLabel('Edit reminder on'));
    expect(status()).toBe('Edit cancelled.');
  });

  it('asks before deleting, focuses the safe choice, and can be cancelled', () => {
    const storage = makeStorage();
    mount(storage);
    createReminder('2026-12-20');

    click(buttonByLabel('Delete reminder on'));
    const cancel = buttonByLabel('Cancel deleting the reminder on');
    expect(document.activeElement).toBe(cancel);
    expect(buttonByLabel('Yes, delete the reminder on')).toBeTruthy();
    expect(status()).toMatch(/^Delete the reminder on .+\? Choose Yes, delete or Cancel\.$/);

    click(cancel);
    expect(document.activeElement).toBe(buttonByLabel('Delete reminder on'));
    expect(items()).toHaveLength(1);
    expect(savedReminders(storage)).toHaveLength(1);
  });

  it('deletes after confirmation and moves focus to the list heading', () => {
    const storage = makeStorage();
    mount(storage);
    createReminder('2026-12-20');
    createReminder('2026-12-24');
    expect(items()).toHaveLength(2);

    click(buttonByLabel('Delete reminder on'));
    click(buttonByLabel('Yes, delete the reminder on'));

    expect(items()).toHaveLength(1);
    expect(savedReminders(storage)).toHaveLength(1);
    expect(status()).toBe('Reminder deleted from this browser.');
    expect(document.activeElement.tagName).toBe('H4');
    expect(document.activeElement.textContent).toContain('(1)');
  });

  it('shows a storage failure on save, keeps the form, and saves after the problem goes away', () => {
    const storage = makeStorage();
    mount(storage);
    storage.setItem.mockImplementationOnce(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    createReminder('2026-12-20', { notes: 'Keep me' });
    expect(alerts()).toHaveLength(1);
    expect(document.activeElement).toBe(alerts()[0]);
    expect(items()).toHaveLength(0);
    expect(field('Preparation notes').value).toBe('Keep me');

    click(button('Save reminder'));
    expect(alerts()).toHaveLength(0);
    expect(items()).toHaveLength(1);
  });

  it('recovers from unreadable saved data with Clear unreadable data', () => {
    const storage = makeStorage({ [APPOINTMENT_REMINDER_STORAGE_KEY]: '{not json' });
    mount(storage);
    expect(alerts()).toHaveLength(1);

    click(button('Clear unreadable data'));
    expect(alerts()).toHaveLength(0);
    expect(status()).toBe('Cleared unreadable reminder data in this browser.');

    createReminder('2026-12-20');
    expect(items()).toHaveLength(1);
  });

  it('focuses the save error, not the load problem, when both are on screen', () => {
    const storage = makeStorage({ [APPOINTMENT_REMINDER_STORAGE_KEY]: '{not json' });
    mount(storage);
    click(button('Save reminder'));
    const ids = alerts().map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(document.activeElement).toBe(alerts().at(-1));
    expect(document.activeElement.textContent).toMatch(/date/i);
  });
});
