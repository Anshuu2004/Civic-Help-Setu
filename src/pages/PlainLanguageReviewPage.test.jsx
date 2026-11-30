// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import PlainLanguageReviewPage from './PlainLanguageReviewPage.jsx';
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
  act(() => root.render(<PlainLanguageReviewPage />));
};
const type = (node, value) =>
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('PlainLanguageReviewPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    setCurrentActor(null);
  });

  it('explains signals but disables submission when signed out', () => {
    render(null);
    type(host.querySelector('textarea'), 'Furnish the form.');
    expect(host.querySelector('li').textContent).toContain('"give" is more familiar');
    expect(host.querySelector('button[type="submit"]').disabled).toBe(true);
  });

  it('shows original and revision side by side with no self approval', () => {
    render({ id: 'ravi', role: 'admin' });
    const [original, revision] = host.querySelectorAll('textarea');
    type(original, 'Furnish the form.');
    type(revision, 'Give us the form.');
    type(host.querySelector('input[type="url"]'), 'https://example.gov.in');
    act(() => host.querySelector('button[type="submit"]').click());
    expect(host.querySelector('h3').textContent).toBe('review-1: needs review');
    expect([...host.querySelectorAll('h4')].map((node) => node.textContent)).toEqual(['Original', 'Revision']);
    expect(host.querySelector('fieldset')).toBeNull();
  });
});
