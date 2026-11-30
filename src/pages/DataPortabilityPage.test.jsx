// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import DataPortabilityPage from './DataPortabilityPage.jsx';
import { setCurrentActor } from '../services/accessControl';

const auth = { user: null };
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <DataPortabilityPage />
      </MemoryRouter>
    )
  );
};
const button = (name) => [...host.querySelectorAll('button')].find((node) => node.textContent === name);

describe('DataPortabilityPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    setCurrentActor(null);
    auth.user = null;
  });

  it('asks a visitor to sign in', () => {
    render();
    expect(host.textContent).toContain('Sign in');
    expect(button('Create package')).toBeUndefined();
  });

  it('creates a package, then revokes the link when discarded', async () => {
    auth.user = { id: 'alice' };
    setCurrentActor(auth.user);
    URL.createObjectURL = vi.fn(() => 'blob:package');
    URL.revokeObjectURL = vi.fn();
    render();
    await act(async () => button('Create package').click());
    await vi.waitFor(() => expect(host.querySelector('caption')?.textContent).toBe('Package contents'));
    expect(host.querySelector('a[download="civic-data-package.json"]').getAttribute('href')).toBe('blob:package');

    act(() => button('Discard link').click());
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:package');
    expect(host.querySelector('caption')).toBeNull();
  });
});
