// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import WaterNoticesPage from './WaterNoticesPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = (props) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <WaterNoticesPage {...props} />
      </MemoryRouter>
    )
  );
};
const base = {
  area: 'Ward 4',
  message: 'Repair work.',
  sourceName: 'Water office',
  issuedAt: '2026-12-01T08:00:00+05:30',
  expiresAt: '2026-12-02T08:00:00+05:30',
};

describe('WaterNoticesPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('does not present an empty list as safe water', () => {
    render({ notices: [] });
    expect(host.textContent).toContain('A missing notice does not mean supply is normal');
    expect(host.querySelector('[role="status"]').textContent).toContain('No current notice');
  });

  it('shows both sides of a disagreement with their sources', () => {
    render({
      now: Date.parse('2026-12-01T12:00:00+05:30'),
      notices: [
        { ...base, id: 'a', kind: 'outage', sourceUrl: 'https://a.example.gov.in/' },
        { ...base, id: 'b', kind: 'restoration', sourceUrl: 'https://b.example.gov.in/' },
      ],
    });
    expect(host.querySelector('section[aria-label="Sources disagree"]')).not.toBeNull();
    expect(host.querySelectorAll('article')).toHaveLength(2);
    expect(host.querySelectorAll('article a')).toHaveLength(2);
  });
});
