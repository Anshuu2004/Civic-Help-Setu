import { describe, it, expect } from 'vitest';
import { ST_HIGHER_EDUCATION_SCHEME, guideStHigherEducation, portalFallback, printableChecklist } from './issue2313StHigherEducationScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, cyclePhase, sourceFreshness } from './aicteScholarshipJourneyCore.js';

const OPEN_DAY = new Date('2026-12-05T10:00:00+05:30');
const FRESH = {
  route: 'fresh', level: 'graduate', inCoveredGroup: true, instituteOnMinistryList: true, notManagementQuota: true,
  incomeWithinLimit: true, noOtherScholarship: true, instituteType: 'government',
};
const RENEWAL = { ...FRESH, route: 'renewal', satisfactoryPerformance: true };
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;
const guide = guideStHigherEducation;

describe('ST higher education record', () => {
  it('points every rule, document and source at an official https gov.in or nic.in page', () => {
    const official = /^https:\/\/([a-z0-9-]+\.)*(gov|nic)\.in(\/|$)/;
    for (const c of ST_HIGHER_EDUCATION_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/(scholarships\.gov\.in|tribal\.nic\.in)\//);
    for (const route of Object.values(ST_HIGHER_EDUCATION_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/(scholarships\.gov\.in|tribal\.nic\.in)\//);
    for (const s of ST_HIGHER_EDUCATION_SCHEME.sources) expect(s.url).toMatch(official);
  });

  it('says the guideline period has ended, and marks the pages that were not read', () => {
    expect(ST_HIGHER_EDUCATION_SCHEME.guidelineIsCurrent).toBe(false);
    expect(ST_HIGHER_EDUCATION_SCHEME.guidelineVersion).toMatch(/2021-22 to 2025-26/);
    expect(ST_HIGHER_EDUCATION_SCHEME.sources.filter((s) => s.readOn === null).map((s) => s.url)).toEqual([
      'https://tribal.nic.in/downloads/guidelines/Top-Class/Revised265-InstituteListTopClassScholarship2023-24onwards.pdf',
      'https://tribal.nic.in/Grievance/',
      'https://fellowship.tribal.gov.in',
    ]);
    expect(ST_HIGHER_EDUCATION_SCHEME.administeredBy).toMatch(/Ministry of Tribal Affairs/);
    expect(ST_HIGHER_EDUCATION_SCHEME.history).toEqual([]);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(ST_HIGHER_EDUCATION_SCHEME)).toBe(true);
    expect(() => { ST_HIGHER_EDUCATION_SCHEME.cycle.opensOn = '2000-01-01'; }).toThrow();
  });

  it('warns the student that the guideline is out of date, and that the fellowship is not covered', () => {
    const j = guide(FRESH, { now: OPEN_DAY });
    expect(j.warnings.join(' ')).toMatch(/The rules here come from the 2021-22 to 2025-26/);
    expect(j.warnings.join(' ')).toMatch(/National Fellowship for M\.Phil and Ph\.D/);
  });
});

describe('guideStHigherEducation eligibility', () => {
  it('finds no blocker for a fresh graduate or post-graduate student who meets every condition, and never guarantees an award', () => {
    for (const level of ['graduate', 'postgraduate']) {
      const j = guide({ ...FRESH, level }, { now: OPEN_DAY });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
    }
  });

  it('is blocked on each unmet condition', () => {
    expect(status(guide({ ...FRESH, inCoveredGroup: false }, { now: OPEN_DAY }), 'covered-group')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...FRESH, level: 'phd' }, { now: OPEN_DAY }), 'course-level')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...FRESH, level: 'diploma' }, { now: OPEN_DAY }), 'course-level')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...FRESH, instituteOnMinistryList: false }, { now: OPEN_DAY }), 'notified-institute-and-course')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...FRESH, notManagementQuota: false }, { now: OPEN_DAY }), 'not-management-quota')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...FRESH, incomeWithinLimit: false }, { now: OPEN_DAY }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...FRESH, noOtherScholarship: false }, { now: OPEN_DAY }), 'no-other-scholarship')).toBe(CRITERION_STATUS.NOT_MET);
    expect(guide({ ...FRESH, instituteOnMinistryList: false }, { now: OPEN_DAY }).overall).toBe(OVERALL.BLOCKED);
  });

  it('keeps everything unknown until it is answered, and does not take a non-boolean as an answer', () => {
    expect(guide({}, { now: OPEN_DAY }).overall).toBe(OVERALL.INCOMPLETE);
    expect(status(guide({ level: '' }, { now: OPEN_DAY }), 'course-level')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guide({ ...FRESH, inCoveredGroup: 'yes' }, { now: OPEN_DAY }), 'covered-group')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('does not apply the income ceiling to an orphan supported by a guardian, but does if the answer is no', () => {
    const j = guide({ ...FRESH, incomeWithinLimit: false, orphanSupportedByGuardian: true }, { now: OPEN_DAY });
    expect(status(j, 'family-income')).toBe(CRITERION_STATUS.MET);
    expect(status(guide({ ...FRESH, incomeWithinLimit: false, orphanSupportedByGuardian: false }, { now: OPEN_DAY }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('does not ask for the income again at renewal, even if income has risen', () => {
    const j = guide({ ...RENEWAL, incomeWithinLimit: false }, { now: OPEN_DAY, application: { isRenewal: true, hasPriorAward: true } });
    expect(status(j, 'family-income')).toBe(CRITERION_STATUS.MET);
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.mode).toBe('renewal');
  });

  it('asks a renewal for satisfactory performance, and a fresh application does not need it', () => {
    expect(status(guide({ ...RENEWAL, satisfactoryPerformance: false }, { now: OPEN_DAY }), 'renewal-performance')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...RENEWAL, satisfactoryPerformance: undefined }, { now: OPEN_DAY }), 'renewal-performance')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guide(FRESH, { now: OPEN_DAY }), 'renewal-performance')).toBe(CRITERION_STATUS.MET);
    expect(status(guide({ ...FRESH, route: undefined }, { now: OPEN_DAY }), 'renewal-performance')).toBe(CRITERION_STATUS.UNKNOWN);
  });
});

