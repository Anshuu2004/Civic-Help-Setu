import { describe, it, expect } from 'vitest';
import { groupReports, publishedAdvisories, urgencyOf, validateReport, draftText } from './scamTriageService.js';

const today = '2026-12-02';
const report = { type: 'agent', date: today, details: 'A caller claimed to be an agent and asked for a fee.' };

describe('validateReport', () => {
  it('accepts a report without any identifier', () => {
    expect(validateReport(report, today).ok).toBe(true);
    expect(draftText(report)).toContain('Evidence I hold: none listed');
  });

  it('lists missing fields', () => {
    expect(validateReport({}, today).errors).toHaveLength(3);
  });

  it.each([
    { date: '2026-12-03' },
    { date: '2026-02-30' },
    { details: 'They gave account 1234 5678 9012' },
    { details: 'My PAN is ABCDE1234F' },
    { evidence: 'The OTP was 445566' },
  ])('rejects %o', (change) => {
    expect(validateReport({ ...report, ...change }, today).ok).toBe(false);
  });
});

describe('urgencyOf', () => {
  it('points physical threats to 112 and lost money to 1930', () => {
    expect(urgencyOf('He said he will hurt my family')[0].call).toBe('112');
    expect(urgencyOf('I paid the fee yesterday')[0].call).toBe('1930');
  });

  it('flags nothing in a plain report', () => {
    expect(urgencyOf(report.details)).toEqual([]);
  });
});

describe('groupReports', () => {
  it('groups near-identical reports of one type', () => {
    const again = { ...report, details: 'Caller claimed to be an agent and asked for a fee!' };
    const otherType = { ...report, type: 'link' };
    const different = { ...report, details: 'A website copied the municipal portal.' };
    const groups = groupReports([report, again, otherType, different]);
    expect(groups.map((group) => group.reports.length)).toEqual([2, 1, 1]);
  });

  it('does not group empty descriptions', () => {
    expect(groupReports([{ type: 'link' }, { type: 'link' }])).toHaveLength(2);
  });
});

describe('publishedAdvisories', () => {
  const advisory = {
    id: 'a1',
    title: 'Fee callers',
    advice: 'Hang up and contact the office.',
    reviewedBy: 'Maintainer',
    reviewedOn: today,
    expiresOn: '2027-01-01',
    sourceUrl: 'https://cyber.example.gov.in/a1',
  };

  it('publishes a reviewed advisory once', () => {
    expect(publishedAdvisories([advisory, { ...advisory }], today)).toHaveLength(1);
  });

  it.each([
    { reviewedBy: '' },
    { sourceUrl: 'https://blog.example.com/' },
    { expiresOn: '2026-12-01' },
    { reviewedOn: '2026-12-03' },
  ])('withholds %o', (change) => {
    expect(publishedAdvisories([{ ...advisory, ...change }], today)).toEqual([]);
  });

  it('withholds conflicting copies', () => {
    expect(publishedAdvisories([advisory, { ...advisory, advice: 'Pay the fee.' }], today)).toEqual([]);
  });
});
