import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

let mockRole = 'citizen';
vi.mock('../context/AuthContext', () => ({
  useOptionalAuth: () => ({ user: { id: 'u1', role: mockRole } }),
}));

import OfficeServiceHoursWorkspace from './OfficeServiceHoursWorkspace.jsx';
import { OFFICE_HOURS_STORAGE_KEY, resetOfficeHoursState, loadOfficeHoursState, saveOfficeHoursState } from '../services/officeServiceHoursStorage.js';
import { createSampleOfficeHoursState } from '../services/officeServiceHoursService.js';

const memory = new Map();
const fakeStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, v),
  removeItem: (k) => memory.delete(k),
};

describe('OfficeServiceHoursWorkspace (#2843)', () => {
  beforeEach(() => {
    memory.clear();
    vi.stubGlobal('window', { localStorage: fakeStorage });
    resetOfficeHoursState();
    mockRole = 'citizen';
  });

  it('renders the citizen workflow with source, freshness, history and a correction form', () => {
    const html = renderToStaticMarkup(<OfficeServiceHoursWorkspace />);
    for (const text of [
      'Office service hours and holiday calendar',
      'Find an office',
      'Counters and service availability',
      'Weekly hours and closures',
      'Public holidays and closures',
      'Official source and last update',
      'Change history',
      'Report a wrong or outdated entry',
      'Synthetic sample data',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toContain('for="osh-date"');
    expect(html).toContain('for="osh-corr-text"');
  });

  it('hides administrator tools from citizens', () => {
    const html = renderToStaticMarkup(<OfficeServiceHoursWorkspace />);
    expect(html).not.toContain('Administrator tools');
    expect(html).not.toContain('Accept');
  });

  it('shows administrator tools for an admin', () => {
    mockRole = 'admin';
    const html = renderToStaticMarkup(<OfficeServiceHoursWorkspace />);
    expect(html).toContain('Administrator tools');
    expect(html).toContain('Pending corrections');
    expect(html).toContain('Add a holiday');
  });

  it('shows the empty state when no records exist', () => {
    saveOfficeHoursState({ offices: [], corrections: [] });
    const html = renderToStaticMarkup(<OfficeServiceHoursWorkspace />);
    expect(html).toContain('No office records are published yet.');
  });

  it('shows an error with a retry button when saved data is corrupt, and keeps the saved data', () => {
    memory.set(OFFICE_HOURS_STORAGE_KEY, '{broken');
    const html = renderToStaticMarkup(<OfficeServiceHoursWorkspace />);
    expect(html).toContain('role="alert"');
    expect(html).toContain('Retry loading');
    expect(memory.get(OFFICE_HOURS_STORAGE_KEY)).toBe('{broken');
  });
});

describe('office hours storage', () => {
  beforeEach(() => {
    memory.clear();
    vi.stubGlobal('window', { localStorage: fakeStorage });
    resetOfficeHoursState();
  });

  it('falls back to sample records and round-trips saved state', () => {
    expect(loadOfficeHoursState().state.offices.length).toBeGreaterThan(0);
    const state = createSampleOfficeHoursState();
    state.offices = state.offices.slice(0, 1);
    expect(saveOfficeHoursState(state).ok).toBe(true);
    expect(loadOfficeHoursState().state.offices).toHaveLength(1);
  });

  it('reports a blocked save without losing the in-memory copy', () => {
    vi.stubGlobal('window', {
      localStorage: { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} },
    });
    const result = saveOfficeHoursState(createSampleOfficeHoursState());
    expect(result.ok).toBe(false);
    expect(result.error).toContain('this visit only');
  });
});