describe('guideStHigherEducation documents and award', () => {
  it('lists the fresh documents and the shorter renewal list', () => {
    expect(guide(FRESH, { now: OPEN_DAY }).documents.map((d) => d.id)).toEqual(['photograph', 'st-or-pvtg-certificate', 'income-certificate', 'fee-receipt', 'bank-passbook', 'qualifying-marksheet', 'bonafide']);
    expect(guide(RENEWAL, { now: OPEN_DAY, application: { isRenewal: true, hasPriorAward: true } }).documents.map((d) => d.id)).toEqual(['fee-receipt', 'bank-passbook', 'last-marksheet', 'bonafide']);
  });

  it('names the issuing authority where the guideline does, and leaves it null where it does not', () => {
    const docs = guide(FRESH, { now: OPEN_DAY }).documents;
    expect(docs.find((d) => d.id === 'fee-receipt').issuedBy).toBe('Institute');
    expect(docs.find((d) => d.id === 'photograph').issuedBy).toBeNull();
  });

  it('flags the document the FAQ contradicts itself about', () => {
    const passbook = guide(FRESH, { now: OPEN_DAY }).documents.find((d) => d.id === 'bank-passbook');
    expect(passbook.label).toMatch(/follow the portal form/);
  });

  it('gives each benefit component separately, with the tuition ceiling for private institutes only', () => {
    const gov = guide({ instituteType: 'government' }).award;
    const priv = guide({ instituteType: 'private' }).award;
    expect(gov.components.map((c) => c.id)).toEqual(['tuition-and-admission-fee', 'books-and-stationery', 'stipend', 'computer-and-accessories']);
    expect(gov.components[0].ceilingPerYearRupees).toBeNull();
    expect(priv.components[0].ceilingPerYearRupees).toBe(250000);
    expect(gov.components[1].amountPerYearRupees).toBe(5000);
    expect(gov.components[2].amountPerMonthRupees).toBe(3000);
    expect(gov.components[3].amountOneTimeRupees).toBe(45000);
    expect(gov.amountPerYearRupees).toBeNull();
    expect(guide({}).award.components[0].ceilingPerYearRupees).toBeNull();
  });

  it('keeps the portal totals (Rs. 86,000 fresh, Rs. 41,000 renewal) consistent with the components', () => {
    const c = guide({}).award.components;
    const fresh = c[1].amountPerYearRupees + c[2].amountPerMonthRupees * 12 + c[3].amountOneTimeRupees;
    expect(fresh).toBe(86000);
    expect(fresh - c[3].amountOneTimeRupees).toBe(41000);
    expect(guide({}).award.note).toMatch(/Rs\. 86,000 for a fresh student and Rs\. 41,000 for a renewal/);
  });
});

