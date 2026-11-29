import { describe, it, expect } from 'vitest';
import {
  STATUS_GUIDE_SOURCE,
  STATUS_QUERY_MAX_LENGTH,
  explainStatus,
  listApplicationStatuses,
} from './applicationStatusGuideService.js';

describe('applicationStatusGuideService', () => {
  it('lists every platform application status with its limits and next steps', () => {
    const statuses = listApplicationStatuses();
    expect(statuses.map((s) => s.key)).toEqual(['submitted', 'in-progress', 'action-required', 'completed']);
    statuses.forEach((s) => {
      expect(s.whatItDoesNotMean).toBeTruthy();
      expect(s.nextSteps).toBeTruthy();
    });
    expect(STATUS_GUIDE_SOURCE.official).toBe(false);
  });

  it('matches a status regardless of case, spacing or hyphens', () => {
    expect(explainStatus('  In-Progress ').status.key).toBe('in-progress');
    expect(explainStatus('ACTION REQUIRED').status.key).toBe('action-required');
  });

  it('does not guess for wording it has no definition for', () => {
    for (const text of ['not completed', 'Under objection', '!!!']) {
      const result = explainStatus(text);
      expect(result.matched).toBe(false);
      expect(result.status.key).toBe('unknown');
    }
  });

  it('rejects empty and oversized input', () => {
    expect(explainStatus('   ').ok).toBe(false);
    expect(explainStatus(undefined).ok).toBe(false);
    expect(explainStatus('a'.repeat(STATUS_QUERY_MAX_LENGTH + 1)).ok).toBe(false);
  });
});
