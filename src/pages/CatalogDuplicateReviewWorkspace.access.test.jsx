// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { getDuplicateReviewAuditLog, reviewerFromUser } from '../services/catalogDuplicateReviewService';

const auth = vi.hoisted(() => ({ user: null }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: auth.user }) }));

import CatalogDuplicateReviewWorkspace from './CatalogDuplicateReviewWorkspace';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;

const SERVICES = [
  { id: 's1', serviceCode: 'RC-01', name: 'Ration Card Renewal', department: 'Food & Civil Supplies', jurisdiction: 'State', officialUrl: 'https://nfsa.gov.in' },
  { id: 's2', serviceCode: 'RC-01', name: 'Ration Card Renewal Online', department: 'Food & Civil Supplies', jurisdiction: 'State', officialUrl: 'https://nfsa.gov.in' },
];

const mount = () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<CatalogDuplicateReviewWorkspace initialServices={SERVICES} />));
};
const button = (text) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === text);

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  auth.user = null;
});

describe('Duplicate review workspace: who may decide (#1973)', () => {
  it('has no role picker: the role comes from the signed-in account', () => {
    auth.user = { id: 'user_admin', role: 'admin', username: 'Asha (maintainer team)' };
    mount();
    expect(host.querySelector('#dup-role')).toBeNull();
    expect(host.textContent).not.toContain('Reviewer role');
    expect(host.querySelector('#dup-reviewer').textContent).toBe('Asha (maintainer team) (admin)');
  });

  it('records a decision as the signed-in admin', () => {
    auth.user = { id: 'user_admin', role: 'admin', username: 'Asha' };
    mount();
    act(() => button('Mark Distinct').click());
    expect(host.querySelector('[role="status"]').textContent).toContain('Recorded "MARKED_DISTINCT"');
    const [entry] = getDuplicateReviewAuditLog({ actor: { role: 'admin' } });
    expect(entry.reviewerRole).toBe('admin');
  });

  it.each([
    ['a citizen account', { id: 'user_c', role: 'citizen' }],
    ['an account claiming a role that does not exist', { id: 'user_m', role: 'maintainer' }],
    ['no account', null],
  ])('is read-only for %s', (_name, user) => {
    auth.user = user;
    mount();
    expect(host.querySelector('#dup-reviewer').textContent).toContain('Read-only');
    for (const label of ['Confirm Duplicate', 'Mark Distinct', 'Reset Pending', 'Preview Merge & Attribution']) {
      expect(button(label).disabled).toBe(true);
    }
  });
});

describe('reviewerFromUser (#1973)', () => {
  it('keeps only admin as admin and drops anything else to citizen', () => {
    expect(reviewerFromUser({ id: 'a', role: 'admin', jurisdiction: 'Kerala' })).toEqual({ id: 'a', role: 'admin', jurisdiction: 'Kerala' });
    expect(reviewerFromUser({ id: 'b', role: 'maintainer' }).role).toBe('citizen');
    expect(reviewerFromUser({ id: 'c', role: 'ADMIN' }).role).toBe('citizen');
    expect(reviewerFromUser(null)).toBeNull();
  });
});
