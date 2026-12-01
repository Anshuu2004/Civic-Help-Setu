import { describe, it, expect } from 'vitest';
import {
  HANDOVER_REASONS,
  redactHandoverNotes,
  createHumanSupportHandoverPacket,
} from './civicAssistanceHandoverService';

describe('Civic Assistance Handover to Human Support (#1898)', () => {
  it('redacts 12-digit IDs and 10-digit phone numbers from handover notes', () => {
    const clean = redactHandoverNotes('Call 9876543210 regarding ID 1234 5678 9012');
    expect(clean).toContain('[REDACTED-PHONE]');
    expect(clean).toContain('[REDACTED-ID]');
    expect(clean).not.toContain('9876543210');
  });

  it('creates a structured handover packet for human support', () => {
    const packet = createHumanSupportHandoverPacket({
      serviceCategory: 'Pension Renewal',
      preferredLanguage: 'hi',
      reason: HANDOVER_REASONS.ACCESSIBILITY_ASSISTANCE,
      summary: 'Citizen needs screen-reader friendly form walk-through.',
      attemptedSteps: ['Opened Pension Portal', 'Checked Eligibility'],
      consentGranted: true,
    });

    expect(packet.handoverId).toMatch(/^HND-/);
    expect(packet.status).toBe('QUEUED_FOR_AGENT');
    expect(packet.preferredLanguage).toBe('hi');
    expect(packet.consentGranted).toBe(true);
  });

  it('throws when serviceCategory or reason is invalid', () => {
    expect(() => createHumanSupportHandoverPacket({})).toThrow(/valid serviceCategory and reason/);
  });
});
