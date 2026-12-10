// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import RoadworkNoticeboard from './RoadworkNoticeboard.jsx';
import { createRoadworkNoticesHandler } from '../../api/_lib/handlers/roadwork-notices.js';
import { InMemoryRoadworkNoticeStore } from '../../api/_lib/roadworkNoticeStore.js';
import { createRateLimiter } from '../../api/_lib/abuseGuard.js';
import { parseSegments } from '../services/roadworkNoticeApi.js';

const NOW = '2026-12-09T06:30:00.000Z';
let authValue = null;
vi.mock('../context/AuthContext', () => ({
  useOptionalAuth: () => authValue,
  useAuth: () => authValue,
}));

let container;
let root;
let handler;
let calls;

// A fetch that runs the real API handler, so the page and the API are tested together.
const makeFetch = () => async (url, init = {}) => {
  calls.push({ url, method: init.method || 'GET' });
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader() {},
      status(c) { this.statusCode = c; return this; },
      json(payload) { resolve({ ok: this.statusCode < 400, status: this.statusCode, json: async () => payload }); return this; },
    };
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    Promise.resolve(handler({ method: init.method || 'GET', url, body: init.body, headers }, res)).catch(reject);
  });
};

const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};
const render = async (props = {}) => {
  await act(async () => {
    root.render(<RoadworkNoticeboard fetchImpl={makeFetch()} {...props} />);
  });
  await flush();
};
const byText = (tag, text) => Array.from(container.querySelectorAll(tag)).find((n) => n.textContent.includes(text));
const type = async (el, value) => {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const submit = async (form, submitter) => {
  await act(async () => {
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter }));
  });
  await flush();
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  authValue = { user: { id: 'cit-ui', role: 'citizen' }, isClerkConfigured: false, getSessionToken: null };
  calls = [];
  const store = new InMemoryRoadworkNoticeStore();
  handler = createRoadworkNoticesHandler({
    getStore: async () => store,
    now: () => NOW,
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    writeLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('parseSegments', () => {
  it('splits road | from | to lines and skips blanks', () => {
    expect(parseSegments('A Road | X | Y\n\n  B Road  \n')).toEqual([{ road: 'A Road', from: 'X', to: 'Y' }, { road: 'B Road', from: '', to: '' }]);
    expect(parseSegments(null)).toEqual([]);
  });
});

describe('RoadworkNoticeboard (#2841)', () => {
  it('shows loading, then current and upcoming notices with dates, roads, diversion, contact and source', async () => {
    await act(async () => {
      root.render(<RoadworkNoticeboard fetchImpl={makeFetch()} />);
    });
    expect(container.textContent).toContain('Loading roadwork notices');
    await flush();
    expect(container.querySelectorAll('.rwn-card')).toHaveLength(3);
    const first = container.querySelector('.rwn-card');
    expect(first.textContent).toContain('Resurfacing on Demo Market Road');
    expect(first.textContent).toContain('2026-11-20 to 2027-01-31');
    expect(first.textContent).toContain('53 day(s) left');
    expect(first.textContent).toContain('Two-wheelers use Demo Lane 3');
    expect(first.textContent).toContain('Demo PWD Division 2');
    expect(first.textContent).toContain('Official source');
    expect(first.textContent).toContain('Change history (1)');
    expect(container.textContent).toContain('synthetic');
  });

  it('filters by ward and search text, and shows the empty state', async () => {
    await render();
    await type(container.querySelector('select'), 'Ward 7 (demo)');
    await flush();
    expect(container.querySelectorAll('.rwn-card')).toHaveLength(1);
    await type(container.querySelector('select'), '');
    await type(container.querySelector('input[type="search"]'), 'zzzz-nothing');
    await act(async () => new Promise((r) => setTimeout(r, 300)));
    await flush();
    expect(container.textContent).toContain('No roadwork notices match these filters');
  });

  it('flags expired notices for review when the filter shows them', async () => {
    await render();
    await type(container.querySelectorAll('select')[1], 'expired');
    await flush();
    const card = container.querySelector('.rwn-card');
    expect(card.textContent).toContain('Ended, awaiting review');
    expect(card.querySelector('[role="note"]').textContent).toContain('passed its end date');
    expect(card.textContent).toContain('ended 24 day(s) ago');
  });

  it('shows an error with Retry and recovers', async () => {
    let fail = true;
    const flaky = async (url, init) => {
      if (fail) throw new TypeError('network down');
      return makeFetch()(url, init);
    };
    await act(async () => root.render(<RoadworkNoticeboard fetchImpl={flaky} />));
    await flush();
    expect(container.querySelector('[role="alert"]').textContent).toContain('Could not reach the server');
    fail = false;
    await act(async () => byText('button', 'Retry').click());
    await flush();
    expect(container.querySelectorAll('.rwn-card')).toHaveLength(3);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows the server message on an API error', async () => {
    const down = async () => ({ ok: false, status: 503, json: async () => ({ error: 'The roadwork noticeboard is unavailable. Try again later.' }) });
    await act(async () => root.render(<RoadworkNoticeboard fetchImpl={down} />));
    await flush();
    expect(container.querySelector('[role="alert"]').textContent).toContain('noticeboard is unavailable');
  });

  it('disables forms for a signed-out visitor and shows no moderator controls', async () => {
    authValue = null;
    await render();
    expect(container.textContent).toContain('Sign in to suggest a notice');
    expect(container.querySelector('form[aria-label="Suggest a roadwork notice"] button[type="submit"]').disabled).toBe(true);
    expect(container.querySelector('.rwn-mod')).toBeNull();
  });

  it('submits a suggestion, shows field errors for bad dates and names the duplicate', async () => {
    await render();
    const form = () => container.querySelector('form[aria-label="Suggest a roadwork notice"]');
    const fill = async (values) => {
      for (const [name, v] of Object.entries(values)) await type(form().querySelector(`[name="${name}"]`), v);
    };
    await fill({
      title: 'Cable laying on Demo Temple Road',
      ward: 'Ward 4 (demo)',
      startDate: '2026-12-30',
      endDate: '2026-12-15',
      segments: 'Demo Temple Road | Demo Gate | Demo Corner',
      diversion: 'Use Demo Lane 5 for both directions.',
      deptName: 'Demo Power Unit',
      deptPhone: '0000 000 0003',
    });
    await submit(form());
    expect(container.querySelector('.rwn-notice-error').textContent).toContain('End date cannot be before the start date');
    await fill({ startDate: '2026-12-15', endDate: '2026-12-30' });
    await submit(form());
    expect(container.querySelector('.rwn-notice').textContent).toContain('A moderator will check');
    expect(form().querySelector('[name="title"]').value).toBe('');
    expect(container.querySelectorAll('.rwn-card')).toHaveLength(3);
    await fill({ title: 'Another resurfacing job', ward: 'Ward 4 (demo)', startDate: '2026-12-20', endDate: '2027-01-05', segments: 'Demo Market Road', diversion: 'Use Demo Lane 3 for traffic.', deptName: 'Demo PWD', deptPhone: '0000 000 0001' });
    await submit(form());
    expect(container.querySelector('.rwn-notice-error').textContent).toContain('Existing notice: Resurfacing on Demo Market Road');
  });

  it('gives a moderator the queue, publish, extend and close controls and refuses without a source', async () => {
    authValue = { user: { id: 'mod-ui', role: 'admin' }, isClerkConfigured: false, getSessionToken: null };
    await makeFetch()('/api/roadwork-notices/notices', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Cable laying on Demo Temple Road', ward: 'Ward 4 (demo)', segments: [{ road: 'Demo Temple Road' }], diversion: 'Use Demo Lane 5 for both directions.',
        startDate: '2026-12-15', endDate: '2026-12-30', department: { name: 'Demo Power Unit', phone: '0000 000 0003' },
      }),
      headers: { 'x-user-role': 'citizen', 'x-user-id': 'c-a' },
    });
    await render();
    const queue = container.querySelector('.rwn-queue');
    expect(queue.textContent).toContain('Suggested notice');
    expect(queue.textContent).toContain('Ended, needs review');
    expect(queue.textContent).toContain('Use Demo Lane 5');

    // publish without a source: the server refuses with a clear message
    const pendingForm = container.querySelector('form[aria-label="Review Cable laying on Demo Temple Road"]');
    await type(pendingForm.querySelector('[name="reason"]'), 'matches the order');
    await submit(pendingForm, byText('button', 'Publish'));
    expect(container.querySelector('.rwn-notice-error').textContent).toContain('official source is required');
    // publish with a source
    const again = () => container.querySelector('form[aria-label="Review Cable laying on Demo Temple Road"]');
    await type(again().querySelector('[name="reason"]'), 'matches the order');
    await type(again().querySelector('[name="sourceName"]'), 'Demo PWD order (synthetic)');
    await submit(again(), byText('button', 'Publish'));
    expect(container.querySelector('.rwn-notice-ok').textContent).toContain('Notice updated');
    expect(container.querySelectorAll('.rwn-card')).toHaveLength(4);

    // close the expired one from the queue
    const expForm = container.querySelector('form[aria-label="Review Drain culvert repair at Demo Park Road"]') || container.querySelector('form[aria-label="Review Footpath tiling on Demo Library Street"]');
    await type(expForm.querySelector('[name="reason"]'), 'work finished, verified on site');
    await submit(expForm, byText('button', 'Close notice'));
    expect(container.querySelector('.rwn-queue').textContent).toContain('Nothing is waiting for review');

    // extend an active notice from its card
    const card = container.querySelector('form[aria-label="Moderator controls for Resurfacing on Demo Market Road"]');
    await type(card.querySelector('[name="endDate"]'), '2027-02-15');
    await type(card.querySelector('[name="reason"]'), 'extended by new order');
    await submit(card, card.querySelector('button[value="correct"]'));
    expect(container.querySelector('.rwn-notice-ok')).not.toBeNull();
    expect(container.textContent).toContain('2026-11-20 to 2027-02-15');
    expect(container.textContent).toContain('changed: endDate');
  });

  it('does not render moderator controls for a citizen or call moderation endpoints', async () => {
    await render();
    expect(container.querySelector('.rwn-queue')).toBeNull();
    expect(container.querySelector('.rwn-mod')).toBeNull();
    expect(calls.some((c) => c.url.includes('moderation'))).toBe(false);
  });

  it('labels every form control', async () => {
    await render();
    const unlabeled = Array.from(container.querySelectorAll('input, select, textarea')).filter(
      (el) => !el.closest('label') && !el.getAttribute('aria-label')
    );
    expect(unlabeled).toHaveLength(0);
  });
});
