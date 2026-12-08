import { describe, it, expect } from 'vitest';
import {
  CYCLE_STATES,
  INSTRUMENT_TYPES,
  NOT_STATED,
  STATUS,
  applyReviewedChange,
  canCallCashScholarship,
  classifyDirectoryRecord,
  compareSchemes,
  createStore,
  evaluateCycle,
  evaluateScheme,
  findSensitiveIdentifiers,
  guidedFilters,
  instrumentLabel,
  isOfficialUrl,
  istDay,
  parseDay,
  pickCycle,
  printableComparison,
  verifyAuditLog,
} from './issue2334SchemeComparisonService.js';
import { SCHOLARSHIP_DIRECTORY } from '../data/scholarshipDirectoryData.js';
import { SCHEME_COMPARISON_RECORDS } from '../data/issue2334SchemeComparisonData.js';

// TEST DATA ONLY. Nothing below is a real scheme, deadline, amount or contact. example.gov.in is a placeholder host.
const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2099-01-15');
const CYCLE_A = Object.freeze({
  academicYear: '2098-99', state: 'closed', noticeUrl: 'https://example.gov.in/test-data/notice-a', noticePublishedOn: '2098-06-01',
  lastVerifiedOn: '2099-01-10', deadline: '2098-11-30', reviewStatus: 'approved',
});
const CYCLE_B = Object.freeze({
  academicYear: '2099-00', state: 'open', noticeUrl: 'https://example.gov.in/test-data/notice-b', noticePublishedOn: '2099-01-02',
  lastVerifiedOn: '2099-01-10', deadline: '2099-02-28', reviewStatus: 'approved',
});
const SCHEME = Object.freeze({
  id: 't1', name: 'TEST DATA scheme', administeringBody: 'TEST DATA body', instrumentType: 'fee_waiver', cashPayment: 'no',
  sourceUrl: 'https://example.gov.in/test-data/scheme', publishedOn: '2099-01-01', lastVerifiedOn: '2099-01-10', reviewStatus: 'approved',
  benefitSummary: 'Test data benefit.', eligibilitySummary: 'Test data eligibility.', cycles: [CYCLE_A, CYCLE_B],
});
const evalScheme = (f, now = NOW) => evaluateScheme({ ...SCHEME, ...f }, now);

describe('dates', () => {
  it('parses only real calendar days and reads the Indian day', () => {
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('2099-2-1')).toBeNull();
    expect(istDay(new Date('2099-01-14T18:30:00Z'))).toBe('2099-01-15');
    expect(istDay(new Date('2099-01-14T18:29:59Z'))).toBe('2099-01-14');
    expect(() => istDay('nope')).toThrow();
  });
});

describe('instrument types are never conflated', () => {
  it('keeps scholarship, fee waiver, fellowship and loan subsidy separate', () => {
    for (const k of ['scholarship', 'fee_reimbursement', 'fee_waiver', 'stipend', 'fellowship', 'loan_interest_subsidy', 'loan_guarantee', 'other_assistance']) expect(INSTRUMENT_TYPES[k]).toBeTruthy();
    expect(new Set(Object.values(INSTRUMENT_TYPES)).size).toBe(Object.keys(INSTRUMENT_TYPES).length);
  });
  it('calls a scheme a cash scholarship only with the type, a yes, and a quoted official rule', () => {
    const base = { instrumentType: 'scholarship', cashPayment: 'yes', instrumentBasis: { quote: 'Test data quote.', sourceUrl: 'https://example.gov.in/rule' } };
    expect(canCallCashScholarship(base)).toBe(true);
    expect(canCallCashScholarship({ ...base, cashPayment: 'not_stated' })).toBe(false);
    expect(canCallCashScholarship({ ...base, instrumentBasis: { quote: '', sourceUrl: base.instrumentBasis.sourceUrl } })).toBe(false);
    expect(canCallCashScholarship({ ...base, instrumentBasis: { quote: 'q', sourceUrl: 'https://example.com/rule' } })).toBe(false);
    expect(canCallCashScholarship({ ...base, instrumentType: 'fee_waiver' })).toBe(false);
    expect(canCallCashScholarship(null)).toBe(false);
  });
  it('labels an unconfirmed scholarship without saying cash', () => {
    expect(instrumentLabel({ instrumentType: 'scholarship', cashPayment: 'not_stated' })).toMatch(/not confirmed/);
    expect(instrumentLabel({ instrumentType: 'fellowship' })).toBe('Fellowship');
    expect(instrumentLabel({ instrumentType: 'loan_interest_subsidy' })).not.toMatch(/scholarship/i);
    expect(instrumentLabel({})).toMatch(/not stated/);
  });
  it('rejects a cash-scholarship claim that has no official rule behind it', () => {
    const ev = evalScheme({ instrumentType: 'scholarship', cashPayment: 'yes' });
    expect(ev.status).toBe(STATUS.INVALID);
    expect(ev.reasons).toContain('cash_scholarship_claim_without_official_rule');
  });
  it('classifies repo directory benefits as unconfirmed hints and flags name/benefit mismatches', () => {
    const byId = Object.fromEntries(SCHOLARSHIP_DIRECTORY.map((r) => [r.id, classifyDirectoryRecord(r)]));
    expect(byId.sch_post_matric_sc_st.suggestedTypes).toEqual(expect.arrayContaining(['fee_reimbursement', 'stipend']));
    expect(byId.sch_post_matric_sc_st.flags).toContain('mixed_instruments');
    expect(byId.sch_post_matric_sc_st.flags).toContain('name_says_scholarship_but_benefits_are_not');
    expect(byId.sch_karnataka_ssp_post_matric.suggestedTypes).toContain('fee_waiver');
    expect(byId.sch_inspire_dst.suggestedTypes).toContain('scholarship');
    for (const c of Object.values(byId)) {
      expect(c.cashConfirmed).toBe(false);
      expect(c.basis).toBe('repo_directory_unconfirmed');
    }
    expect(classifyDirectoryRecord({ name: 'x', benefits: { odd: 1 } }).flags).toContain('unmapped_benefit_fields');
    expect(classifyDirectoryRecord(undefined).suggestedTypes).toEqual([]);
  });
});

