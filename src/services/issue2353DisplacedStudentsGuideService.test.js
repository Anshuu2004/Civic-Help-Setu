import { describe, it, expect } from 'vitest';
import {
  FACT_STATUS,
  addStudentProfile,
  buildGuide,
  continuationFromDirectory,
  createProgress,
  discoveryResult,
  evaluateFact,
  findSensitiveIdentifiers,
  isOfficialUrl,
  istDay,
  parseDay,
  printableGuide,
  recordAnswer,
  validateChangeHistory,
} from './issue2353DisplacedStudentsGuideService.js';
import { DISPLACED_STUDENT_FACTS } from '../data/displacedStudentsGuideData.js';

// TEST DATA ONLY. Not a real notice, rule or date. example.gov.in is a placeholder host.
const FACT = Object.freeze({
  id: 'test-fact',
  topic: 'relaxed_rule',
  statement: 'TEST DATA relaxation statement.',
  programmeOwner: 'TEST DATA owner',
  sourceUrl: 'https://example.gov.in/test-data',
  sourcePublishedOn: '2099-01-01',
  lastVerifiedOn: '2099-01-10',
  verification: 'read_in_full',
  inForce: 'confirmed',
  validUntil: '2099-03-31',
  changeHistory: [{ version: 1, on: '2099-01-10', note: 'test' }],
});
const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2099-01-15');
const status = (over, now = NOW) => evaluateFact({ ...FACT, ...over }, now).status;

describe('dates', () => {
  it('parses only real calendar days', () => {
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('2099-2-3')).toBeNull();
    expect(parseDay(null)).toBeNull();
  });
  it('uses the IST calendar day', () => {
    expect(istDay(new Date('2099-01-15T18:29:59Z'))).toBe('2099-01-15');
    expect(istDay(new Date('2099-01-15T18:30:00Z'))).toBe('2099-01-16');
    expect(() => istDay('nope')).toThrow(TypeError);
  });
});

describe('evaluateFact', () => {
  it('shows a fully verified in-window fact as current', () => {
    const ev = evaluateFact(FACT, NOW);
    expect(ev.status).toBe(FACT_STATUS.CURRENT);
    expect(ev.showAsCurrent).toBe(true);
  });
  it('treats validUntil day as valid to its end and closed the next day', () => {
    const fresh = { lastVerifiedOn: '2099-03-25' };
    expect(status(fresh, at('2099-03-31', '23:59:59'))).toBe('current');
    expect(status(fresh, at('2099-04-01', '00:00:00'))).toBe('historical');
  });
  it('treats a fact with no event window as open but still subject to freshness', () => {
    expect(status({ validUntil: null })).toBe('current');
  });
  it('goes stale after 30 days since verification and not before', () => {
    expect(status({}, at('2099-02-09'))).toBe('current');
    expect(status({}, at('2099-02-10'))).toBe('stale');
  });
  it('treats notices whose continued force is unknown or ended as past, never current', () => {
    const unknown = evaluateFact({ ...FACT, inForce: 'unknown', validUntil: null }, NOW);
    expect(unknown.status).toBe('historical');
    expect(unknown.reasons).toContain('in_force_not_confirmed');
    expect(status({ inForce: 'ended' })).toBe('historical');
    expect(status({ inForce: undefined, validUntil: null })).toBe('historical');
  });
  it('never shows a fact whose document was not read in full', () => {
    const ev = evaluateFact({ ...FACT, verification: 'listing_only' }, NOW);
    expect(ev.status).toBe('unverified');
    expect(ev.showAsCurrent).toBe(false);
  });
  it('is unverified without publication or verification date', () => {
    expect(status({ sourcePublishedOn: null })).toBe('unverified');
    expect(status({ lastVerifiedOn: null })).toBe('unverified');
  });
  it('is invalid with a missing, non-https or non-official source', () => {
    expect(status({ sourceUrl: '' })).toBe('invalid');
    expect(status({ sourceUrl: 'http://example.gov.in/x' })).toBe('invalid');
    expect(status({ sourceUrl: 'https://fakegov.in/x' })).toBe('invalid');
    expect(status({ sourceUrl: 'https://gov.in.evil.com/x' })).toBe('invalid');
    expect(isOfficialUrl('https://cbse.gov.in/x')).toBe(true);
  });
  it('is invalid for missing owner, malformed or future or reversed dates', () => {
    expect(status({ programmeOwner: '' })).toBe('invalid');
    expect(status({ validUntil: '2099-13-01' })).toBe('invalid');
    expect(status({ sourcePublishedOn: '2099-01-20' })).toBe('invalid');
    expect(status({ lastVerifiedOn: '2099-01-30' })).toBe('invalid');
    expect(status({ lastVerifiedOn: '2098-12-01' })).toBe('invalid');
  });
  it('rejects an unknown topic', () => {
    expect(status({ topic: 'cash_grant' })).toBe('invalid');
  });
});

