import { describe, it, expect, beforeEach } from 'vitest';
import { DocumentExpiryCalendarService } from './documentExpiryCalendarService.js';

describe('DocumentExpiryCalendarService (#1529)', () => {
  let calendar;

  beforeEach(() => {
    calendar = new DocumentExpiryCalendarService();
  });

  it('tracks document expirations and generates scheduled renewal warnings', () => {
    const today = new Date();
    const expirySoon = new Date(today.getTime() + 15 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const doc = calendar.registerDocument({
      documentName: 'Commercial Driving Licence',
      issuingAuthority: 'Delhi Transport Department',
      expiryDate: expirySoon,
      reminderDaysBefore: [30, 15, 7]
    });

    expect(doc.docId).toMatch(/^DOC-EXP-[A-F0-9]{12}$/);

    const alerts = calendar.evaluateReminders(today);
    expect(alerts.length).toBe(1);
    expect(alerts[0].status).toBe('RENEWAL_DUE');
    expect(alerts[0].daysRemaining).toBeLessThanOrEqual(15);
  });

  it('flags already expired documents with critical alerts', () => {
    calendar.registerDocument({
      documentName: 'Income Certificate',
      expiryDate: '2026-01-01'
    });

    const alerts = calendar.evaluateReminders(new Date('2026-06-01'));
    expect(alerts.length).toBe(1);
    expect(alerts[0].status).toBe('EXPIRED');
    expect(alerts[0].message).toContain('Immediate renewal required');
  });
});
