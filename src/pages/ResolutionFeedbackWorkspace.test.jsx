// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import ResolutionFeedbackWorkspace from './ResolutionFeedbackWorkspace.jsx';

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
    root.render(<ResolutionFeedbackWorkspace options={options} {...props} />);
  });
}

const text = () => container.textContent;
const $ = (sel) => container.querySelector(sel);
const byText = (tag, label) => [...container.querySelectorAll(tag)].find((el) => el.textContent.includes(label));

async function click(el) {
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
}

async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}

async function actAs(key) {
  await type($('#rfw-identity'), key);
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

describe('ResolutionFeedbackWorkspace', () => {
  it('shows a labelled identity selector and the demo notice', async () => {
    await mount();
    expect(text()).toContain('Service feedback after resolution');
    expect(text()).toContain('Demo workspace');
    expect($('label[for="rfw-identity"]')).not.toBeNull();
  });

  it('lists only the citizen own cases with official status and survey state kept separate', async () => {
    await mount();
    expect(text()).toContain('SYN-1001');
    expect(text()).not.toContain('SYN-1002');
    expect(text()).toContain('Resolved (official, set by staff)');
    expect(text()).toContain('Survey available');
  });

  it('opens the survey form for a resolved case with labelled fields', async () => {
    await mount();
    await click(byText('button', 'SYN-1001'));
    expect($('fieldset legend').textContent).toContain('satisfied');
    expect($('label[for="rfw-comment"]')).not.toBeNull();
    expect(text()).toContain('optional and can be sent once');
  });

  it('shows field errors when submitting an empty survey and does not submit', async () => {
    await mount();
    await click(byText('button', 'SYN-1001'));
    await click(byText('button', 'Submit feedback'));
    expect(text()).toContain('Check the highlighted answers');
    expect(text()).toContain('Choose an overall rating');
    expect(text()).toContain('Tell us whether the issue was fixed');
    expect(text()).toContain('Survey available');
  });

  it('submits once, then shows the submitted state and no form', async () => {
    await mount();
    await click(byText('button', 'SYN-1001'));
    await click($('input[name="rating"][value="5"]'));
    await click($('input[name="issueFixed"][value="yes"]'));
    await click(byText('button', 'Submit feedback'));
    expect(text()).toContain('Your feedback was submitted');
    expect(text()).toContain('already submitted feedback');
    expect(byText('button', 'Submit feedback')).toBeUndefined();
  });

  it('shows a sensitive-content error from the comment field', async () => {
    await mount();
    await click(byText('button', 'SYN-1001'));
    await click($('input[name="rating"][value="3"]'));
    await click($('input[name="issueFixed"][value="no"]'));
    await type($('#rfw-comment'), 'write to me at a@b.co');
    await click(byText('button', 'Submit feedback'));
    expect(text()).toContain('Remove phone numbers, emails');
    expect($('#rfw-comment').getAttribute('aria-invalid')).toBe('true');
  });

  it('saves a draft that is labelled as not submitted and restores it on reselect', async () => {
    await mount();
    await click(byText('button', 'SYN-1001'));
    await click($('input[name="rating"][value="2"]'));
    await click(byText('button', 'Save draft'));
    expect(text()).toContain('It is not submitted yet');
    expect(text()).toContain('Draft saved (not submitted)');
    await click(byText('button', 'SYN-1001'));
    expect($('input[name="rating"][value="2"]').checked).toBe(true);
  });

  it('lets a citizen skip the survey', async () => {
    await mount();
    await click(byText('button', 'SYN-1001'));
    await click(byText('button', 'Skip survey'));
    expect(text()).toContain('You skipped this survey');
    expect(text()).toContain('Skipped');
  });

  it('says the window has closed for an old case', async () => {
    await mount({ initialIdentity: 'citizen-e' });
    await click(byText('button', 'SYN-1005'));
    expect(text()).toContain('survey window for SYN-1005 has closed');
  });

  it('explains that an open case has no survey yet', async () => {
    await mount({ initialIdentity: 'citizen-d' });
    await click(byText('button', 'SYN-1004'));
    expect(text()).toContain('survey opens after staff mark it resolved');
  });

  it('lets staff resolve a case and then the owner sees the survey', async () => {
    await mount({ initialIdentity: 'officer' });
    await click(byText('button', 'Mark SYN-1004 resolved'));
    expect(text()).toContain('Case SYN-1004 marked resolved');
    await actAs('citizen-d');
    await click(byText('button', 'SYN-1004'));
    expect(byText('button', 'Submit feedback')).toBeDefined();
  });

  it('does not show results, settings or the audit log to citizens or case officers', async () => {
    await mount();
    expect(text()).not.toContain('Combined results');
    expect(text()).not.toContain('Audit log');
    await actAs('officer');
    expect(text()).not.toContain('Combined results');
    expect(text()).not.toContain('Survey settings');
  });

  it('shows reviewers combined results and the audit log but not settings', async () => {
    await mount({ initialIdentity: 'reviewer' });
    expect(text()).toContain('Combined results');
    expect(text()).toContain('Audit log');
    expect(text()).not.toContain('Survey settings');
    expect(text()).toContain('Fewer than 3 responses');
  });

  it('shows admins the settings, validates them and records the change', async () => {
    await mount({ initialIdentity: 'admin' });
    expect(text()).toContain('Survey settings');
    const input = $('#rfw-minGroupSize');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    await act(async () => { setter.call(input, '0'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await click(byText('button', 'Save settings'));
    expect(text()).toContain('Must be a whole number from 1 to 50');
    await act(async () => { setter.call(input, '2'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await click(byText('button', 'Save settings'));
    expect(text()).toContain('Survey settings saved');
    expect(text()).toContain('config_changed');
    expect(text()).toContain('minGroupSize: 3 -> 2');
  });

  it('shows an error state with a retry button when storage fails', async () => {
    options = { storage: { getItem: () => null, setItem: () => { throw new Error('full'); } }, now: NOW };
    await mount();
    expect(text()).toContain('Could not save data');
    expect(byText('button', 'Retry')).toBeDefined();
  });
});
