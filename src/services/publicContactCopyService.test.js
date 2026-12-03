import { describe, it, expect, vi } from 'vitest';
import {
  copyPublicContactValue,
  extractEligiblePublicContacts
} from './publicContactCopyService.js';

describe('publicContactCopyService (#1951)', () => {
  it('extracts eligible phone, email, and URL fields and excludes hidden/private contacts', () => {
    const service = {
      id: 'birth-certificate',
      publicHelpline: '1800-111-2222',
      publicEmail: 'helpdesk@example.gov.in',
      officialLink: 'https://portal.example.gov.in/birth',
      privatePhone: '9999988888',
      internalEmail: 'staff-only@internal.gov.in',
      officialSources: [
        { name: 'Public Portal', url: 'https://www.crstn.org/birth_death_tn/crs' },
        { name: 'Hidden Source', url: 'https://internal.admin.local', visibility: 'private' }
      ],
      publicContacts: [
        { type: 'phone', label: 'Citizen Desk', value: '044-2222-3333' },
        { type: 'email', label: 'Private Escalation', value: 'officer@private.local', isPrivate: true }
      ]
    };

    const contacts = extractEligiblePublicContacts(service);
    expect(contacts.map((c) => [c.type, c.value])).toEqual([
      ['phone', '1800-111-2222'],
      ['email', 'helpdesk@example.gov.in'],
      ['url', 'https://portal.example.gov.in/birth'],
      ['url', 'https://www.crstn.org/birth_death_tn/crs'],
      ['phone', '044-2222-3333']
    ]);

    const serialized = JSON.stringify(contacts);
    expect(serialized).not.toContain('9999988888');
    expect(serialized).not.toContain('staff-only@internal.gov.in');
    expect(serialized).not.toContain('internal.admin.local');
    expect(serialized).not.toContain('officer@private.local');
  });

  it('handles missing/invalid inputs and clipboard denial gracefully', async () => {
    expect(extractEligiblePublicContacts(null)).toEqual([]);
    expect(extractEligiblePublicContacts('invalid')).toEqual([]);

    const emptyCopy = await copyPublicContactValue('   ', { writeText: vi.fn() });
    expect(emptyCopy.ok).toBe(false);
    expect(emptyCopy.fallbackRequired).toBe(true);

    const writeText = vi.fn().mockResolvedValue(undefined);
    const okRes = await copyPublicContactValue('  1800-111-2222  ', { writeText });
    expect(okRes.ok).toBe(true);
    expect(okRes.copiedValue).toBe('1800-111-2222');
    expect(writeText).toHaveBeenCalledWith('1800-111-2222');

    const deniedClipboard = {
      writeText: vi.fn().mockRejectedValue(new Error('NotAllowedError'))
    };
    const deniedRes = await copyPublicContactValue('helpdesk@example.gov.in', deniedClipboard);
    expect(deniedRes.ok).toBe(false);
    expect(deniedRes.fallbackRequired).toBe(true);
    expect(deniedRes.message).toContain('select and copy');

    const missingRes = await copyPublicContactValue('https://example.gov.in', null);
    expect(missingRes.ok).toBe(false);
    expect(missingRes.fallbackRequired).toBe(true);
  });
});
