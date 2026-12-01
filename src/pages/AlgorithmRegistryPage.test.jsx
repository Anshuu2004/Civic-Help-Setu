// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import AlgorithmRegistryPage from './AlgorithmRegistryPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <AlgorithmRegistryPage today="2027-07-01" />
      </MemoryRouter>
    )
  );
};
const choose = (select, value) =>
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

describe('AlgorithmRegistryPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('flags an overdue review and filters by impact', () => {
    render();
    expect(host.querySelector('article').textContent).toContain('Review overdue');
    choose(host.querySelector('#impact-filter'), 'high');
    expect(host.querySelector('article')).toBeNull();
    expect(host.querySelector('[role="status"]').textContent).toContain('No tools are listed');
  });

  it('asks for oversight on high impact drafts and lists what is missing', () => {
    render();
    expect(host.querySelector('[name="appeal"]')).toBeNull();
    choose(host.querySelector('[name="impact"]'), 'high');
    expect(host.querySelector('[name="appeal"]')).not.toBeNull();
    act(() => host.querySelector('button[type="submit"]').click());
    expect(host.querySelector('[role="alert"]').textContent).toContain('human oversight');
    expect(host.querySelector('textarea[readonly]')).toBeNull();
  });
});
