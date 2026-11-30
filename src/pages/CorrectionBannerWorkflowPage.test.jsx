// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import CorrectionBannerWorkflowPage from './CorrectionBannerWorkflowPage.jsx';
import { setCurrentActor } from '../services/accessControl';

const auth = { user: null };
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = (user) => {
  auth.user = user;
  setCurrentActor(user);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<CorrectionBannerWorkflowPage />));
};
const button = (name) =>
  [...host.querySelectorAll('button')].find(
    (node) => (node.getAttribute('aria-label') || node.textContent) === name
  );
const type = (node, value) =>
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });
const draftOne = () => {
  const values = ['Office shut', 'Office open', 'https://example.gov.in', '2020-01-01', '2099-01-01'];
  [...host.querySelectorAll('input')].forEach((node, index) => type(node, values[index]));
  act(() => button('Save draft').click());
};

describe('CorrectionBannerWorkflowPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    setCurrentActor(null);
  });

  it('lets a citizen draft but not publish', () => {
    render({ id: 'asha', role: 'citizen' });
    draftOne();
    expect(host.querySelector('h3').textContent).toBe('banner-1');
    expect(button('Publish banner-1')).toBeUndefined();
    expect(host.querySelector('aside')).toBeNull();
  });

  it('shows the banner once a reviewer publishes it', () => {
    render({ id: 'ravi', role: 'admin' });
    draftOne();
    act(() => button('Publish banner-1').click());
    expect(host.querySelector('aside').textContent).toContain('Office open');
    act(() => button('Withdraw banner-1').click());
    expect(host.querySelector('aside')).toBeNull();
  });
});
