import { describe, it, expect } from 'vitest';
import { FACILITIES, describeOffice, facilityStatus, findOffices, officeStates } from './facilityDirectoryService.js';

const offices = [
  {
    id: 'a',
    name: 'Alpha Office',
    state: 'Delhi',
    city: 'New Delhi',
    pincode: '110001',
    accessibility: { wheelchairRamp: true, elevator: null },
    auditMetadata: { reviewDate: '2026-01-01', sourceUrl: 'https://example.gov.in' },
  },
  { id: 'b', name: 'Beta Office', state: 'Maharashtra', city: 'Mumbai', accessibility: { wheelchairRamp: false } },
];

describe('facilityDirectoryService', () => {
  it('keeps present, absent and unknown apart', () => {
    expect(facilityStatus(true)).toBe('present');
    expect(facilityStatus(false)).toBe('absent');
    expect(facilityStatus(null)).toBe('unknown');
    expect(facilityStatus(undefined)).toBe('unknown');
  });

  it('filters by state, text and need', () => {
    expect(findOffices({ state: 'Delhi' }, offices).map((o) => o.id)).toEqual(['a']);
    expect(findOffices({ query: 'mumbai' }, offices).map((o) => o.id)).toEqual(['b']);
    expect(findOffices({ query: '110001' }, offices).map((o) => o.id)).toEqual(['a']);
    expect(findOffices({ needs: ['wheelchairRamp'] }, offices).map((o) => o.id)).toEqual(['a']);
  });

  it('never lets an unknown facility satisfy a need', () => {
    expect(findOffices({ needs: ['elevator'] }, offices)).toEqual([]);
  });

  it('ignores unrecognised needs and returns empty on no match', () => {
    expect(findOffices({ needs: ['teleport'] }, offices)).toHaveLength(2);
    expect(findOffices({ query: 'zzz' }, offices)).toEqual([]);
  });

  it('marks old or missing review dates as stale', () => {
    expect(describeOffice(offices[0], new Date('2026-02-01')).isStale).toBe(false);
    expect(describeOffice(offices[0], new Date('2027-02-01')).isStale).toBe(true);
    expect(describeOffice(offices[1]).isStale).toBe(true);
    expect(describeOffice(offices[1]).facilities).toHaveLength(FACILITIES.length);
  });

  it('reads the curated offices', () => {
    expect(officeStates().length).toBeGreaterThan(0);
    expect(findOffices().length).toBeGreaterThan(0);
  });
});