describe('source freshness and review', () => {
  it('is current with an official source, approval and recent verification', () => {
    const ev = evalScheme({});
    expect(ev.status).toBe(STATUS.CURRENT);
    expect(ev.showAsCurrent).toBe(true);
  });
  it('is invalid without a source or with a non-https source', () => {
    expect(evalScheme({ sourceUrl: '' }).reasons).toContain('missing_source');
    expect(evalScheme({ sourceUrl: 'http://example.gov.in/a' }).reasons).toContain('source_not_https');
    expect(evalScheme({ sourceUrl: undefined }).showAsCurrent).toBe(false);
  });
  it('is invalid without a last-verified date, owner, or type, and for future or reversed dates', () => {
    expect(evalScheme({ lastVerifiedOn: undefined }).reasons).toContain('missing_or_invalid_last_verified_date');
    expect(evalScheme({ administeringBody: '' }).reasons).toContain('missing_administering_body');
    expect(evalScheme({ instrumentType: 'cash_grant' }).reasons).toContain('missing_or_unknown_instrument_type');
    expect(evalScheme({ cashPayment: 'maybe' }).reasons).toContain('missing_or_invalid_cash_payment');
    expect(evalScheme({ lastVerifiedOn: '2099-01-16' }).reasons).toContain('verified_in_future');
    expect(evalScheme({ publishedOn: '2099-01-16', lastVerifiedOn: '2099-01-16' }).reasons).toContain('published_in_future');
    expect(evalScheme({ lastVerifiedOn: '2098-12-31' }).reasons).toContain('verified_before_published');
    expect(evalScheme({ publishedOn: '2099-02-30' }).reasons).toContain('invalid_published_date');
    expect(evaluateScheme(null, NOW).status).toBe(STATUS.INVALID);
  });
  it('allows an unstated publication date but says so', () => {
    const ev = evalScheme({ publishedOn: null });
    expect(ev.status).toBe(STATUS.CURRENT);
    expect(ev.reasons).toContain('publication_date_not_stated');
  });
  it('never shows an unreviewed record as current', () => {
    expect(evalScheme({ reviewStatus: 'pending_review' }).status).toBe(STATUS.UNVERIFIED);
    expect(evalScheme({ reviewStatus: undefined }).showAsCurrent).toBe(false);
  });
  it('never shows a record from a non-official domain as current, including look-alikes', () => {
    expect(evalScheme({ sourceUrl: 'https://example.com/a' }).status).toBe(STATUS.UNOFFICIAL_SOURCE);
    expect(evalScheme({ sourceUrl: 'https://fakegov.in/a' }).status).toBe(STATUS.UNOFFICIAL_SOURCE);
    expect(evalScheme({ sourceUrl: 'https://gov.in.evil.com/a' }).status).toBe(STATUS.UNOFFICIAL_SOURCE);
    expect(isOfficialUrl('https://a.b.nic.in/x')).toBe(true);
    expect(isOfficialUrl('not a url')).toBe(false);
  });
  it('is stale one day after the 90-day limit, not at it', () => {
    expect(evalScheme({ lastVerifiedOn: '2099-01-10' }, at('2099-04-10')).status).toBe(STATUS.CURRENT);
    expect(evalScheme({ lastVerifiedOn: '2099-01-10' }, at('2099-04-11')).status).toBe(STATUS.STALE);
    expect(evaluateScheme({ ...SCHEME }, at('2099-01-20'), { maxRuleAgeDays: 5 }).status).toBe(STATUS.STALE);
  });
  it('keeps the shipped PM-Vidyalaxmi record out of the current list', () => {
    const rec = SCHEME_COMPARISON_RECORDS.find((r) => r.id === 'pm_vidyalaxmi');
    const ev = evaluateScheme(rec, at('2026-12-05'));
    expect(ev.showAsCurrent).toBe(false);
    expect(ev.status).toBe(STATUS.UNOFFICIAL_SOURCE);
    expect(rec.publishedOn).toBeNull();
    expect(rec.instrumentType).toBe('loan_interest_subsidy');
    expect(canCallCashScholarship(rec)).toBe(false);
    expect(findSensitiveIdentifiers(JSON.stringify(rec))).toEqual([]);
  });
});

