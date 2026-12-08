import { describe, it, expect } from 'vitest';
import {
  bookingAmountRange,
  buildGuide,
  buildStages,
  guideStatus,
  listGaps,
  printableGuide,
  projectListingGate,
  supersessionNotes,
} from './issue2443PmayU2AhpService.js';
import { checkSourceUrl } from './issue2441PmayU2OverviewService.js';
import { PMAY_U2_RECORDS } from '../data/issue2441PmayU2OverviewData.js';
import { PMAY_U2_AHP_RECORDS, AHP_STAGES, CROSS_REFERENCES, FRAUD_WARNING, VERIFIED_ON } from '../data/issue2443PmayU2AhpData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const NOW = at('2026-12-07');
const allFacts = PMAY_U2_AHP_RECORDS.flatMap((r) => Object.entries(r.facts).map(([k, f]) => ({ rec: r, key: k, f })));

// TEST DATA ONLY: placeholder host, names and dates; not a real project or notice.
const project = (over = {}) => ({
  name: 'TEST DATA project',
  city: 'Testville',
  state: 'Testland',
  agencyName: 'TEST DATA agency',
  model: 'private',
  approvalStatus: 'whitelisted',
  reraRegistrationChecked: true,
  noticeUrl: 'https://example.gov.in/notice',
  noticeDate: '2099-03-01',
  registrationUrl: 'https://example.gov.in/register',
  opensOn: '2099-03-05',
  closesOn: '2099-03-31',
  ...over,
});
const T = at('2099-03-10');

describe('researched records', () => {
  it('has four records and at least 40 sourced facts', () => {
    expect(PMAY_U2_AHP_RECORDS).toHaveLength(4);
    expect(allFacts.length).toBeGreaterThanOrEqual(40);
  });
  it('gives every fact provenance on an official host', () => {
    for (const { rec, key, f } of allFacts) {
      const label = `${rec.id}.${key}`;
      expect(checkSourceUrl(f.sourceUrl).ok, label).toBe(true);
      expect(f.quote.trim().split(/\s+/).length, label).toBeLessThanOrEqual(25);
      expect(f.locator, label).toBeTruthy();
      expect(f.lastVerifiedOn, label).toBe(VERIFIED_ON);
      expect(f.publishedOn === null ? Boolean(f.publicationBasis) : /^\d{4}-\d{2}(-\d{2})?$/.test(f.publishedOn), label).toBe(true);
    }
  });
  it('is pending review with no window announced and no project named as open', () => {
    for (const r of PMAY_U2_AHP_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.opensOn).toBeNull();
      expect(r.vertical).toBe('AHP');
    }
  });
  it('does not repeat overview text and cross-references existing ids', () => {
    const ahp = PMAY_U2_RECORDS.find((r) => r.id === 'pmay-u2-ahp').facts;
    const values = new Set(Object.values(ahp).map((f) => f.value));
    expect(allFacts.every((x) => !values.has(x.f.value))).toBe(true);
    const ids = new Set(PMAY_U2_RECORDS.map((r) => r.id));
    for (const ref of CROSS_REFERENCES.filter((c) => c.file.includes('issue2441'))) for (const id of ref.recordIds) expect(ids.has(id), id).toBe(true);
  });
  it('records the SOP-versus-guidelines differences as caveats', () => {
    const fields = supersessionNotes(PMAY_U2_AHP_RECORDS).map((n) => n.field).sort();
    expect(fields).toEqual(['bookingRange', 'incomeUpload', 'rhvTimingGuidelines', 'rhvTimingSop']);
  });
  it('lists what is not stated instead of inventing a rule', () => {
    const gaps = listGaps(PMAY_U2_AHP_RECORDS).map((g) => g.topic);
    expect(gaps.some((t) => /cancellation and refund/.test(t))).toBe(true);
    expect(gaps.some((t) => /draw or lottery/.test(t))).toBe(true);
    expect(listGaps(PMAY_U2_AHP_RECORDS).every((g) => g.status === 'unverified')).toBe(true);
  });
});

describe('status and guide', () => {
  it('never shows the guide as open', () => {
    const s = guideStatus(PMAY_U2_AHP_RECORDS, NOW);
    expect(s.showAsOpen).toBe(false);
    expect(s.label).toBe('no_open_window_announced');
    expect(s.explanation).toMatch(/registration is not an allotment/);
  });
  it('orders records, carries gaps and withholds stale facts', () => {
    const g = buildGuide(PMAY_U2_AHP_RECORDS, NOW);
    expect(g.records[0].id).toBe('pmay-u2-ahp-discovery');
    expect(g.records.find((r) => r.id === 'pmay-u2-ahp-booking-allotment').gaps).toHaveLength(3);
    const old = buildGuide(PMAY_U2_AHP_RECORDS, at('2027-06-01'));
    expect(old.records.every((r) => r.facts.length === 0)).toBe(true);
  });
});

