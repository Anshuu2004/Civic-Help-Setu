import { describe, it, expect } from 'vitest';
import {
  WORKFLOW_STATES,
  sanitizeWorkflowPayload,
  validateWorkflowGovernance,
  checkSourceFreshness,
  evaluateCivicWorkflow,
  transitionWorkflowState,
  filterVerifiedSchemes,
  summarizeWorkflowBatch,
} from './issue2547NdfdcDivyangjanLoansService';

const VALID_INPUT = {
  jurisdictionCode: 'IN-NATIONAL',
  officialSourceUrl: 'https://services.gov.in/portal',
  lastVerifiedAt: '2026-12-01',
  serviceName: 'National Divyangjan Finance and Development Corporation assistive and livelihood asset loans',
};

describe('National Divyangjan Finance and Development Corporation assistive and livelihood asset loans (#2547)', () => {
  describe('sanitizeWorkflowPayload', () => {
    it('strips prohibited PII keys including OTPs and trims strings', () => {
      const res = sanitizeWorkflowPayload({
        ...VALID_INPUT,
        aadhaarNumber: '123456789012',
        panCard: 'ABCDE1234F',
        otpCode: '123456',
        serviceName: '  Trimmed Name  ',
      });
      expect(res.redactedCount).toBe(3);
      expect(res.redactedFields).toEqual(['aadhaarNumber', 'panCard', 'otpCode']);
      expect(res.sanitized.aadhaarNumber).toBeUndefined();
      expect(res.sanitized.serviceName).toBe('Trimmed Name');
    });

    it('throws on non-object or array payloads', () => {
      expect(() => sanitizeWorkflowPayload(null)).toThrow(/non-null object/);
      expect(() => sanitizeWorkflowPayload([])).toThrow(/non-null object/);
    });
  });

  describe('validateWorkflowGovernance', () => {
    it('passes valid governance metadata', () => {
      const res = validateWorkflowGovernance(VALID_INPUT);
      expect(res.isValid).toBe(true);
      expect(res.errors).toEqual([]);
    });

    it('rejects missing jurisdiction, non-gov URL, and invalid date', () => {
      const res = validateWorkflowGovernance({
        jurisdictionCode: '',
        officialSourceUrl: 'http://unofficial.com',
        lastVerifiedAt: 'invalid-date',
      });
      expect(res.isValid).toBe(false);
      expect(res.errors.length).toBe(3);
    });
  });

  describe('checkSourceFreshness', () => {
    it('marks recent verification dates as FRESH and old ones as STALE', () => {
      const ref = new Date('2026-12-05T00:00:00Z');
      expect(checkSourceFreshness('2026-12-01', ref).status).toBe('FRESH');
      expect(checkSourceFreshness('2026-01-01', ref).status).toBe('STALE');
      expect(checkSourceFreshness('bad-date', ref).status).toBe('UNKNOWN');
    });
  });

  describe('evaluateCivicWorkflow', () => {
    it('returns VALIDATED state for compliant input', () => {
      const res = evaluateCivicWorkflow(VALID_INPUT);
      expect(res.issueNumber).toBe(2547);
      expect(res.valid).toBe(true);
      expect(res.state).toBe(WORKFLOW_STATES.VALIDATED);
      expect(res.auditTrail.length).toBe(1);
    });

    it('returns DRAFT state with errors for non-compliant input', () => {
      const res = evaluateCivicWorkflow({ serviceName: 'Incomplete' });
      expect(res.valid).toBe(false);
      expect(res.state).toBe(WORKFLOW_STATES.DRAFT);
      expect(res.errors.length).toBeGreaterThan(0);
    });
  });

  describe('transitionWorkflowState', () => {
    it('transitions state and appends immutable audit trail entry', () => {
      const initial = evaluateCivicWorkflow(VALID_INPUT);
      const active = transitionWorkflowState(initial, WORKFLOW_STATES.ACTIVE, 'Civic Reviewer', 'Approved for citizens');
      expect(active.state).toBe(WORKFLOW_STATES.ACTIVE);
      expect(active.auditTrail.length).toBe(2);
      expect(active.auditTrail[1].actorRole).toBe('Civic Reviewer');
    });

    it('throws on invalid target state or missing actorRole', () => {
      const initial = evaluateCivicWorkflow(VALID_INPUT);
      expect(() => transitionWorkflowState(initial, 'UNKNOWN', 'Reviewer')).toThrow(/Unsupported target state/);
      expect(() => transitionWorkflowState(initial, WORKFLOW_STATES.ACTIVE, '')).toThrow(/actorRole is required/);
    });
  });

  describe('filterVerifiedSchemes', () => {
    it('filters schemes by jurisdiction and freshness', () => {
      const ref = new Date('2026-12-05T00:00:00Z');
      const schemes = [
        { id: '1', jurisdictionCode: 'IN-NATIONAL', lastVerifiedAt: '2026-12-01' },
        { id: '2', jurisdictionCode: 'IN-NATIONAL', lastVerifiedAt: '2025-01-01' },
        { id: '3', jurisdictionCode: 'DL', lastVerifiedAt: '2026-12-01' },
      ];
      const filtered = filterVerifiedSchemes(schemes, {
        jurisdictionCode: 'IN-NATIONAL',
        onlyFresh: true,
        referenceDate: ref,
      });
      expect(filtered.length).toBe(1);
      expect(filtered[0].id).toBe('1');
    });
  });

  describe('summarizeWorkflowBatch', () => {
    it('aggregates valid, invalid, and redacted counts', () => {
      const b1 = evaluateCivicWorkflow({ ...VALID_INPUT, aadhaar: '1234' });
      const b2 = evaluateCivicWorkflow({});
      const summary = summarizeWorkflowBatch([b1, b2]);
      expect(summary.total).toBe(2);
      expect(summary.validCount).toBe(1);
      expect(summary.invalidCount).toBe(1);
      expect(summary.totalRedactedPii).toBe(1);
    });

    it('handles empty batch gracefully', () => {
      expect(summarizeWorkflowBatch([])).toEqual({
        total: 0,
        validCount: 0,
        invalidCount: 0,
        totalRedactedPii: 0,
      });
    });
  });
});
