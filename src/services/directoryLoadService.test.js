import { describe, it, expect, vi, afterEach } from 'vitest';
import * as serviceCatalog from './serviceCatalog';
import * as diagnostics from '../utils/diagnostics';
import { loadDirectoryServices, retryAnnouncement } from './directoryLoadService';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('loadDirectoryServices (#1965)', () => {
  it('returns the catalogue when it loads', () => {
    const result = loadDirectoryServices();
    expect(result.status).toBe('ready');
    expect(result.services.length).toBeGreaterThan(0);
  });

  it('treats a non-array answer as an empty, ready catalogue', () => {
    vi.spyOn(serviceCatalog, 'getAllServices').mockReturnValue(null);
    expect(loadDirectoryServices()).toEqual({ services: [], status: 'ready' });
  });

  it('never throws, and logs the error instead of returning its text', () => {
    const log = vi.spyOn(diagnostics, 'logDiagnostic').mockImplementation(() => {});
    const error = new Error('Unexpected token < in JSON for citizen@example.com');
    vi.spyOn(serviceCatalog, 'getAllServices').mockImplementation(() => {
      throw error;
    });
    const result = loadDirectoryServices();
    expect(result).toEqual({ services: [], status: 'error' });
    expect(JSON.stringify(result)).not.toContain('citizen@example.com');
    expect(log).toHaveBeenCalledWith('Service directory failed to load', error);
  });
});

describe('retryAnnouncement (#1965)', () => {
  it('names the number of guides after a successful retry', () => {
    expect(retryAnnouncement({ status: 'ready', services: [{}, {}] })).toBe('Loaded 2 civic services.');
    expect(retryAnnouncement({ status: 'ready', services: [{}] })).toBe('Loaded 1 civic service.');
  });

  it('words every failed retry differently, so each one is announced', () => {
    const failed = { status: 'error', services: [] };
    const first = retryAnnouncement(failed, 1);
    const second = retryAnnouncement(failed, 2);
    expect(first).not.toBe(second);
    expect(second).toContain('retry 2');
    expect(second).toContain('official portal');
  });
});
