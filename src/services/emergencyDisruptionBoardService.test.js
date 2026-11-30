import { describe, it, expect, beforeEach } from 'vitest';
import {
  EmergencyDisruptionBoardService,
  EMERGENCY_SEVERITY,
  NOTICE_STATUS
} from './emergencyDisruptionBoardService';

describe('EmergencyDisruptionBoardService', () => {
  let service;

  beforeEach(() => {
    service = new EmergencyDisruptionBoardService();
  });

  const moderator = { actorId: 'mod_disaster_01', role: 'DISASTER_MODERATOR' };

  it('publishes active emergency bulletins with official agency source and expiry date', () => {
    const res = service.publishNotice(
      {
        title: 'Flash Flood Alert - Yamuna Lowland Areas',
        affectedRegion: 'Old Delhi / Yamuna Bazar',
        severity: EMERGENCY_SEVERITY.CRITICAL_DISASTER,
        officialSourceAgency: 'Central Water Commission (CWC)',
        officialSourceUrl: 'https://cwc.gov.in/alerts',
        guidanceDetails: 'Evacuate to elevated municipal relief shelters at Kashmere Gate.',
        safeAlternatives: ['Emergency Relief Camp 4', 'Civil Hospital Dispensary 2']
      },
      moderator
    );

    expect(res.success).toBe(true);
    expect(res.status).toBe(NOTICE_STATUS.ACTIVE);
    expect(res.expiresAt).toBeDefined();

    const feed = service.getBoardFeed();
    expect(feed.length).toBe(1);
    expect(feed[0].source).toBe('Central Water Commission (CWC)');
    expect(feed[0].alternatives.length).toBe(2);
  });

  it('allows moderators to amend notices and maintains an audit trail', () => {
    const pub = service.publishNotice(
      {
        title: 'Road Blockage - National Highway 24',
        affectedRegion: 'Ghaziabad Border',
        officialSourceAgency: 'Traffic Police'
      },
      moderator
    );

    const amend = service.amendNotice(
      pub.noticeId,
      { guidanceDetails: 'One lane reopened for emergency ambulances.', correctionReason: 'Partial clearance' },
      moderator
    );

    expect(amend.success).toBe(true);
    expect(amend.status).toBe(NOTICE_STATUS.AMENDED);

    const record = service.notices.get(pub.noticeId);
    expect(record.auditHistory.length).toBe(2);
    expect(record.auditHistory[1].action).toBe('NOTICE_AMENDED');
  });

  it('allows withdrawing debunked rumors and removes them from active feed', () => {
    const pub = service.publishNotice(
      {
        title: 'Rumor check: Bridge collapse',
        affectedRegion: 'North Ward',
        officialSourceAgency: 'District Disaster Management'
      },
      moderator
    );

    service.withdrawNotice(pub.noticeId, 'False alarm debunked by engineering squad', moderator);

    const feed = service.getBoardFeed();
    expect(feed.some(n => n.noticeId === pub.noticeId)).toBe(false);
  });

  it('blocks unauthorized citizens from publishing disaster notices', () => {
    const res = service.publishNotice(
      { title: 'Fake Flood', affectedRegion: 'Ward 1', officialSourceAgency: 'Anon' },
      { actorId: 'user_1', role: 'CITIZEN' }
    );
    expect(res.success).toBe(false);
    expect(res.code).toBe('UNAUTHORIZED');
  });
});
