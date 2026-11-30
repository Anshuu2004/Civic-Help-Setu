import { describe, it, expect, beforeEach } from 'vitest';
import { ProfileCompletenessGuideService } from './profileCompletenessGuideService';

describe('ProfileCompletenessGuideService', () => {
  let service;

  beforeEach(() => {
    service = new ProfileCompletenessGuideService();
  });

  it('calculates full 100% score for a complete non-sensitive profile', () => {
    const fullProfile = {
      fullName: 'Anita Devi',
      preferredLanguage: 'hi',
      stateDomicile: 'Uttar Pradesh (Varanasi)',
      contactEmail: 'anita@example.com',
      notificationPreference: 'EMAIL',
      accessibilityNeeds: 'NONE'
    };

    const res = service.calculateCompleteness(fullProfile);
    expect(res.success).toBe(true);
    expect(res.score).toBe(100);
    expect(res.readinessTier).toBe('HIGH');
    expect(res.missingItems.length).toBe(0);
    expect(res.completedItems.length).toBe(6);
  });

  it('returns partial score and actionable hints for missing attributes', () => {
    const partialProfile = {
      fullName: 'Devendra Kumar',
      stateDomicile: 'Madhya Pradesh'
    };

    const res = service.calculateCompleteness(partialProfile);
    expect(res.score).toBe(40);
    expect(res.readinessTier).toBe('INITIAL');
    expect(res.missingItems.length).toBe(4);
    expect(res.missingItems.some(i => i.key === 'preferredLanguage')).toBe(true);
  });

  it('strictly ignores and removes any sensitive national IDs like Aadhaar or PAN from calculation', () => {
    const sensitiveProfile = {
      fullName: 'Rahul Verma',
      aadhaarNumber: '9999 8888 7777',
      panNumber: 'ABCDE1234F'
    };

    const res = service.calculateCompleteness(sensitiveProfile);
    expect(res.score).toBe(20); // only fullName counts (20)
    expect(JSON.stringify(res)).not.toContain('9999 8888 7777');
    expect(JSON.stringify(res)).not.toContain('ABCDE1234F');
  });
});
