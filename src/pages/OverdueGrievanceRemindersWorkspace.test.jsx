// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import OverdueGrievanceRemindersWorkspace from './OverdueGrievanceRemindersWorkspace.jsx';

const NOW = Date.parse('2026-12-09T10:00:00.000Z');

function memoryStorage() {
  const data = {};
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
  };
}

let container;
let root;
let options;

async function mount(props = {}) {
  await act(async () => {
    root.render(<OverdueGrievanceRemindersWorkspace options={options} {...props} />);
  });
}

const text = () => container.textContent;
const $ = (sel) => container.querySelector(sel);
const byText = (tag, label) => [...container.querySelectorAll(tag)].find((el) => el.textContent.includes(label));

async function click(el) {
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
}

async function setValue(el, value) {
  const proto = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement, INPUT: HTMLInputElement }[el.tagName].prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  options = { storage: memoryStorage(), now: NOW };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('OverdueGrievanceRemindersWorkspace', () => {
  it('shows the heading, demo notice and a labelled role selector', async () => {
    await mount();
    expect(text()).toContain('Overdue grievance reminders');
    expect(text()).toContain('no email, SMS or notification is sent');
    expect($('label[for="odr-identity"]')).not.toBeNull();
  });

  it('lists open cases with counts, official status and due state, and hides closed cases', async () => {
    await mount();
    expect(text()).toContain('GRV-3004');
    expect(text()).not.toContain('GRV-3005');
    expect(text()).toContain('Overdue by 10 days');
    expect(text()).toContain('Due in 1 day');
    expect(text()).toContain('Official status: In progress');
    const stats = container.querySelectorAll('.odr-stat b');
    expect([...stats].map((s) => s.textContent)).toEqual(['3', '1', '1']);
  });

  it('filters by due state and department', async () => {
    await mount();
    await setValue($('#odr-due'), 'overdue');
    expect(text()).toContain('GRV-3001');
    expect(text()).not.toContain('GRV-3003');
    await setValue($('#odr-dept'), 'Sanitation (demo)');
    expect(text()).toContain('GRV-3006');
    expect(text()).not.toContain('GRV-3001');
    await setValue($('#odr-due'), 'approaching');
    expect(text()).toContain('No cases match this view');
  });

  it('previews a draft and then records the reminder without changing the case status', async () => {
    await mount();
    await click($('button[aria-label="Prepare reminder for GRV-3004"]'));
    await setValue($('#odr-note'), 'Third chase');
    await click(byText('button', 'Preview reminder'));
    expect(text()).toContain('Draft (not recorded yet)');
    expect(text()).toContain('Third chase');
    expect(text()).toContain('No reminders recorded yet');
    await click(byText('button', 'Record reminder'));
    expect(text()).toContain('Reminder recorded for GRV-3004. The case status was not changed.');
    expect(text()).toContain('Official status: In progress');
    expect(text()).toContain('1 reminder(s) recorded');
    expect(text()).toContain('reminder_recorded');
    expect($('button[aria-label="Prepare reminder for GRV-3004"]').disabled).toBe(true);
  });

  it('shows a field error for a sensitive note and records nothing', async () => {
    await mount();
    await click($('button[aria-label="Prepare reminder for GRV-3001"]'));
    await setValue($('#odr-note'), 'call 98765 43210');
    await click(byText('button', 'Record reminder'));
    expect(text()).toContain('Remove phone numbers, emails');
    expect($('#odr-note').getAttribute('aria-invalid')).toBe('true');
    expect(text()).toContain('No reminders recorded yet');
  });

  it('offers no reminder button for on-track cases', async () => {
    await mount();
    expect($('button[aria-label="Prepare reminder for GRV-3003"]')).toBeNull();
  });

  it('lets a reviewer view but not send', async () => {
    await mount({ initialIdentity: 'reviewer' });
    expect(text()).toContain('cannot record reminders');
    expect($('button[aria-label^="Prepare reminder"]')).toBeNull();
    expect(text()).not.toContain('Reminder settings');
  });

  it('shows a no-access message to a citizen without a retry button', async () => {
    await mount({ initialIdentity: 'citizen' });
    expect(text()).toContain('Your role cannot open this dashboard');
    expect(text()).not.toContain('GRV-3001');
    expect(byText('button', 'Retry')).toBeUndefined();
  });

  it('shows settings to admins only, validates and records a change', async () => {
    await mount({ initialIdentity: 'admin' });
    expect(text()).toContain('Reminder settings');
    await setValue($('#odr-cooldownHours'), '0');
    await click(byText('button', 'Save settings'));
    expect(text()).toContain('Must be a whole number from 1 to 168');
    await setValue($('#odr-cooldownHours'), '12');
    await click(byText('button', 'Save settings'));
    expect(text()).toContain('Reminder settings saved');
    expect(text()).toContain('cooldownHours: 24 -> 12');
  });

  it('changing a response target changes the due state', async () => {
    await mount({ initialIdentity: 'admin' });
    await setValue($('#odr-t-Water-supply'), '30');
    await click(byText('button', 'Save settings'));
    expect(text()).toContain('GRV-3001');
    expect(text()).toContain('On track (10 days left)');
  });

  it('shows an error state with retry when storage fails', async () => {
    options = { storage: { getItem: () => null, setItem: () => { throw new Error('full'); } }, now: NOW };
    await mount();
    expect(text()).toContain('Could not save data');
    expect(byText('button', 'Retry')).toBeDefined();
  });
});
