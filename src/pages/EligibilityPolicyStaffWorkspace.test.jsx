// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import EligibilityPolicyStaffWorkspace from './EligibilityPolicyStaffWorkspace.jsx';
import { PolicyClientError, createApiPolicyClient } from '../services/eligibilityPolicyClient.js';
import { createMemoryPolicyStore } from '../services/eligibilityPolicyMemoryStore.js';
import { createEligibilityPoliciesHandler } from '../../api/_lib/handlers/eligibility-policies.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const TODAY = Date.parse('2026-12-10T10:00:00Z');

let root;
let host;

async function flush(rounds = 8) {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function render(props) {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<EligibilityPolicyStaffWorkspace {...props} />));
  await flush();
}

const within = (selector) => host.querySelector(selector);
const all = (scope, selector) => [...(scope || host).querySelectorAll(selector)];
function button(scope, name) {
  const found = all(scope, 'button').find((node) => node.textContent.trim() === name || node.getAttribute('aria-label') === name);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
async function setValue(node, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  await flush(4);
}
async function click(node) {
  await act(async () => node.click());
  await flush();
}
const status = () => within('.epw-announcer').textContent;
const alerts = () => all(host, '[role="alert"]').map((n) => n.textContent).join(' | ');

const unreachable = {
  mode: 'live',
  hasToken: true,
  health: async () => {
    throw new PolicyClientError('network_unavailable', 0);
  },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TODAY });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

// Each test drives the whole page through many steps; give it time on slow machines.
describe('EligibilityPolicyStaffWorkspace', { timeout: 60000 }, () => {
  it('lets an author draft and an approver check sources, approve and publish (demo)', async () => {
    await render({ apiClient: unreachable });
    expect(alerts()).toContain('could not be reached');
    await click(button(host, 'Use demo mode'));
    expect(host.textContent).toContain('Working as rules author for all of India.');
    const policies = within('#epw-policies');
    expect(all(policies, 'h3').map((h) => h.textContent)).toEqual(['PM-KUSUM Component B: stand-alone solar pump', 'PM Vishwakarma: who may register', 'SBM-Urban 2.0: household toilet support']);

    // New draft from the published version, with a later start date.
    await click(button(policies, 'Open: PM Vishwakarma: who may register Version 1'));
    await click(button(policies, 'New draft from this version'));
    expect(status()).toContain('Draft version 2 created.');
    await click(button(within('#epw-policies'), 'Open: PM Vishwakarma: who may register Version 2'));
    const editor = within('#epw-policies textarea.epw-code');
    await setValue(editor, editor.value.replace('"effectiveFrom": "2026-12-07"', '"effectiveFrom": "2027-01-01"'));
    await click(button(within('#epw-policies'), 'Save draft'));
    expect(status()).toContain('Draft saved.');
    await click(button(within('#epw-policies'), 'Run test cases'));
    expect(within('#epw-policies').textContent).toContain('5 of 5 test cases give the expected result.');
    await click(button(within('#epw-policies'), 'Send for review'));
    expect(status()).toContain('Sent for review.');
    expect(all(within('#epw-policies'), 'button').some((b) => b.textContent === 'Send review')).toBe(false);

    // The approver must confirm the source check.
    await setValue(within('#epw-demo-actor'), 'approver');
    expect(host.textContent).toContain('Working as rules approver for all of India.');
    await click(button(within('#epw-policies'), 'Open: PM Vishwakarma: who may register Version 2'));
    const review = within('#epw-policies form.epw-inline-form');
    await setValue(review.querySelector('textarea'), 'Start date and every clause checked.');
    await click(button(review, 'Send review'));
    expect(alerts()).toContain('Confirm that you checked every source before approving.');
    await click(within('#epw-policies form.epw-inline-form input[type="checkbox"]'));
    await click(button(within('#epw-policies form.epw-inline-form'), 'Send review'));
    expect(status()).toContain('Review recorded.');
    await click(button(within('#epw-policies'), 'Publish'));
    expect(status()).toContain('Published.');
    expect(within('#epw-policies').textContent).toContain('Approved (published)');

    // The audit chain verifies.
    expect(within('#epw-audit').textContent).toMatch(/The audit chain checks out for the \d+ entries shown\./);
    await click(button(within('#epw-audit'), 'Delete expired records now'));
    expect(status()).toContain('Deleted 0 requests and 0 notifications.');
  });

  it('lets an officer decide a request; the advice does not decide for them (demo)', async () => {
    await render({ apiClient: unreachable });
    await click(button(host, 'Use demo mode'));
    await setValue(within('#epw-demo-actor'), 'officer_ka');
    const queue = within('#epw-staffCases');
    expect(all(queue, 'li.epw-card')).toHaveLength(2);
    const first = all(queue, 'li.epw-card').find((li) => li.textContent.includes('pm-vishwakarma'));
    expect(first.textContent).toContain('Advice from the rules: Your answers appear to meet the conditions');
    await click(button(first, 'Result'));
    expect(first.textContent).toContain('Your age in completed years41');
    const submit = button(first, 'Record decision');
    expect(submit.disabled).toBe(true);
    await click(first.querySelector('input[value="denied"]'));
    await setValue(first.querySelector('textarea'), 'Trade could not be confirmed by the ward office.');
    await click(button(first, 'Record decision'));
    expect(status()).toContain('Decision recorded.');
    await setValue(within('#epw-case-status'), 'decided');
    expect(within('#epw-staffCases').textContent).toContain('An officer did not approve the request.');
  });

  it('says when the account has no staff role, and when sign-in is needed', async () => {
    const store = createMemoryPolicyStore();
    const handler = createEligibilityPoliciesHandler({
      verifyActor: async (req) => (req.headers.authorization ? { ok: true, actorId: 'user_2PageResident', role: 'citizen', scope: '' } : { ok: false, status: 401, code: 'unauthenticated' }),
      getStore: async () => store,
      rateLimiter: { take: () => ({ allowed: true }) },
      writeLimiter: { take: () => ({ allowed: true }) },
      actorSalt: 'page-test-salt-0123',
    });
    const fetchImpl = async (url, init = {}) => {
      const target = new URL(url, 'http://localhost');
      const res = {
        statusCode: 200,
        setHeader() {},
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(body) {
          this.body = body;
          return this;
        },
      };
      await handler({ method: init.method || 'GET', url: `${target.pathname}${target.search}`, headers: Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v])), body: init.body, query: {} }, res);
      return { ok: res.statusCode < 300, status: res.statusCode, json: async () => res.body };
    };
    await render({ apiClient: createApiPolicyClient({ getToken: async () => 'test-session-token', fetchImpl }) });
    expect(alerts()).toContain('Your account has no role for eligibility rules.');
    expect(within('#epw-policies')).toBeNull();
    act(() => root.unmount());
    host.remove();

    await render({ apiClient: createApiPolicyClient({ fetchImpl }) });
    expect(alerts()).toContain('Sign in to use this part of the service.');
  });

  it('switches the interface language', async () => {
    await render({ apiClient: unreachable });
    await click(button(host, 'Use demo mode'));
    await setValue(within('#epw-staff-language'), 'hi');
    expect(within('h1').textContent).toBe('पात्रता नियम कार्यक्षेत्र');
    expect(within('.epw-page').getAttribute('lang')).toBe('hi');
    expect(host.textContent).toContain('नियम लेखक');
  });
});
