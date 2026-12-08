import { describe, it, expect, beforeEach } from 'vitest';
import { CivicServiceChangeNotificationDigestService, DIGEST_FREQUENCY } from './civicServiceChangeNotificationDigestService';

describe('CivicServiceChangeNotificationDigestService', () => {
  let service;

  beforeEach(() => {
    service = new CivicServiceChangeNotificationDigestService();
  });

  it('compiles weekly digest filtered by citizen subscribed category', () => {
    service.subscribeCitizen({
      citizenHash: 'cit_student_user',
      categories: ['education'],
      frequency: DIGEST_FREQUENCY.WEEKLY
    });

    service.recordServiceChange({
      serviceId: 'post-matric-scholarship',
      serviceName: 'Post-Matric Scholarship',
      category: 'education',
      changeType: 'DEADLINE_EXTENSION',
      summary: 'Application deadline extended to 15 December 2026',
      officialSourceUrl: 'https://scholarships.gov.in'
    });

    service.recordServiceChange({
      serviceId: 'water-tariff-revision',
      serviceName: 'Municipal Water Tariff',
      category: 'utilities',
      changeType: 'FEE_CHANGE',
      summary: 'Commercial water rates revised'
    });

    const digest = service.generateCitizenDigest('cit_student_user');
    expect(digest.changesCount).toBe(1);
    expect(digest.changes[0].service).toBe('Post-Matric Scholarship');
    expect(digest.changes[0].officialSourceUrl).toBe('https://scholarships.gov.in');
  });
});