describe('shipped source-linked records', () => {
  const ASOF = at('2026-12-05');
  it('records a source, a last-verified date and an explicit publication status for every record', () => {
    expect(SCHEME_COMPARISON_RECORDS.length).toBeGreaterThanOrEqual(10);
    const ids = SCHEME_COMPARISON_RECORDS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of SCHEME_COMPARISON_RECORDS) {
      expect(r.sourceUrl).toMatch(/^https:\/\//);
      expect(parseDay(r.lastVerifiedOn)).toBe('2026-12-05');
      expect(r.publishedOn === null || parseDay(r.publishedOn)).toBeTruthy();
      expect(INSTRUMENT_TYPES[r.instrumentType]).toBeTruthy();
    }
  });
  it('shows none of them as current, because no second reviewer has approved them', () => {
    const c = compareSchemes(SCHEME_COMPARISON_RECORDS, ASOF);
    expect(c.rows).toHaveLength(0);
    expect(c.withheld).toHaveLength(SCHEME_COMPARISON_RECORDS.length);
    expect(SCHEME_COMPARISON_RECORDS.every((r) => r.reviewStatus === 'pending_review')).toBe(true);
  });
  it('never states a cash scholarship, and keeps scholarships, fellowships, stipends and loan subsidy apart', () => {
    expect(SCHEME_COMPARISON_RECORDS.some((r) => canCallCashScholarship(r))).toBe(false);
    expect(SCHEME_COMPARISON_RECORDS.every((r) => r.cashPayment === 'not_stated')).toBe(true);
    const types = new Set(SCHEME_COMPARISON_RECORDS.map((r) => r.instrumentType));
    for (const t of ['scholarship', 'fellowship', 'stipend', 'loan_interest_subsidy', 'other_assistance']) expect(types.has(t)).toBe(true);
    const byId = Object.fromEntries(SCHEME_COMPARISON_RECORDS.map((r) => [r.id, r]));
    expect(byId.nsp_icar_jrf_srf.instrumentType).toBe('fellowship');
    expect(byId.ugc_net_jrf.instrumentType).toBe('fellowship');
    expect(byId.nsp_isi_kolkata_stipend.instrumentType).toBe('stipend');
    expect(byId.nsp_beedi_cine_post_matric.instrumentType).toBe('other_assistance');
  });
  it('records no deadline where two official pages disagreed or the notice was unclear', () => {
    const byId = Object.fromEntries(SCHEME_COMPARISON_RECORDS.map((r) => [r.id, r]));
    expect(byId.nsp_pm_usp_csss.cycles).toEqual([]);
    expect(byId.nsp_pm_usp_csss.sourceNotes.join(' ')).toMatch(/CONFLICT/);
    expect(byId.inspire_she.cycles).toEqual([]);
  });
  it('would show them only after approval, and then as stale once verification is old', () => {
    const approved = { ...SCHEME_COMPARISON_RECORDS.find((r) => r.id === 'nsp_nmms'), sourceUrl: 'https://scholarships.gov.in/All-Scholarships', reviewStatus: 'approved' };
    expect(evaluateScheme(approved, ASOF).status).toBe(STATUS.CURRENT);
    expect(evaluateScheme(approved, at('2027-03-05')).status).toBe(STATUS.CURRENT);
    expect(evaluateScheme(approved, at('2027-03-06')).status).toBe(STATUS.STALE);
  });
  it('holds no sensitive identifiers', () => {
    expect(findSensitiveIdentifiers(JSON.stringify(SCHEME_COMPARISON_RECORDS))).toEqual([]);
  });
});