describe('stages keep registration apart from allotment', () => {
  it('flags exactly one stage as allotment, and it comes after booking and construction', () => {
    const stages = buildStages(PMAY_U2_AHP_RECORDS, AHP_STAGES, NOW);
    const allot = stages.filter((s) => s.isAllotment);
    expect(allot).toHaveLength(1);
    expect(allot[0].id).toBe('allotment');
    const idx = (id) => stages.findIndex((s) => s.id === id);
    expect(idx('apply')).toBeLessThan(idx('allotment'));
    expect(idx('booking')).toBeLessThan(idx('allotment'));
    expect(stages.find((s) => s.id === 'apply').meaning).toMatch(/not an allotment/);
    expect(stages.every((s) => s.state === 'shown')).toBe(true);
  });
  it('surfaces the voucher-timing caveat on the voucher stage', () => {
    const v = buildStages(PMAY_U2_AHP_RECORDS, AHP_STAGES, NOW).find((s) => s.id === 'voucher-and-later');
    expect(v.facts.filter((f) => f.caveat).length).toBeGreaterThanOrEqual(2);
  });
  it('withholds stages when stale and throws on a missing reference', () => {
    expect(buildStages(PMAY_U2_AHP_RECORDS, AHP_STAGES, at('2027-06-01')).every((s) => s.state === 'withheld')).toBe(true);
    expect(() => buildStages(PMAY_U2_AHP_RECORDS, [{ order: 1, id: 'x', title: 'x', where: 'x', refs: [['pmay-u2-ahp-discovery', 'nope']] }], NOW)).toThrow(/missing fact/);
  });
});

describe('projectListingGate', () => {
  it('shows a link as open only with a dated notice, official hosts, approval, RERA check and a window containing today', () => {
    const r = projectListingGate(project(), T);
    expect(r.showRegistrationLink).toBe(true);
    expect(r.openForRegistration).toBe(true);
    expect(r.status).toBe('open');
    expect(r.daysToClose).toBe(21);
  });
  it('needs a project-level notice', () => {
    for (const bad of [{ noticeUrl: undefined }, { noticeUrl: 'http://example.gov.in/n' }, { noticeUrl: 'https://example.com/n' }, { noticeDate: undefined }, { noticeDate: '2099-04-01' }]) {
      const r = projectListingGate(project(bad), T);
      expect(r.showRegistrationLink).toBe(false);
      expect(r.status).toBe('not_publishable');
    }
  });
  it('needs an official registration host and a checked RERA registration and an approved project', () => {
    expect(projectListingGate(project({ registrationUrl: 'https://bit.ly/x' }), T).showRegistrationLink).toBe(false);
    expect(projectListingGate(project({ reraRegistrationChecked: false }), T).reasons).toContain('rera_registration_not_checked');
    expect(projectListingGate(project({ approvalStatus: 'listed' }), T).reasons).toContain('project_not_yet_whitelisted_or_sanctioned');
  });
  it('never calls a project open without a dated window, and closes it after the closing day', () => {
    const noWindow = projectListingGate(project({ opensOn: undefined, closesOn: undefined }), T);
    expect(noWindow.status).toBe('listed_no_window');
    expect(noWindow.openForRegistration).toBe(false);
    expect(projectListingGate(project(), at('2099-04-01')).showRegistrationLink).toBe(false);
    expect(projectListingGate(project(), at('2099-03-01')).status).toBe('upcoming');
    expect(projectListingGate(project({ closesOn: '2099-03-01' }), T).reasons).toContain('closes_before_opens');
    expect(projectListingGate(project({ closesOn: undefined }), T).reasons).toContain('incomplete_window_dates');
  });
  it('rejects unknown fields and identifiers', () => {
    expect(() => projectListingGate({ ...project(), aadhaar: '1' }, T)).toThrow(/not accepted/);
    expect(() => projectListingGate(project({ name: 'call 9876543210' }), T)).toThrow(/identifiers/);
    expect(() => projectListingGate(project({ agencyName: 'a@b.com' }), T)).toThrow(/identifiers/);
  });
});

describe('bookingAmountRange', () => {
  it('applies 5 to 10 percent and states no refund rule', () => {
    const r = bookingAmountRange(100000);
    expect([r.minimum, r.maximum]).toEqual([5000, 10000]);
    expect(r.refundRuleStated).toBe(false);
    expect(r.notice).toMatch(/not responsible for reimbursing/);
  });
  it('rejects bad amounts', () => {
    for (const bad of [0, -1, NaN, Infinity, '100', 2e8, null]) expect(() => bookingAmountRange(bad)).toThrow();
  });
});

describe('printable sheet', () => {
  it('prints locators, caveats, gaps and the fraud warning', () => {
    const text = printableGuide(PMAY_U2_AHP_RECORDS, NOW, FRAUD_WARNING).join('\n');
    expect(text).toMatch(/not an approval, a booking or an application/);
    expect(text).toMatch(/CAVEAT:/);
    expect(text).toMatch(/NOT STATED \(cancellation and refund of booking money\)/);
    expect(text).toMatch(/awaiting maintainer review/);
    expect(FRAUD_WARNING).toMatch(/does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee/);
  });
});
