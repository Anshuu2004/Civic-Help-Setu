import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

let mockRole = 'citizen';
vi.mock('../context/AuthContext', () => ({
  useOptionalAuth: () => ({ user: { id: 'u1', role: mockRole } }),
}));

import CounterAppointmentWorkspace from './CounterAppointmentWorkspace.jsx';
import {
  COUNTER_STORAGE_KEY,
  getDeviceHolderId,
  loadCounterState,
  resetCounterState,
  saveCounterState,
} from '../services/counterAppointmentStorage.js';
import { createSampleCounterState } from '../services/counterAppointmentService.js';

const memory = new Map();
const fakeStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, v),
  removeItem: (k) => memory.delete(k),
};

beforeEach(() => {
  memory.clear();
  vi.stubGlobal('window', { localStorage: fakeStorage });
  resetCounterState();
  mockRole = 'citizen';
});

describe('CounterAppointmentWorkspace (#2844)', () => {
  it('renders the citizen booking workflow', () => {
    const html = renderToStaticMarkup(<CounterAppointmentWorkspace />);
    for (const text of ['Book a counter appointment', 'Choose a counter', 'Sample Certificates Counter', 'Confirm appointment', 'My appointments', 'You have no appointments on this device.', 'What is the visit for?']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('for="ca-date"');
    expect(html).toContain('for="ca-purpose"');
  });

  it('hides administrator tools from citizens and shows them to administrators', () => {
    expect(renderToStaticMarkup(<CounterAppointmentWorkspace />)).not.toContain('Administrator tools');
    mockRole = 'admin';
    const html = renderToStaticMarkup(<CounterAppointmentWorkspace />);
    expect(html).toContain('Administrator tools');
    expect(html).toContain('Set capacity');
    expect(html).toContain('Change history');
  });

  it('shows the empty state when no counters exist', () => {
    saveCounterState({ counters: [], bookings: [] });
    expect(renderToStaticMarkup(<CounterAppointmentWorkspace />)).toContain('No counters accept appointments yet.');
  });

  it('shows an error with retry for corrupt saved data and leaves it untouched', () => {
    memory.set(COUNTER_STORAGE_KEY, '{broken');
    const html = renderToStaticMarkup(<CounterAppointmentWorkspace />);
    expect(html).toContain('role="alert"');
    expect(html).toContain('Retry loading');
    expect(memory.get(COUNTER_STORAGE_KEY)).toBe('{broken');
  });
});

describe('counter appointment storage', () => {
  it('falls back to samples and round-trips state', () => {
    expect(loadCounterState().state.counters.length).toBeGreaterThan(0);
    const state = createSampleCounterState();
    state.counters = state.counters.slice(0, 1);
    expect(saveCounterState(state).ok).toBe(true);
    expect(loadCounterState().state.counters).toHaveLength(1);
  });

  it('reports a blocked save and keeps a stable guest id', () => {
    const id = getDeviceHolderId();
    expect(id.startsWith('device-')).toBe(true);
    expect(getDeviceHolderId()).toBe(id);
    vi.stubGlobal('window', { localStorage: { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} } });
    const result = saveCounterState(createSampleCounterState());
    expect(result.ok).toBe(false);
    expect(result.error).toContain('this visit only');
  });
});