describe('cycles, deadlines and timeline states', () => {
  const cyc = (f, now = NOW) => evaluateCycle({ ...CYCLE_B, ...f }, now);
  it('models every timeline state', () => {
    expect(CYCLE_STATES).toEqual(['not_announced', 'open', 'defect_pending', 'institute_verification_pending', 'selected', 'sanctioned', 'payment_pending', 'closed', 'grievance']);
    for (const s of CYCLE_STATES.filter((x) => x !== 'not_announced')) expect(cyc({ state: s, deadline: '2099-02-28' }).status).toBe(STATUS.CURRENT);
    expect(cyc({ state: 'bogus' }).status).toBe(STATUS.INVALID);
    expect(cyc({ academicYear: '' }).reasons).toContain('missing_academic_year');
  });
  it('treats not announced as unknown, never a made-up date', () => {
    const c = evaluateCycle({ academicYear: '2099-00', state: 'not_announced' }, NOW);
    expect(c.display).toBe('Not announced');
    expect(c.deadline).toBeNull();
    expect(c.deadlineShown).toBe(false);
  });
  it('keeps the deadline day open to its last millisecond and closed the next day', () => {
    const last = at('2099-02-28', '23:59:59');
    expect(cyc({ deadline: '2099-02-28', lastVerifiedOn: '2099-02-27' }, last).state).toBe('open');
    expect(cyc({ deadline: '2099-02-28', lastVerifiedOn: '2099-02-27' }, last).daysLeft).toBe(0);
    const after = cyc({ deadline: '2099-02-28', lastVerifiedOn: '2099-02-27' }, at('2099-03-01', '00:00:00'));
    expect(after.state).toBe('closed');
    expect(after.reasons).toContain('deadline_passed');
    expect(after.display).toMatch(/passed/);
  });
  it('closes a defect-pending cycle past its deadline but leaves later states alone', () => {
    const late = at('2099-03-05');
    expect(cyc({ state: 'defect_pending', lastVerifiedOn: '2099-03-01' }, late).state).toBe('closed');
    expect(cyc({ state: 'payment_pending', lastVerifiedOn: '2099-03-01' }, late).state).toBe('payment_pending');
  });
  it('shows no deadline without an official notice, notice date, or verification date', () => {
    for (const f of [{ noticeUrl: '' }, { noticeUrl: 'https://example.com/n' }, { noticePublishedOn: undefined }, { lastVerifiedOn: undefined }]) {
      const c = cyc(f);
      expect(c.status).toBe(STATUS.UNVERIFIED);
      expect(c.deadlineShown).toBe(false);
      expect(c.display).toBe(NOT_STATED);
    }
  });
  it('does not show a deadline from an unreviewed, stale or future-dated cycle', () => {
    expect(cyc({ reviewStatus: 'draft' }).status).toBe(STATUS.UNVERIFIED);
    const atLimit = cyc({ lastVerifiedOn: '2099-01-14' }, at('2099-02-13'));
    expect(atLimit.status).toBe(STATUS.CURRENT);
    expect(atLimit.deadlineShown).toBe(true);
    const stale2 = cyc({ lastVerifiedOn: '2099-01-13' }, at('2099-02-13'));
    expect(stale2.status).toBe(STATUS.STALE);
    expect(stale2.deadlineShown).toBe(false);
    expect(cyc({ noticePublishedOn: '2099-01-16' }).status).toBe(STATUS.INVALID);
  });
  it('says the deadline is not stated when the notice carries none, and flags a malformed one', () => {
    expect(cyc({ deadline: null }).display).toMatch(/not stated/);
    const bad = cyc({ deadline: '2099-02-31' });
    expect(bad.reasons).toContain('invalid_deadline');
    expect(bad.deadlineShown).toBe(false);
  });
  it('assumes no extension, and honours one only with its own official notice', () => {
    const base = { deadline: '2099-01-10', lastVerifiedOn: '2099-01-14', state: 'open' };
    expect(cyc({ ...base, extensionAnnounced: false }).state).toBe('closed');
    const noNotice = cyc({ ...base, extensionAnnounced: true, extendedDeadline: '2099-01-31' });
    expect(noNotice.state).toBe('closed');
    expect(noNotice.reasons).toContain('extension_without_official_notice');
    const ok = cyc({ ...base, extensionAnnounced: true, extendedDeadline: '2099-01-31', extensionNoticeUrl: 'https://example.gov.in/ext', extensionNoticeOn: '2099-01-09' });
    expect(ok.state).toBe('open');
    expect(ok.deadline).toBe('2099-01-31');
    expect(ok.extension.noticeUrl).toBe('https://example.gov.in/ext');
  });
  it('picks cycles by academic year and by fresh or renewal track', () => {
    expect(pickCycle(SCHEME, {}).academicYear).toBe('2099-00');
    expect(pickCycle(SCHEME, { academicYear: '2098-99' }).academicYear).toBe('2098-99');
    expect(pickCycle(SCHEME, { academicYear: '2097-98' })).toBeNull();
    const tracked = { cycles: [{ ...CYCLE_B, track: 'fresh' }, { ...CYCLE_B, academicYear: '2098-99', track: 'renewal' }] };
    expect(pickCycle(tracked, { track: 'renewal' }).academicYear).toBe('2098-99');
    expect(pickCycle(tracked, { track: 'fresh' }).academicYear).toBe('2099-00');
    expect(pickCycle({}, {})).toBeNull();
  });
});

