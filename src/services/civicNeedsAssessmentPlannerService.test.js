import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicNeedsAssessmentPlannerService,
  CIVIC_NEED_CATEGORIES
} from './civicNeedsAssessmentPlannerService';

describe('CivicNeedsAssessmentPlannerService', () => {
  let service;

  beforeEach(() => {
    service = new CivicNeedsAssessmentPlannerService();
  });

  it('runs an anonymous assessment session and generates source-linked recommendations', () => {
    const { sessionId } = service.startAssessmentSession();
    expect(sessionId).toBeDefined();

    service.recordAnswers(sessionId, {
      selectedNeeds: [CIVIC_NEED_CATEGORIES.HOUSING_SHELTER, CIVIC_NEED_CATEGORIES.EDUCATION_AID],
      answers: { state: 'Uttar Pradesh', ruralResident: true }
    });

    const recs = service.generateRecommendations(sessionId);
    expect(recs.success).toBe(true);
    expect(recs.recommendations.length).toBe(2);

    const housing = recs.recommendations.find(r => r.needCategory === CIVIC_NEED_CATEGORIES.HOUSING_SHELTER);
    expect(housing.serviceTitle).toContain('Pradhan Mantri Awas Yojana');
    expect(housing.officialPortalUrl).toBe('https://pmayg.nic.in');
    expect(housing.whyRecommended).toBeDefined();
    expect(housing.lastVerifiedDate).toBeDefined();
  });

  it('sanitizes and strips sensitive fields like Aadhaar or PAN from session memory', () => {
    const { sessionId } = service.startAssessmentSession();
    service.recordAnswers(sessionId, {
      selectedNeeds: [CIVIC_NEED_CATEGORIES.DISABILITY_ASSISTANCE],
      answers: {
        disabilityPercentage: 50,
        aadhaarNumber: '1111 2222 3333',
        panNumber: 'ABCDE9999Z'
      }
    });

    const session = service.ephemeralSessions.get(sessionId);
    expect(session.generalAnswers.disabilityPercentage).toBe(50);
    expect(session.generalAnswers.aadhaarNumber).toBeUndefined();
    expect(session.generalAnswers.panNumber).toBeUndefined();
  });

  it('exports an actionable offline checklist and supports clean session destruction', () => {
    const { sessionId } = service.startAssessmentSession();
    service.recordAnswers(sessionId, {
      selectedNeeds: [CIVIC_NEED_CATEGORIES.SENIOR_CITIZEN_SUPPORT]
    });

    const exported = service.exportChecklist(sessionId);
    expect(exported.success).toBe(true);
    expect(exported.items.length).toBe(1);
    expect(exported.items[0].title).toContain('IGNOAPS');

    const clearRes = service.clearSession(sessionId);
    expect(clearRes.success).toBe(true);
    expect(service.ephemeralSessions.has(sessionId)).toBe(false);

    // Subsequent call should fail because session is wiped
    const postClearRecs = service.generateRecommendations(sessionId);
    expect(postClearRecs.success).toBe(false);
    expect(postClearRecs.code).toBe('SESSION_EXPIRED');
  });
});