describe('guide', () => {
  it('separates current, historical, stale and withheld', () => {
    const facts = [
      FACT,
      { ...FACT, id: 'old', validUntil: '2099-01-01' },
      { ...FACT, id: 'stale', lastVerifiedOn: '2098-12-10', sourcePublishedOn: '2098-12-01' },
      { ...FACT, id: 'unread', verification: 'listing_only' },
    ];
    const g = buildGuide(at('2099-01-20'), { facts });
    expect(g.current.map((r) => r.fact.id)).toEqual(['test-fact']);
    expect(g.historical.map((r) => r.fact.id)).toEqual(['old']);
    expect(g.stale.map((r) => r.fact.id)).toEqual(['stale']);
    expect(g.withheld.map((r) => r.fact.id)).toEqual(['unread']);
  });
  it('reports deadlines and amounts as not announced and relaxation as unverified when none is current', () => {
    const g = buildGuide(NOW, { facts: [] });
    expect(g.notAnnounced.deadline).toMatch(/Not announced/);
    expect(g.notAnnounced.benefitAmount).toMatch(/Not stated/);
    expect(g.notAnnounced.eligibilityRelaxation).toMatch(/No currently verified relaxation/);
  });
  it('drops the relaxation warning only when a verified relaxation is current', () => {
    expect(buildGuide(NOW, { facts: [FACT] }).notAnnounced.eligibilityRelaxation).toBeNull();
    expect(buildGuide(NOW, { facts: [{ ...FACT, verification: 'listing_only' }] }).notAnnounced.eligibilityRelaxation).not.toBeNull();
  });
  it('filters by topic', () => {
    const g = buildGuide(NOW, { facts: [FACT, { ...FACT, id: 'b', topic: 'continuation' }], topic: 'continuation' });
    expect(g.current.map((r) => r.fact.id)).toEqual(['b']);
  });
  it('contains the journey, counsellor checklist and anti-fraud warnings', () => {
    const g = buildGuide(NOW, { facts: [] });
    expect(g.journey.length).toBeGreaterThan(0);
    expect(g.counsellorChecklist.join(' ')).toMatch(/Aadhaar/);
    expect(g.antiFraud.join(' ')).toMatch(/fee/);
  });
  it('prints source and dates for current lines and labels past ones', () => {
    const text = printableGuide(at('2099-01-20'), { facts: [FACT, { ...FACT, id: 'old', validUntil: '2099-01-01' }] }).join('\n');
    expect(text).toContain('https://example.gov.in/test-data');
    expect(text).toContain('verified 2099-01-10');
    expect(text).toContain('PAST, not current');
  });
  it('prints a no-current-rule line when nothing is verified', () => {
    expect(printableGuide(NOW, { facts: [] }).join('\n')).toContain('No verified, current rule');
  });
});

describe('shipped data', () => {
  it('shows nothing as current because no shipped notice is confirmed to still be in force', () => {
    const g = buildGuide(new Date());
    expect(g.current).toEqual([]);
    expect(g.notAnnounced.eligibilityRelaxation).not.toBeNull();
  });
  it('every shipped record has a source, an owner and a valid change history', () => {
    for (const f of DISPLACED_STUDENT_FACTS) {
      expect(isOfficialUrl(f.sourceUrl)).toBe(true);
      expect(f.programmeOwner).toBeTruthy();
      expect(validateChangeHistory(f).ok).toBe(true);
    }
  });
  it('records the 2023 Manipur notices as read in full yet not current', () => {
    const read = DISPLACED_STUDENT_FACTS.filter((f) => f.verification === 'read_in_full');
    expect(read.map((f) => f.id)).toContain('cohsem-2023-09-13-fee-exemption-displaced');
    const g = buildGuide(at('2026-12-06'));
    expect(g.current).toEqual([]);
    expect(g.historical.map((r) => r.fact.id)).toContain('cohsem-2023-09-06-displaced-students-steps');
    expect(g.historical.map((r) => r.fact.id)).toContain('cohsem-2023-07-19-migration-certificate');
  });
  it('the migration certificate window closed on 30 November 2023', () => {
    const f = DISPLACED_STUDENT_FACTS.find((x) => x.id === 'cohsem-2023-07-19-migration-certificate');
    expect(f.validUntil).toBe('2023-11-30');
    const probe = { ...f, inForce: 'confirmed', lastVerifiedOn: '2023-11-29' };
    expect(evaluateFact(probe, at('2023-11-30', '23:00:00')).status).toBe('current');
    expect(evaluateFact(probe, at('2023-12-01', '00:30:00')).status).toBe('historical');
  });
  it('does not copy bank, account or helpdesk details from notices', () => {
    const text = JSON.stringify(DISPLACED_STUDENT_FACTS);
    expect(text).not.toMatch(/IFSC|BARB|A\/C|9402406318|79030200000186/i);
  });
  it('keeps the 2018 precedent historical even if it were fully verified', () => {
    const f = DISPLACED_STUDENT_FACTS.find((x) => x.id === 'cbse-kerala-floods-2018-precedent');
    expect(evaluateFact({ ...f, verification: 'read_in_full', sourcePublishedOn: '2018-08-25', lastVerifiedOn: '2026-12-01' }, at('2026-12-05')).status).toBe('historical');
  });
  it('does not call any shipped record a cash scholarship', () => {
    const text = JSON.stringify(DISPLACED_STUDENT_FACTS);
    expect(text).not.toMatch(/cash scholarship|₹/i);
  });
  it('flags directory renewal data as stale when its verification is old', () => {
    const rows = continuationFromDirectory(at('2099-01-15'));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.status === 'stale')).toBe(true);
    expect(rows.every((r) => r.showAsCurrent === false)).toBe(true);
  });
});