describe('comparison output', () => {
  it('keeps instruments separate and never shows a withheld scheme as current', () => {
    const schemes = [
      SCHEME,
      { ...SCHEME, id: 't2', name: 'TEST DATA fellowship', instrumentType: 'fellowship' },
      { ...SCHEME, id: 't3', name: 'TEST DATA loan', instrumentType: 'loan_interest_subsidy' },
      { ...SCHEME, id: 't4', reviewStatus: 'draft' },
      { ...SCHEME, id: 't5', publishedOn: '2097-01-01', lastVerifiedOn: '2098-01-01' },
      { ...SCHEME, id: 't6', sourceUrl: '' },
    ];
    const c = compareSchemes(schemes, NOW);
    expect(c.rows.map((r) => r.id)).toEqual(['t1', 't2', 't3']);
    expect(Object.keys(c.byInstrument).sort()).toEqual(['fee_waiver', 'fellowship', 'loan_interest_subsidy']);
    expect(c.withheld.map((w) => w.status).sort()).toEqual([STATUS.INVALID, STATUS.STALE, STATUS.UNVERIFIED]);
    expect(c.rows.every((r) => r.cashScholarship === false)).toBe(true);
    expect(c.rows[0].portalUnavailableFallback.length).toBeGreaterThan(0);
  });
  it('filters by instrument type and academic year, and reports no cycle as not stated', () => {
    const c = compareSchemes([SCHEME, { ...SCHEME, id: 't2', instrumentType: 'fellowship' }], NOW, { instrumentType: 'fellowship', academicYear: '2097-98' });
    expect(c.rows).toHaveLength(1);
    expect(c.rows[0].cycle.display).toBe(NOT_STATED);
    expect(c.rows[0].cycle.deadline).toBeNull();
  });
  it('fills missing facts with the not-stated text instead of guessing', () => {
    const c = compareSchemes([{ ...SCHEME, benefitSummary: '', eligibilitySummary: undefined, renewalSummary: null, publishedOn: null }], NOW);
    expect(c.rows[0].benefit).toBe(NOT_STATED);
    expect(c.rows[0].eligibility).toBe(NOT_STATED);
    expect(c.rows[0].renewal).toBe(NOT_STATED);
    expect(c.rows[0].publishedOn).toMatch(/Not stated/);
  });
  it('withholds a duplicate profile id instead of listing it twice', () => {
    const c = compareSchemes([SCHEME, { ...SCHEME, name: 'copy' }], NOW);
    expect(c.rows).toHaveLength(1);
    expect(c.withheld[0].reasons).toContain('duplicate_id');
  });
  it('prints source and dates on every line and never promises payment', () => {
    const lines = printableComparison(compareSchemes([SCHEME, { ...SCHEME, id: 't9', reviewStatus: 'draft' }], NOW));
    expect(lines[0]).toMatch(/not a guarantee/);
    expect(lines[1]).toContain('https://example.gov.in/test-data/scheme');
    expect(lines[1]).toContain('verified 2099-01-10');
    expect(lines.join('\n')).toMatch(/Withheld: TEST DATA scheme \(unverified: not_reviewed\)/);
    expect(printableComparison(compareSchemes([], NOW))[1]).toMatch(/No scheme is currently verified/);
  });
  it('compares two cycles of the same scheme with different deadlines', () => {
    const a = compareSchemes([SCHEME], NOW, { academicYear: '2098-99' });
    const b = compareSchemes([SCHEME], NOW, { academicYear: '2099-00' });
    expect(a.rows[0].cycle.deadline).toBe('2098-11-30');
    expect(a.rows[0].cycle.state).toBe('closed');
    expect(b.rows[0].cycle.deadline).toBe('2099-02-28');
  });
});

