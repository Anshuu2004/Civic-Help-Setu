// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import WasteCollectionPage from './WasteCollectionPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const now = Date.parse('2026-12-02T12:00:00Z');
const notice = {
  id: 'n1',
  area: 'Ward 4',
  kind: 'cancelled',
  message: 'No collection today.',
  alternative: 'Use the ward depot.',
  sourceName: 'Municipal office',
  sourceUrl: 'https://city.example.gov.in/notice/1',
  issuedAt: '2026-12-02T06:00:00Z',
  expiresAt: '2026-12-03T06:00:00Z',
};
const render = (notices, time = now) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <WasteCollectionPage notices={notices} now={time} />
      </MemoryRouter>
    )
  );
};

describe('WasteCollectionPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('shows the source and the alternative given in a current notice', () => {
    render([notice]);
    expect(host.textContent).toContain('Alternative stated in the notice: Use the ward depot.');
    expect(host.querySelector('article a').href).toBe(notice.sourceUrl);
  });

  it('hides the alternative once the notice has expired', () => {
    render([notice], Date.parse('2026-12-04T00:00:00Z'));
    expect(host.textContent).toContain('Expired. Do not rely on it.');
    expect(host.textContent).not.toContain('Use the ward depot.');
  });

  it('says when nothing is recorded and lists report errors', () => {
    render([]);
    expect(host.querySelector('[role="status"]').textContent).toContain('No current notice');
    act(() => host.querySelector('button[type="submit"]').click());
    expect(host.querySelectorAll('[role="alert"] li')).toHaveLength(3);
  });
});
