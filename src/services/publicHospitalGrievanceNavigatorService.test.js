import { describe, it, expect } from 'vitest';
import {
  GRIEVANCE_CATEGORIES,
  ESCALATION_LEVELS,
  VERIFIED_GRIEVANCE_CHANNELS,
  sanitizeGrievanceStatement,
  validateGrievanceSubmission,
  createGrievanceDossier,
  recordGrievanceAcknowledgement,
  moderateFacilityFeedback,
} from './publicHospitalGrievanceNavigatorService';

describe('Public Hospital Grievance & Patient-Facility Feedback Navigator Service (#714)', () => {
  it('correctly exports categories and escalation tiers', () => {
    expect(GRIEVANCE_CATEGORIES.BILLING_DISPUTE).toBe('BILLING_DISPUTE');
    expect(GRIEVANCE_CATEGORIES.EMERGENCY_ADMISSION_DENIAL).toBe('EMERGENCY_ADMISSION_DENIAL');
    expect(ESCALATION_LEVELS.LEVEL_1_HOSPITAL_GRO).toBe('LEVEL_1_HOSPITAL_GRO');
    expect(VERIFIED_GRIEVANCE_CHANNELS.length).toBeGreaterThanOrEqual(3);
  });

  describe('sanitizeGrievanceStatement', () => {
    it('redacts Aadhaar-like 12 digit numbers, PAN numbers, and cards', () => {
      const input = 'My Aadhaar 4321 8765 1234 was requested along with PAN ABCDE1234F and card 1234-5678-9012-3456';
      const sanitized = sanitizeGrievanceStatement(input);
      expect(sanitized).toContain('[REDACTED-IDENTIFIER]');
      expect(sanitized).toContain('[REDACTED-PAN]');
      expect(sanitized).toContain('[REDACTED-CARD]');
      expect(sanitized).not.toContain('4321 8765 1234');
      expect(sanitized).not.toContain('ABCDE1234F');
    });

    it('gracefully handles non-string inputs', () => {
      expect(sanitizeGrievanceStatement(null)).toBe('');
      expect(sanitizeGrievanceStatement(undefined)).toBe('');
    });
  });

  describe('validateGrievanceSubmission', () => {
    it('validates proper grievance submission payload', () => {
      const payload = {
        facilityName: 'District General Hospital',
        category: GRIEVANCE_CATEGORIES.BILLING_DISPUTE,
        statement: 'Requested detailed breakup of pharmacy and bed charges but hospital refused to provide itemized bill.',
      };
      const result = validateGrievanceSubmission(payload);
      expect(result.isValid).toBe(true);
      expect(result.errors.length).toBe(0);
    });

    it('rejects short facility name or statements', () => {
      const payload = {
        facilityName: 'AB',
        category: GRIEVANCE_CATEGORIES.BILLING_DISPUTE,
        statement: 'Too short',
      };
      const result = validateGrievanceSubmission(payload);
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.includes('facility name'))).toBe(true);
      expect(result.errors.some((e) => e.includes('factual context'))).toBe(true);
    });

    it('rejects submission if confidential clinical diagnostic details are included', () => {
      const payload = {
        facilityName: 'District General Hospital',
        category: GRIEVANCE_CATEGORIES.RECORDS_ACCESS,
        statement: 'The hospital refused to share my biopsy diagnosis records after 10 days of follow up.',
      };
      const result = validateGrievanceSubmission(payload);
      expect(result.isValid).toBe(false);
      expect(result.errors[0]).toContain('Sensitive medical clinical diagnostic detail detected');
    });
  });

  describe('createGrievanceDossier', () => {
    it('creates a validated, sanitized grievance dossier with escalation recommendation', () => {
      const payload = {
        facilityName: 'Civil Hospital Sonepat',
        facilityDistrict: 'Sonepat',
        category: GRIEVANCE_CATEGORIES.EMERGENCY_ADMISSION_DENIAL,
        statement: 'Patient presented at emergency casualty desk at 11:30 PM but was turned away without mandatory triage assessment.',
      };

      const dossier = createGrievanceDossier(payload);
      expect(dossier.dossierId).toMatch(/^HOSP-GRV-/);
      expect(dossier.facilityName).toBe('Civil Hospital Sonepat');
      expect(dossier.category).toBe(GRIEVANCE_CATEGORIES.EMERGENCY_ADMISSION_DENIAL);
      expect(dossier.recommendedEscalation).toBe(ESCALATION_LEVELS.LEVEL_2_DISTRICT_HEALTH);
      expect(dossier.status).toBe('PREPARED');
      expect(dossier.acknowledgementTracking.history.length).toBe(1);
    });

    it('throws error when validation fails', () => {
      expect(() => createGrievanceDossier({})).toThrow(/Validation failed/);
    });
  });

  describe('recordGrievanceAcknowledgement', () => {
    it('updates dossier with formal acknowledgement token and SLA target', () => {
      const dossier = createGrievanceDossier({
        facilityName: 'District Hospital',
        category: GRIEVANCE_CATEGORIES.RECORDS_ACCESS,
        statement: 'Discharge summary copy not handed over despite clearance of dues and written application.',
      });

      const updated = recordGrievanceAcknowledgement(dossier, {
        acknowledgementNumber: 'GRO/DH/2026/9821',
        tatBusinessDays: 7,
        receivingOfficerOrDesk: 'Medical Superintendent Officer Desk',
      });

      expect(updated.status).toBe('SUBMITTED');
      expect(updated.acknowledgementTracking.acknowledgementNumber).toBe('GRO/DH/2026/9821');
      expect(updated.acknowledgementTracking.slaDaysRemaining).toBe(7);
      expect(updated.acknowledgementTracking.history.length).toBe(2);
      expect(updated.acknowledgementTracking.history[1].action).toBe('OFFICIAL_ACKNOWLEDGEMENT_RECORDED');
    });

    it('throws when acknowledgement details are missing token', () => {
      const dossier = createGrievanceDossier({
        facilityName: 'District Hospital',
        category: GRIEVANCE_CATEGORIES.RECORDS_ACCESS,
        statement: 'Discharge summary copy not handed over despite clearance of dues and written application.',
      });

      expect(() => recordGrievanceAcknowledgement(dossier, {})).toThrow(/Official acknowledgement or token number is required/);
    });
  });

  describe('moderateFacilityFeedback', () => {
    it('moderates reviews by redacting employee names and phone numbers', () => {
      const feedback = [
        {
          id: 'fb-1',
          facilityId: 'hosp-001',
          facilityName: 'City Hospital',
          rating: 4,
          reviewText: 'Met Dr. Sharma and Nurse Priya regarding queue delay. Call me at 9876543210 if needed.',
          verifiedVisit: true,
        },
      ];

      const moderated = moderateFacilityFeedback(feedback);
      expect(moderated[0].reviewText).toContain('[Staff Member]');
      expect(moderated[0].reviewText).toContain('[REDACTED-PHONE]');
      expect(moderated[0].reviewText).not.toContain('Sharma');
      expect(moderated[0].reviewText).not.toContain('Priya');
      expect(moderated[0].reviewText).not.toContain('9876543210');
    });

    it('handles empty or non-array inputs safely', () => {
      expect(moderateFacilityFeedback([])).toEqual([]);
      expect(moderateFacilityFeedback(null)).toEqual([]);
    });
  });
});