describe('validateChangeHistory', () => {
  it('rejects missing history, version gaps, bad dates and missing notes', () => {
    expect(validateChangeHistory({}).ok).toBe(false);
    expect(validateChangeHistory({ changeHistory: [{ version: 2, on: '2099-01-01', note: 'x' }] }).ok).toBe(false);
    expect(validateChangeHistory({ changeHistory: [{ version: 1, on: 'bad', note: 'x' }] }).ok).toBe(false);
    expect(validateChangeHistory({ changeHistory: [{ version: 1, on: '2099-01-01', note: '' }] }).ok).toBe(false);
  });
});

describe('discovery flow and privacy', () => {
  it('detects sensitive identifiers', () => {
    expect(findSensitiveIdentifiers('1234 5678 9012')).toContain('aadhaar_like');
    expect(findSensitiveIdentifiers('a@b.in')).toContain('email');
    expect(findSensitiveIdentifiers('otp 123456')).toContain('otp_or_password');
    expect(findSensitiveIdentifiers('Asha')).toEqual([]);
  });
  it('keeps separate profiles and refuses duplicate labels', () => {
    let p = createProgress();
    p = addStudentProfile(p, 'Elder child');
    p = addStudentProfile(p, 'Younger child');
    expect(p.profiles.map((x) => x.id)).toEqual(['profile-1', 'profile-2']);
    expect(() => addStudentProfile(p, '  elder   CHILD ')).toThrow(/already exists/);
  });
  it('refuses empty and identifier-like labels', () => {
    expect(() => addStudentProfile(createProgress(), '  ')).toThrow();
    expect(() => addStudentProfile(createProgress(), '123456789012')).toThrow(/sensitive/);
  });
  it('accepts only listed answers and unknown questions are refused', () => {
    let p = addStudentProfile(createProgress(), 'A');
    expect(() => recordAnswer(p, 'profile-1', 'need', 'my aadhaar is 1')).toThrow(/listed choices/);
    expect(() => recordAnswer(p, 'profile-1', 'phone', 'x')).toThrow(/Unknown question/);
    expect(() => recordAnswer(p, 'profile-9', 'need', 'replace_documents')).toThrow(/Unknown profile/);
    p = recordAnswer(p, 'profile-1', 'need', 'replace_documents');
    expect(p.profiles[0].answers.need).toBe('replace_documents');
  });
  it('answers for one student do not change another', () => {
    let p = addStudentProfile(addStudentProfile(createProgress(), 'A'), 'B');
    p = recordAnswer(p, 'profile-1', 'need', 'replace_documents');
    expect(p.profiles[1].answers).toEqual({});
  });
  it('returns a non-binding guide for the chosen need', () => {
    let p = addStudentProfile(createProgress(), 'A');
    p = recordAnswer(p, 'profile-1', 'need', 'scholarship_renewal');
    const r = discoveryResult(p, 'profile-1', NOW, { facts: [FACT, { ...FACT, id: 'c', topic: 'continuation' }] });
    expect(r.nonBinding).toBe(true);
    expect(r.disclaimer).toMatch(/not an eligibility decision/);
    expect(r.guide.current.map((x) => x.fact.id)).toEqual(['c']);
    expect(() => discoveryResult(p, 'nope', NOW)).toThrow();
  });
});
