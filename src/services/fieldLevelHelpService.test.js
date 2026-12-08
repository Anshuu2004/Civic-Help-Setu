import { describe, it, expect, beforeEach } from 'vitest';
import { FieldLevelHelpService } from './fieldLevelHelpService';

describe('FieldLevelHelpService', () => {
  let service;

  beforeEach(() => {
    service = new FieldLevelHelpService();
  });

  it('registers and retrieves comprehensive field-level help', () => {
    service.registerFieldHelp('khatauni_khasra_no', {
      fieldLabel: 'Khasra / Plot Number',
      shortHint: 'Enter the exact plot parcel number registered in the Tehsil land records.',
      statutoryReference: 'UP Revenue Code 2006, Sec 31',
      examples: ['Plot No. 142/1', 'Khata 88'],
      commonMistakes: ['Do not include boundary survey marks or letters.'],
      vernacularHelp: {
        hi: 'तहसील भूलेख खतौनी में दर्ज सटीक खसरा अथवा गाटा संख्या दर्ज करें।'
      }
    });

    const enHelp = service.getFieldHelp('khatauni_khasra_no', 'en');
    expect(enHelp).toBeDefined();
    expect(enHelp.statutoryReference).toBe('UP Revenue Code 2006, Sec 31');
    expect(enHelp.examples).toContain('Plot No. 142/1');

    const hiHelp = service.getFieldHelp('khatauni_khasra_no', 'hi');
    expect(hiHelp.hint).toContain('खसरा अथवा गाटा संख्या');
  });

  it('returns null for uncataloged fields', () => {
    const missing = service.getFieldHelp('non_existent_field');
    expect(missing).toBeNull();
  });
});
