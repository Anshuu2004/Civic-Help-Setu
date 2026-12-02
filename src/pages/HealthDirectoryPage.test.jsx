// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import HealthDirectoryPage from './HealthDirectoryPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const service = {
  id: 's1',
  name: 'Ward 4 health centre',
  type: 'primary',
  location: 'Ward 4',
  hours: '9 to 5',
  contact: 'Front desk',
  sourceUrl: 'https://health.example.gov.in/ward4',
  checkedOn: '2026-12-01',
  availability: { note: 'Walk-in open', reportedAt: '2026-12-02T08:00:00Z', validUntil: '2026-12-02T18:00:00Z' },
};
const render = (services, now) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <HealthDirectoryPage services={services} now={Date.parse(now)} />
      </MemoryRouter>
    )
  );
};

describe('HealthDirectoryPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('shows the urgent care notice and a report inside its window', () => {
    render([service], '2026-12-02T12:00:00Z');
    expect(host.querySelector('aside').textContent).toContain('112');
    expect(host.textContent).toContain('Walk-in open');
  });

  it('shows availability as unknown once the report expires', () => {
    render([service], '2026-12-03T12:00:00Z');
    expect(host.textContent).toContain('Availability unknown.');
    expect(host.textContent).not.toContain('Walk-in open');
  });

  it('keeps the urgent care notice with no records and rejects an empty correction', () => {
    render([], '2026-12-02T12:00:00Z');
    expect(host.querySelector('aside').textContent).toContain('emergency');
    act(() => host.querySelector('button[type="submit"]').click());
    expect(host.querySelectorAll('[role="alert"] li')).toHaveLength(3);
  });
});
