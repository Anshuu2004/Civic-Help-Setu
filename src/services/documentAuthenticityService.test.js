import { describe, it, expect } from 'vitest';
import { DOCUMENT_CHANNELS } from '../data/documentChannels.js';
import { channelFor, scamReport } from './documentAuthenticityService.js';

const today = '2026-12-01';
const record = { document: 'PAN', authority: 'Tax office', url: 'https://tax.example.gov.in/', checkedOn: today };
const status = (records, day = today) => channelFor(records, 'pan', day).status;

describe('channelFor', () => {
  it('has a usable government link for every seeded document', () => {
    DOCUMENT_CHANNELS.forEach((item) => expect(channelFor(DOCUMENT_CHANNELS, item.document, today).status).toBe('ok'));
  });

  it('reports a document with no record as missing', () => {
    expect(status([])).toBe('missing');
  });

  it('turns stale on day 181', () => {
    expect(status([record], '2027-05-30')).toBe('ok');
    expect(status([record], '2027-05-31')).toBe('stale');
  });

  it.each([
    { url: 'http://tax.example.gov.in/' },
    { url: 'https://tax-gov.in/' },
    { url: 'https://tax.gov.in.example.com/' },
    { authority: ' ' },
    { checkedOn: '2026-12-02' },
    { checkedOn: '2026-02-30' },
  ])('shows no link for %o', (change) => {
    const result = channelFor([{ ...record, ...change }], 'PAN', today);
    expect(result).toEqual({ status: 'invalid' });
  });

  it('shows no link when records point to different sites', () => {
    const other = { ...record, url: 'https://other.example.gov.in/' };
    expect(channelFor([record, other], 'PAN', today)).toEqual({ status: 'conflicting' });
  });

  it('uses the newest review of the same site', () => {
    const old = { ...record, checkedOn: '2025-01-01' };
    expect(channelFor([old, record], 'PAN', today)).toEqual({ status: 'ok', record });
  });
});

describe('scamReport', () => {
  const report = { type: 'agent', when: today, details: 'A caller offered to fix my card for a fee.' };

  it('prepares a report', () => {
    expect(scamReport(report, today).text).toContain('A caller offered');
  });

  it('lists every missing field', () => {
    expect(scamReport({}, today).errors).toHaveLength(3);
  });

  it.each(['My number is 1234 5678 9012', 'PAN ABCDE1234F', 'The OTP is 445566', 'password: hunter2'])(
    'refuses sensitive text: %s',
    (details) => {
      expect(scamReport({ ...report, details }, today).ok).toBe(false);
    }
  );

  it('allows mentioning an OTP without writing it, and refuses a future date', () => {
    expect(scamReport({ ...report, details: 'They asked me for an OTP.' }, today).ok).toBe(true);
    expect(scamReport({ ...report, when: '2026-12-02' }, today).ok).toBe(false);
  });
});