describe('guideStHigherEducation cycle', () => {
  it('uses the dates listed for 2026-27', () => {
    expect(ST_HIGHER_EDUCATION_SCHEME.cycle).toMatchObject({ opensOn: '2026-06-01', studentApplicationUntil: '2026-12-31', defectCorrectionUntil: '2027-01-15', instituteVerificationUntil: '2027-01-15', officerVerificationUntil: '2027-01-31' });
  });

  it('follows the phase boundaries in India time', () => {
    const phase = (iso) => guide(FRESH, { now: new Date(iso) }).cycle.phase;
    expect(phase('2026-05-31T23:59:00+05:30')).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(phase('2026-06-01T00:00:00+05:30')).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-12-31T23:59:00+05:30')).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2027-01-01T00:00:00+05:30')).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(phase('2027-01-16T00:00:00+05:30')).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(phase('2027-02-01T00:00:00+05:30')).toBe(CYCLE_PHASES.CLOSED);
  });

  it('shows the application as open with 26 days left on the day of verification', () => {
    const j = guide(FRESH, { now: OPEN_DAY });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(j.cycle.daysLeft).toBe(26);
  });

  it('never shows an expired cycle as open', () => {
    const j = guide(FRESH, { now: new Date('2027-06-01T10:00:00+05:30') });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(j.cycle.windows.student).toBe(false);
  });

  it('moves to not announced when a reviewed change clears the dates, and keeps the old ones in the history', () => {
    const next = applyReviewedChange(ST_HIGHER_EDUCATION_SCHEME, { cycle: { label: 'Academic Year 2027-28', opensOn: null, studentApplicationUntil: null, defectCorrectionUntil: null, instituteVerificationUntil: null, officerVerificationUntil: null } }, { author: 'a', reviewer: 'b', reason: 'new year, no dates yet', verifiedOn: '2027-04-01', sourceUrl: 'https://scholarships.gov.in/All-Scholarships' });
    expect(next.version).toBe(2);
    expect(next.history[0].before.cycle.opensOn).toBe('2026-06-01');
    expect(guide(FRESH, { now: new Date('2027-04-02T10:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(cyclePhase(next.cycle, new Date('2027-04-02T10:00:00+05:30')).phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
  });
});

describe('guideStHigherEducation privacy and support', () => {
  it('never asks for or keeps the Aadhaar number, bank details or the certificate', () => {
    const j = guide({ ...FRESH, aadhaarNumber: '123412341234', bankAccount: '9988776655', caste: 'x' }, { now: OPEN_DAY });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'bankAccount', 'caste']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|9988776655/);
    expect(j.warnings.join(' ')).toMatch(/mandatory to register/);
  });

  it('states that the decision is not guaranteed', () => {
    const w = guide(FRESH, { now: OPEN_DAY }).warnings.join(' ');
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/its decision is final/);
  });

  it('warns when the record is stale', () => {
    expect(sourceFreshness(ST_HIGHER_EDUCATION_SCHEME, new Date('2027-07-01T10:00:00+05:30')).fresh).toBe(false);
  });

  it('prints a checklist and has a fallback for when the portal is down', () => {
    expect(printableChecklist(guide(FRESH, { now: OPEN_DAY }))).toMatch(/Documents/);
    expect(portalFallback(ST_HIGHER_EDUCATION_SCHEME).officialPages).toHaveLength(8);
  });
});

describe('scheme wording', () => {
  const text = (options) => {
    const j = guide(FRESH, options);
    return [j.disclaimer, ...j.nextSteps].join(' ');
  };

  it('names this scheme\'s own portal and decision maker, not the AICTE or default wording', () => {
    const open = text({ now: new Date('2026-12-05T10:00:00+05:30') });
    const renewal = text({ now: new Date('2026-12-05T10:00:00+05:30'), application: { isRenewal: true, hasPriorAward: true } });
    for (const t of [open, renewal]) {
      expect(t).not.toMatch(/AICTE|promotion certificate/);
      expect(t).toMatch(/National Scholarship Portal/);
    }
    expect(open).toMatch(/Only the Ministry of Tribal Affairs can decide/);
    expect(renewal).toMatch(/renewal applicant/);
  });
});