describe('privacy of the guided flow', () => {
  it('accepts only the allowed answers', () => {
    expect(guidedFilters({ goal: 'fellowship', academicYear: '2099-00', track: 'renewal' })).toEqual({ instrumentType: 'fellowship', academicYear: '2099-00', track: 'renewal' });
    expect(guidedFilters()).toEqual({ instrumentType: undefined, academicYear: undefined, track: undefined });
  });
  it('refuses Aadhaar, bank, OTP, password, caste, religion and disability answers', () => {
    for (const key of ['aadhaar', 'bankAccount', 'otp', 'password', 'caste', 'religion', 'disability']) expect(() => guidedFilters({ [key]: 'x' })).toThrow(/not accepted/);
    expect(() => guidedFilters({ studyLevel: '1234 5678 9012' })).toThrow(/sensitive/);
    expect(() => guidedFilters({ studyLevel: 'otp: 123456' })).toThrow(/sensitive/);
    expect(() => guidedFilters({ studyLevel: 'caste: x' })).toThrow(/sensitive/);
    expect(() => guidedFilters({ goal: 'cash' })).toThrow(/goal/);
    expect(() => guidedFilters({ track: 'both' })).toThrow(/track/);
    expect(() => guidedFilters({ academicYear: '2099' })).toThrow(/academicYear/);
  });
  it('detects sensitive patterns', () => {
    expect(findSensitiveIdentifiers('call 9876543210')).toContain('phone_like');
    expect(findSensitiveIdentifiers('a@b.in')).toContain('email');
    expect(findSensitiveIdentifiers('SBIN0001234')).toContain('ifsc_like');
    expect(findSensitiveIdentifiers('undergraduate')).toEqual([]);
    expect(findSensitiveIdentifiers(5)).toEqual([]);
  });
});

describe('reviewed changes and audit trail', () => {
  const change = (store, over = {}) => applyReviewedChange(store, { id: 't1', fields: { name: 'TEST DATA scheme', sourceUrl: 'https://example.gov.in/a', instrumentType: 'fee_waiver' }, proposer: 'editor-1', reviewer: 'reviewer-1', reason: 'test', now: NOW, ...over });
  it('needs a different reviewer and allowed fields', () => {
    const s = createStore();
    expect(() => change(s, { reviewer: 'editor-1' })).toThrow(/different/);
    expect(() => change(s, { fields: { reviewStatus: 'approved' } })).toThrow(/not allowed/);
    expect(() => change(s, { reason: '' })).toThrow(/reason/);
    expect(() => change(s, { fields: { benefitSummary: 'send otp: 123' } })).toThrow(/sensitive/);
  });
  it('records before and after for a rule change and a year transition, and the log verifies', () => {
    let s = change(createStore());
    s = change(s, { fields: { cycles: [CYCLE_B] }, reason: 'new academic year' });
    s = change(s, { fields: { instrumentType: 'stipend' }, reason: 'rule amended' });
    expect(s.schemes.t1.version).toBe(3);
    expect(s.schemes.t1.history[2].diffs[0]).toEqual({ field: 'instrumentType', from: 'fee_waiver', to: 'stipend' });
    expect(s.schemes.t1.history[1].diffs[0].field).toBe('cycles');
    expect(s.auditLog.map((e) => e.action)).toEqual(['created', 'updated', 'updated']);
    expect(verifyAuditLog(s)).toEqual({ ok: true, brokenAt: null });
  });
  it('detects an edited audit entry', () => {
    const s = change(change(createStore()), { reason: 'again' });
    const tampered = { ...s, auditLog: [{ ...s.auditLog[0], reason: 'changed later' }, s.auditLog[1]] };
    expect(verifyAuditLog(tampered)).toEqual({ ok: false, brokenAt: 1 });
  });
});
