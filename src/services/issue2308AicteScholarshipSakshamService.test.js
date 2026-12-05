import { describe, it, expect } from 'vitest';
import { SAKSHAM_SCHEME, guideSaksham, portalFallback } from './issue2308AicteScholarshipSakshamService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL } from './aicteScholarshipJourneyCore.js';

const OPEN_DAY = new Date('2026-12-05T10:00:00+05:30');
const ELIGIBLE = { disabilityAtLeast40Percent: true, level: 'diploma', entry: 'first-year', instituteAicteApproved: true, incomeWithinLimit: true, gapAtMostTwoYears: true, noOtherAssistance: true };
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;

describe('SAKSHAM record', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    for (const c of SAKSHAM_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/(scholarships|aicte)\.gov\.in\//);
    for (const route of Object.values(SAKSHAM_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const s of SAKSHAM_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/(scholarships|aicte)\.gov\.in\//);
  });

  it('reads the guideline as the 2020-21 one and the instructions page as not read', () => {
    expect(SAKSHAM_SCHEME.guidelineIsCurrent).toBe(false);
    expect(SAKSHAM_SCHEME.sources.find((s) => s.url.includes('aicte.gov.in')).readOn).toBeNull();
  });
});

describe('guideSaksham', () => {
  it('finds no blocker when every listed condition is met, and promises nothing', () => {
    const j = guideSaksham(ELIGIBLE, { now: OPEN_DAY });
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(j.warnings.join(' ')).toMatch(/do not treat it as certain/);
  });

  it('is blocked when the disability is under 40%, the income is over the limit, or the admission year does not fit', () => {
    expect(status(guideSaksham({ ...ELIGIBLE, disabilityAtLeast40Percent: false }, { now: OPEN_DAY }), 'disability-40')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideSaksham({ ...ELIGIBLE, incomeWithinLimit: false }, { now: OPEN_DAY }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideSaksham({ ...ELIGIBLE, entry: 'other' }, { now: OPEN_DAY }), 'admission-year')).toBe(CRITERION_STATUS.NOT_MET);
    expect(guideSaksham({ ...ELIGIBLE, disabilityAtLeast40Percent: false }, { now: OPEN_DAY }).overall).toBe(OVERALL.BLOCKED);
  });

  it('does not ask the girl-only or family-size questions of the other scheme', () => {
    expect(SAKSHAM_SCHEME.criteria.map((c) => c.id)).toEqual(['disability-40', 'admission-year', 'aicte-approved-institute', 'family-income', 'study-gap', 'no-other-assistance']);
  });

  it('keeps the answer to the disability question unknown until it is given', () => {
    const j = guideSaksham({}, { now: OPEN_DAY });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria[0].note).toMatch(/does not ask for the type of disability, a diagnosis or any certificate details/);
  });

  it('removes medical and identity details if they are sent anyway', () => {
    const j = guideSaksham({ ...ELIGIBLE, diagnosis: 'x', disabilityType: 'y', udidNumber: 'z', aadhaarNumber: '1' }, { now: OPEN_DAY });
    expect(j.redactedFields.sort()).toEqual(['aadhaarNumber', 'diagnosis', 'disabilityType', 'udidNumber']);
    expect(JSON.stringify(j)).not.toMatch(/"x"|"y"|"z"/);
  });

  it('gives the years by level and entry', () => {
    expect(guideSaksham({ level: 'degree', entry: 'first-year' }).award.maxYears).toBe(4);
    expect(guideSaksham({ level: 'degree', entry: 'lateral' }).award.maxYears).toBe(3);
    expect(guideSaksham({ level: 'diploma', entry: 'first-year' }).award.maxYears).toBe(3);
    expect(guideSaksham({ level: 'diploma', entry: 'lateral' }).award.maxYears).toBe(2);
  });

  it('does not name a disability document the guideline does not name', () => {
    const doc = guideSaksham(ELIGIBLE, { now: OPEN_DAY }).documents.find((d) => d.id === 'disability-proof');
    expect(doc.issuedBy).toBeNull();
    expect(doc.label).toMatch(/does not name the document/);
  });

  it('uses the renewal documents for a renewal', () => {
    const j = guideSaksham(ELIGIBLE, { now: OPEN_DAY, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.documents.map((d) => d.id)).toEqual(['promotion-proof', 'head-letter']);
    expect(j.nextSteps[0]).toMatch(/Renew on the National Scholarship Portal/);
  });

  it('follows the cycle dates, including the expired cycle', () => {
    expect(guideSaksham(ELIGIBLE, { now: new Date('2026-05-31T12:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(guideSaksham(ELIGIBLE, { now: new Date('2027-01-20T12:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(guideSaksham(ELIGIBLE, { now: new Date('2027-03-01T12:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('has a fallback for when the portal is down', () => {
    expect(portalFallback(SAKSHAM_SCHEME).steps.join(' ')).toMatch(/Do not pay an agent/);
  });
});
