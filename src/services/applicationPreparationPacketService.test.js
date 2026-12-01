import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildApplicationPreparationPacket,
  formatPrintablePacketText,
  migrateLegacyPacketDraft,
  publishOfficialPacketTemplate,
  getPacketAuditLog,
  clearPreparationPacketsForTesting,
} from './applicationPreparationPacketService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-dom-1',
    name: 'Domicile Certificate',
    department: 'Revenue Department',
    jurisdiction: 'Maharashtra',
    officialUrl: 'https://aaplesarkar.mahaonline.gov.in',
    lastVerified: '2026-10-15',
    fees: 'INR 33.60',
    timeline: '15 days',
    documents: ['Proof of Residence', 'Self-Declaration Form'],
    steps: ['Register on Aaple Sarkar', 'Upload documents and pay fee'],
  },
];

describe('applicationPreparationPacketService', () => {
  beforeEach(() => {
    clearPreparationPacketsForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('builds a printable packet separating official facts from user checklist and notes', () => {
    const packet = buildApplicationPreparationPacket({
      serviceId: 'svc-dom-1',
      checkedDocuments: ['Proof of Residence'],
      citizenNotes: 'Carry two photocopies to the Tahsil counter.',
      services: SAMPLE_SERVICES,
    });

    expect(packet.officialSection.isOfficial).toBe(true);
    expect(packet.officialSection.lastVerified).toBe('2026-10-15');
    expect(packet.userSection.isOfficial).toBe(false);
    expect(packet.userSection.readinessPercent).toBe(50);

    const text = formatPrintablePacketText(packet);
    expect(text).toContain('APPLICATION PREPARATION PACKET');
    expect(text).toContain('[x] Proof of Residence');
    expect(text).toContain('[ ] Self-Declaration Form');
    expect(text).toContain('CITIZEN NOTES (UNOFFICIAL / USER-ENTERED)');
  });

  it('migrates legacy drafts, rejects PII/OTPs, and enforces admin auth on template updates', () => {
    const migrated = migrateLegacyPacketDraft({
      serviceId: 'svc-dom-1',
      checkedDocuments: ['Proof of Residence'],
      citizenNotes: 'My OTP=123456',
    });
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.citizenNotes).toBe('');

    expect(() =>
      buildApplicationPreparationPacket({
        serviceId: 'svc-dom-1',
        citizenNotes: 'Aadhaar 1234 5678 9012',
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/Aadhaar/i);

    expect(() =>
      publishOfficialPacketTemplate({
        serviceId: 'svc-dom-1',
        officialGuidanceNote: 'Citizen cannot publish',
        actor: { role: 'citizen' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/not permitted/i);

    const updated = publishOfficialPacketTemplate({
      serviceId: 'svc-dom-1',
      officialGuidanceNote: 'Original residence proof required at verification.',
      actor: { role: 'maintainer' },
      services: SAMPLE_SERVICES,
    });
    expect(updated.serviceId).toBe('svc-dom-1');
    expect(getPacketAuditLog({ actor: { role: 'admin' } }).length).toBe(1);
  });
});
