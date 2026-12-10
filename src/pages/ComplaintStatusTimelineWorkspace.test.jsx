// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import ComplaintStatusTimelineWorkspace from './ComplaintStatusTimelineWorkspace.jsx';
import { createDemoTimelineStore } from '../services/complaintStatusTimelineService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let host;
async function mount(props = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<ComplaintStatusTimelineWorkspace {...props} />);
  });
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const setValue = async (el, value) => {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const submit = async (form) => act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await settle(); });
const byText = (sel, text) => Array.from(host.querySelectorAll(sel)).find((e) => e.textContent.includes(text));
async function find(refText) {
  await setValue(host.querySelector('#cst-ref'), refText);
  await submit(host.querySelector('form'));
}

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
  root = null;
});

describe('ComplaintStatusTimelineWorkspace (#2846)', () => {
  it('renders the heading, a labelled reference field and the empty state on the server', () => {
    const html = renderToString(<ComplaintStatusTimelineWorkspace />).replace(/<!-- -->/g, '');
    expect(html).toContain('Complaint status timeline');
    expect(html).toContain('for="cst-ref"');
    expect(html).toContain('No complaint is shown yet');
    expect(html).toContain('DEMO-1001');
  });

  it('shows the timeline, responsible department and handoff history for a referred complaint', async () => {
    await mount();
    await find('demo-1001');
    const t = host.textContent;
    expect(t).toContain('DEMO-1001: In progress');
    expect(t).toContain('With Example Roads Department');
    expect(t).toContain('Step 6');
    expect(t).toContain('Example Water Supply Department referred your complaint to Example Roads Department.');
    expect(host.querySelectorAll('ol > li').length).toBeGreaterThanOrEqual(6);
    expect(host.querySelector('ul[aria-label="Referrals between departments"]').textContent).toContain('The leak is under the road surface');
    expect(host.querySelector('ul[aria-label="Referrals between departments"]').textContent).toContain('for 6 days');
    expect(t).toContain('Official source');
    expect(t).toContain('not a live feed');
  });

  it('shows a clear error with retry for an unknown or malformed reference, then recovers', async () => {
    await mount();
    await find('DEMO-9999');
    expect(host.querySelector('[role="alert"]').textContent).toContain('No complaint was found');
    expect(byText('button', 'Try again')).toBeTruthy();
    await find('x');
    expect(host.querySelector('[role="alert"]').textContent).toContain('6 to 32 letters');
    await find('DEMO-1002');
    expect(host.querySelector('[role="alert"]')).toBe(null);
    expect(host.textContent).toContain('DEMO-1002: Received');
    expect(host.textContent).toContain('has not been referred to another department');
  });

  it('lets a resident reopen a resolved complaint and blocks a short reason', async () => {
    await mount();
    await find('DEMO-1003');
    expect(host.textContent).toContain('DEMO-1003: Resolved');
    await setValue(host.querySelector('#cst-reason'), 'no');
    await submit(host.querySelector('form[aria-label="Reopen complaint"]'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('at least 5 characters');
    await setValue(host.querySelector('#cst-reason'), 'The pothole is back after rain.');
    await submit(host.querySelector('form[aria-label="Reopen complaint"]'));
    expect(host.textContent).toContain('DEMO-1003: Reopened');
    expect(host.textContent).toContain('Your reopen request was recorded.');
    expect(host.textContent).toContain('Your reason: The pothole is back after rain.');
  });

  it('only offers a resident reopen when resolved', async () => {
    await mount();
    await find('DEMO-1002');
    expect(host.querySelector('#cst-reason')).toBe(null);
    expect(host.textContent).toContain('only after it is resolved');
  });

  it('lets the right officer add the next step and refuses another department', async () => {
    await mount({ initialRole: 'officer' });
    await find('DEMO-1002');
    // lookup selects the holding department for the demo officer
    expect(host.querySelector('#cst-dept').value).toBe('dept-sanitation');
    await setValue(host.querySelector('#cst-note'), 'Team scheduled.');
    await submit(host.querySelector('form[aria-label="Add a step"]'));
    expect(host.textContent).toContain('DEMO-1002: Assigned');
    expect(host.textContent).toContain('Step recorded.');
    await setValue(host.querySelector('#cst-dept'), 'dept-water');
    await submit(host.querySelector('form[aria-label="Add a step"]'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('currently holds this complaint');
  });

  it('requires a receiving department and reason for a referral and rejects personal data in notes', async () => {
    await mount({ initialRole: 'officer' });
    await find('DEMO-1002');
    await setValue(host.querySelector('#cst-status'), 'referred');
    await submit(host.querySelector('form[aria-label="Add a step"]'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('receiving department');
    await setValue(host.querySelector('#cst-to'), 'dept-roads');
    await setValue(host.querySelector('#cst-note'), 'Call 9876543210');
    await submit(host.querySelector('form[aria-label="Add a step"]'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('phone number');
    await setValue(host.querySelector('#cst-note'), 'Road surface damage.');
    await submit(host.querySelector('form[aria-label="Add a step"]'));
    expect(host.textContent).toContain('DEMO-1002: Referred to another department');
    expect(host.querySelector('[data-testid="handoffs"]').textContent).toContain('Example Roads Department');
  });

  it('lets a moderator correct an entry but not add steps, and shows it in the change history', async () => {
    await mount({ initialRole: 'moderator' });
    await find('DEMO-1001');
    expect(host.querySelector('form[aria-label="Add a step"]')).toBe(null);
    await setValue(host.querySelector('#cst-cn'), 'Surface cutting is needed to reach the pipe.');
    await submit(host.querySelector('form[aria-label="Correct an entry"]'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('at least 5 characters');
    await setValue(host.querySelector('#cst-cr'), 'Clearer wording');
    await submit(host.querySelector('form[aria-label="Correct an entry"]'));
    expect(host.textContent).toContain('Entry corrected.');
    expect(host.textContent).toContain('moderator: Clearer wording');
    expect(host.textContent).toContain('This entry was corrected.');
  });

  it('uses an injected store and shows the stale-source and no-update warnings', async () => {
    let t = new Date();
    const store = createDemoTimelineStore(() => t);
    t = new Date(t.getTime() + 60 * 86400000);
    await mount({ store });
    await find('DEMO-1002');
    expect(host.textContent).toContain('No update has been recorded');
    expect(host.textContent).toContain('older than 30 days');
  });
});
