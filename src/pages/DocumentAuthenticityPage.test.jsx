// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import DocumentAuthenticityPage from './DocumentAuthenticityPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = (today) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <DocumentAuthenticityPage today={today} />
      </MemoryRouter>
    )
  );
};
const choose = (select, value) =>
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

describe('DocumentAuthenticityPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('warns about OTPs and shows the official link with its review date', () => {
    render('2026-12-01');
    expect(host.textContent).toContain('Never share an OTP');
    choose(host.querySelector('select'), 'PAN');
    const section = host.querySelector('section[aria-label="Official channel"]');
    expect(section.querySelector('a').href).toContain('incometax.gov.in');
    expect(section.textContent).toContain('last reviewed on 2026-12-01');
  });

  it('marks an old review and rejects an empty scam report', () => {
    render('2027-12-01');
    choose(host.querySelector('select'), 'PAN');
    expect(host.textContent).toContain('Needs a recheck');
    act(() => host.querySelector('button[type="submit"]').click());
    expect(host.querySelectorAll('[role="alert"] li')).toHaveLength(3);
  });
});
