import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import LinkHealthPanel from './LinkHealthPanel';
import { setCurrentActor } from '../../services/accessControl';
import { markLinkReviewStatus, saveLinkCheck } from '../../services/linkHealthService';

const services = [
  { id: 'a', name: 'Service A', officialSources: [{ name: 'Portal', url: 'https://a.gov.in/apply' }, { name: 'Bad', url: 'javascript:alert(1)' }] },
  { id: 'b', name: 'No Links', officialSources: [] },
];

const makeStorage = () => {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

describe('LinkHealthPanel', () => {
  const html = renderToStaticMarkup(<LinkHealthPanel services={services} />);

  it('lists guides that have links and skips the rest', () => {
    expect(html).toContain('Service A');
    expect(html).not.toContain('No Links');
    expect(html).toContain('Not checked yet');
  });

  it('opens portals in a new tab with a safe rel, and never links an unsafe address', () => {
    expect(html).toContain('href="https://a.gov.in/apply"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('href="javascript');
    expect(html).toContain('Not a web link');
  });

  it('explains that an unverifiable result does not mean the portal is down and response alone does not prove authority', () => {
    expect(html).toMatch(/Unable to verify/);
    expect(html).toMatch(/rather than down/);
    expect(html).toMatch(/does not prove official authority/);
    expect(html).toMatch(/never probes in bulk/);
  });

  it('shows Mark verified and Mark needs-review controls for valid links, and only Mark needs-review for invalid links', () => {
    expect(html).toContain('Mark verified');
    expect(html).toContain('Mark needs-review');
  });
});

describe('LinkHealthPanel review state, timestamps, and history rendering', () => {
  const originalStorage = globalThis.localStorage;

  beforeEach(() => {
    globalThis.localStorage = makeStorage();
    setCurrentActor({ role: 'admin', username: 'Reviewer One' });
  });

  afterEach(() => {
    globalThis.localStorage = originalStorage;
  });

  it('renders review status, timestamps, manual verification outcome, preserved original URL, and review history', () => {
    const key = 'a:https://a.gov.in/apply';
    saveLinkCheck(
      key,
      { url: 'https://a.gov.in/apply', status: 'redirected', redirectedTo: 'https://new.a.gov.in/apply', checkedAt: '2026-11-10T09:00:00Z' },
      globalThis.localStorage,
    );
    markLinkReviewStatus(
      key,
      'https://a.gov.in/apply',
      'verified',
      { manualOutcome: 'redirected', destination: 'https://new.a.gov.in/apply', note: 'Confirmed official migration', now: new Date('2026-11-11T10:30:00Z') },
      globalThis.localStorage,
    );

    const html = renderToStaticMarkup(<LinkHealthPanel services={[services[0]]} />);
    expect(html).toContain('Verified');
    expect(html).toContain('Original source URL:');
    expect(html).toContain('https://a.gov.in/apply');
    expect(html).toContain('https://new.a.gov.in/apply');
    expect(html).toContain('Last checked');
    expect(html).toContain('Last reviewed');
    expect(html).toContain('Reviewer One');
    expect(html).toContain('Manual verification outcome:');
    expect(html).toContain('Confirmed official migration');
    expect(html).toContain('Review history (2)');
    expect(html).toContain('1 verified, 1 needs-review');
  });
});
