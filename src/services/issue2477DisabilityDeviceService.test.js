import { describe, it, expect } from 'vitest';
import {
  COVERAGE_GAPS,
  FRAUD_WARNING,
  QUOTE_MAX_WORDS,
  WINDOW_STATUS,
  checkQuotesAgainstText,
  documentGuide,
  evaluateSchemePeriod,
  findIntegrityProblems,
  laptopScamNotice,
  listDeviceBenefits,
  printableDeviceGuide,
  repeatBenefitRules,
  reviewDeviceRecord,
  searchRecords,
} from './issue2477DisabilityDeviceService.js';
import { DEVICE_BENEFIT_RECORDS, FETCH_EVIDENCE, LAST_VERIFIED, SAFETY_NOTES } from '../data/issue2477DisabilityDeviceData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => DEVICE_BENEFIT_RECORDS.find((r) => r.id === id);
const words = (t) => t.trim().split(/\s+/).length;

/** A copy of a record with every verification date moved, so date-boundary tests do not depend on the data's own dates. */
const reverified = (record, day) => ({
  ...record,
  lastVerifiedOn: day,
  facts: Object.fromEntries(Object.entries(record.facts).map(([k, f]) => [k, { ...f, lastVerifiedOn: day }])),
});

describe('researched records', () => {
  it('holds five records, all pending review, each with a source, a verification date and a not-read list', () => {
    expect(DEVICE_BENEFIT_RECORDS).toHaveLength(5);
    for (const r of DEVICE_BENEFIT_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.lastVerifiedOn).toBe(LAST_VERIFIED);
      expect(r.notRead.length).toBeGreaterThan(0);
      expect(r.sourceUrl.startsWith('https://')).toBe(true);
    }
  });

  it('every fact carries an official https source, a locator, a short quote, a verification date and a date or a stated basis', () => {
    for (const r of DEVICE_BENEFIT_RECORDS) {
      for (const [name, f] of Object.entries(r.facts)) {
        const label = `${r.id}.${name}`;
        expect(f.sourceUrl, label).toMatch(/^https:\/\/[^/]+\.(gov|nic)\.in\//);
        expect(f.locator.length, label).toBeGreaterThan(5);
        expect(words(f.quote), label).toBeLessThanOrEqual(QUOTE_MAX_WORDS);
        expect(f.lastVerifiedOn, label).toBe(LAST_VERIFIED);
        expect(f.publishedOn != null || Boolean(f.publishedNote), label).toBe(true);
      }
    }
  });

  it('has no integrity problems', () => {
    expect(findIntegrityProblems(DEVICE_BENEFIT_RECORDS, TODAY)).toEqual([]);
  });

  it('at the verification date every fact is shown and none is withheld', () => {
    for (const r of DEVICE_BENEFIT_RECORDS) {
      const v = reviewDeviceRecord(r, TODAY);
      expect(v.withheld, r.id).toEqual([]);
      expect(v.facts.length).toBe(Object.keys(r.facts).length);
    }
  });

  it('records the Top Class grants exactly as the 2025 memorandum words them', () => {
    const f = byId('depwd-top-class-laptop-aids').facts;
    expect(f.laptopGrant.value).toContain('Rs 45,000');
    expect(f.laptopGrant.publishedOn).toBe('2025-09-04');
    expect(f.aidsGrant.value).toContain('Rs 30,000');
    expect(f.aidsGrant.value).toContain('ARJUN');
  });

  it('states no laptop price where no source gave one', () => {
    const adip = byId('adip-laptop-accessible-phone-students').facts;
    expect(adip.amount.value).toMatch(/no rupee amount/i);
    for (const id of ['odisha-ssepd-free-laptop-visually-impaired', 'puducherry-free-laptop-visually-impaired-ug-pg', 'ap-apdascac-laptops-students-with-disabilities']) {
      const all = JSON.stringify(byId(id).facts);
      expect(all, id).not.toMatch(/laptop[^"]{0,40}Rs\s?\d/i);
    }
  });

  it('records the Odisha 31 July date as a Collector-to-Director date, not an applicant deadline', () => {
    const f = byId('odisha-ssepd-free-laptop-visually-impaired').facts.collectorDeadline;
    expect(f.value).toMatch(/not stated as the deadline for the applicant/);
    expect(byId('odisha-ssepd-free-laptop-visually-impaired').application.closesOn).toBeNull();
  });

  it('keeps fetch evidence for official hosts with 64-character digests', () => {
    expect(FETCH_EVIDENCE.length).toBeGreaterThanOrEqual(10);
    for (const e of FETCH_EVIDENCE) {
      expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(e.fetchedOn).toBe(LAST_VERIFIED);
      expect(e.url).toMatch(/^https:\/\/[^/]+\.(gov|nic)\.in\//);
    }
  });

  it('lists what was not found, including tablets', () => {
    expect(COVERAGE_GAPS.join(' ')).toMatch(/Tablets/);
  });
});

describe('route status never overstates', () => {
  it('shows no record as open or ongoing while records are pending review', () => {
    for (const r of DEVICE_BENEFIT_RECORDS) {
      const v = reviewDeviceRecord(r, TODAY);
      expect(v.window.showAsOpen, r.id).toBe(false);
      expect(v.showAsCurrent, r.id).toBe(false);
    }
  });

  it('labels State schemes institution-mediated and national rolling routes unverified', () => {
    expect(reviewDeviceRecord(byId('odisha-ssepd-free-laptop-visually-impaired'), TODAY).window.status).toBe(WINDOW_STATUS.INSTITUTION_MEDIATED);
    expect(reviewDeviceRecord(byId('puducherry-free-laptop-visually-impaired-ug-pg'), TODAY).window.status).toBe(WINDOW_STATUS.INSTITUTION_MEDIATED);
    expect(reviewDeviceRecord(byId('adip-laptop-accessible-phone-students'), TODAY).window.status).toBe(WINDOW_STATUS.UNVERIFIED);
    expect(reviewDeviceRecord(byId('ap-apdascac-laptops-students-with-disabilities'), TODAY).window.status).toBe(WINDOW_STATUS.UNVERIFIED);
    expect(reviewDeviceRecord(byId('depwd-top-class-laptop-aids'), TODAY).window.status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
  });

  it('even an approved rolling route with a dated notice is not shown as current after the scheme period ended', () => {
    const adip = reverified(byId('adip-laptop-accessible-phone-students'), '2026-12-01');
    const approved = {
      ...adip,
      reviewStatus: 'approved',
      application: { ...adip.application, noticeUrl: 'https://depwd.gov.in/en/adip-scheme/', noticeDate: '2026-11-30' },
    };
    const v = reviewDeviceRecord(approved, TODAY);
    expect(v.period.state).toBe('ended');
    expect(v.window.showAsOpen).toBe(false);
    expect(v.window.status).toBe(WINDOW_STATUS.STALE);
    expect(v.window.reasons).toContain('scheme_period_ended');
    expect(v.showAsCurrent).toBe(false);
  });

  it('withholds a route from an approved record with no period when it is fresh, showing it only then', () => {
    const ap = reverified(byId('ap-apdascac-laptops-students-with-disabilities'), '2026-12-01');
    const approved = { ...ap, reviewStatus: 'approved', application: { ...ap.application, noticeUrl: 'https://apdascac.ap.gov.in/Schemes/laptops', noticeDate: '2026-11-30' } };
    expect(reviewDeviceRecord(approved, TODAY).showAsCurrent).toBe(true);
    expect(reviewDeviceRecord(approved, at('2027-03-10')).showAsCurrent).toBe(false);
  });
});

describe('dates in India Standard Time', () => {
  const adip = byId('adip-laptop-accessible-phone-students');

  it('keeps the scheme period alive until 23:59:59 IST on its last day and ends it at midnight', () => {
    expect(evaluateSchemePeriod(adip, new Date('2026-03-31T18:29:59Z')).state).toBe('within_period');
    expect(evaluateSchemePeriod(adip, new Date('2026-03-31T18:30:00Z')).state).toBe('ended');
  });

  it('reports ended on the verification day itself, because the period ended months earlier', () => {
    const p = evaluateSchemePeriod(adip, TODAY);
    expect(p.state).toBe('ended');
    expect(p.message).toMatch(/must not be treated as current/);
  });

  it('says nothing is known when a source states no period', () => {
    expect(evaluateSchemePeriod(byId('odisha-ssepd-free-laptop-visually-impaired'), TODAY).state).toBe('not_stated');
  });

  it('withholds facts once the 90-day verification age is exceeded, with the boundary at IST midnight', () => {
    const r = byId('puducherry-free-laptop-visually-impaired-ug-pg');
    const last = reviewDeviceRecord(r, new Date('2027-03-07T18:29:59Z'));
    expect(last.withheld).toEqual([]);
    const first = reviewDeviceRecord(r, new Date('2027-03-07T18:30:00Z'));
    expect(first.facts).toEqual([]);
    expect(first.withheld.every((w) => w.state === 'stale')).toBe(true);
  });

  it('never presents a stale record as current or open', () => {
    const v = reviewDeviceRecord(byId('odisha-ssepd-free-laptop-visually-impaired'), at('2027-06-01'));
    expect(v.window.status).toBe(WINDOW_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
  });

  it('flags a source printed more than two years ago as old', () => {
    const v = reviewDeviceRecord(byId('puducherry-free-laptop-visually-impaired-ug-pg'), TODAY);
    expect(v.oldSource).toBe(true);
    const recent = reviewDeviceRecord(byId('depwd-top-class-laptop-aids'), TODAY);
    expect(recent.facts.find((f) => f.field === 'laptopGrant').notes).not.toContain('old_source');
  });

  it('refuses a verification date in the future', () => {
    const v = reviewDeviceRecord(reverified(byId('odisha-ssepd-free-laptop-visually-impaired'), '2026-12-08'), TODAY);
    expect(v.facts).toEqual([]);
    expect(v.withheld[0].notes).toContain('verified_in_future');
  });
});

describe('filters are search aids, not eligibility decisions', () => {
  const total = (g) => Object.values(g).reduce((n, list) => n + list.length, 0);

  it('lists national records and the chosen State only', () => {
    const odisha = listDeviceBenefits(DEVICE_BENEFIT_RECORDS, TODAY, { state: 'Odisha' });
    const ids = Object.values(odisha).flat().map((v) => v.id).sort();
    expect(ids).toEqual(['adip-laptop-accessible-phone-students', 'depwd-top-class-laptop-aids', 'odisha-ssepd-free-laptop-visually-impaired']);
  });

  it('filters by disability kind and treats "any" records as matching every kind', () => {
    const loco = listDeviceBenefits(DEVICE_BENEFIT_RECORDS, TODAY, { disabilityKind: 'locomotor' });
    const ids = Object.values(loco).flat().map((v) => v.id).sort();
    expect(ids).toEqual(['ap-apdascac-laptops-students-with-disabilities', 'depwd-top-class-laptop-aids']);
    expect(total(listDeviceBenefits(DEVICE_BENEFIT_RECORDS, TODAY, { disabilityKind: 'visual' }))).toBe(5);
  });

  it('filters by study level', () => {
    const diploma = listDeviceBenefits(DEVICE_BENEFIT_RECORDS, TODAY, { studyLevel: 'diploma' });
    expect(Object.values(diploma).flat().map((v) => v.id).sort()).toEqual(['ap-apdascac-laptops-students-with-disabilities', 'depwd-top-class-laptop-aids']);
  });

  it('returns nothing for a tablet filter rather than inventing a scheme', () => {
    expect(total(listDeviceBenefits(DEVICE_BENEFIT_RECORDS, TODAY, { assetType: 'tablet' }))).toBe(0);
  });

  it('puts no record in the open or ongoing groups', () => {
    const g = listDeviceBenefits(DEVICE_BENEFIT_RECORDS, TODAY, {});
    expect(g.open).toEqual([]);
    expect(g.ongoing).toEqual([]);
    expect(total(g)).toBe(5);
  });
});

describe('repeat-benefit rules', () => {
  it('reports each source\'s own rule with its quote and does not advise on combining', () => {
    const { rows, note } = repeatBenefitRules(DEVICE_BENEFIT_RECORDS, TODAY);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(rows.every((r) => r.shown && r.quote && r.sourceUrl)).toBe(true);
    expect(note).toMatch(/No source read says whether benefits from different schemes can be combined/);
    expect(JSON.stringify(rows)).not.toMatch(/you can (also )?claim|you may combine/i);
  });

  it('withholds a rule whose verification is stale', () => {
    const { rows } = repeatBenefitRules(DEVICE_BENEFIT_RECORDS, at('2027-06-01'));
    expect(rows.every((r) => !r.shown && r.rule === null && r.state === 'stale')).toBe(true);
  });
});

describe('documents and privacy', () => {
  it('lists the Puducherry documents and flags sensitive ones, with a rule that the app collects none', () => {
    const g = documentGuide(byId('puducherry-free-laptop-visually-impaired-ug-pg'), TODAY);
    expect(g.shown).toBe(true);
    expect(g.items).toHaveLength(6);
    expect(g.items.find((i) => /Aadhaar/.test(i.text)).sensitive).toBe(true);
    expect(g.appRule).toMatch(/does not collect, scan, upload or store/);
  });

  it('says documents are not stated when the source lists none', () => {
    const g = documentGuide(byId('adip-laptop-accessible-phone-students'), TODAY);
    expect(g.items).toEqual([]);
    expect(g.notStated.length).toBe(1);
  });

  it('withholds a document list when the fact is stale', () => {
    const g = documentGuide(byId('ap-apdascac-laptops-students-with-disabilities'), at('2027-06-01'));
    expect(g.shown).toBe(false);
    expect(g.items).toEqual([]);
  });

  it('refuses search text that looks like an identifier or credential', () => {
    expect(() => searchRecords(DEVICE_BENEFIT_RECORDS, '1234 5678 9012')).toThrow(/identifiers or credentials/);
    expect(() => searchRecords(DEVICE_BENEFIT_RECORDS, '9876543210')).toThrow();
    expect(() => searchRecords(DEVICE_BENEFIT_RECORDS, 'my otp is')).toThrow();
    expect(() => searchRecords(DEVICE_BENEFIT_RECORDS, 'a@b.in')).toThrow();
    expect(searchRecords(DEVICE_BENEFIT_RECORDS, 'laptop').length).toBeGreaterThanOrEqual(4);
  });

  it('warns against agents, fees, OTP requests and says the app collects no Aadhaar', () => {
    expect(FRAUD_WARNING).toMatch(/Aadhaar/);
    expect(FRAUD_WARNING).toMatch(/fee/);
    expect(SAFETY_NOTES.join(' ')).toMatch(/Aadhaar, OTP, bank details or original documents/);
  });

  it('takes the viral laptop warning from the directory and marks it not a scheme', () => {
    const n = laptopScamNotice(TODAY);
    expect(n.available).toBe(true);
    expect(n.id).toBe('viral-free-laptop-claims');
    expect(n.status).toBe(WINDOW_STATUS.NOT_A_SCHEME);
  });
});

describe('integrity checks catch bad records', () => {
  const clone = (r) => JSON.parse(JSON.stringify(r));

  it('flags a quote longer than 25 words', () => {
    const r = clone(DEVICE_BENEFIT_RECORDS[0]);
    r.facts.laptopGrant.quote = Array.from({ length: 26 }, (_, i) => `w${i}`).join(' ');
    expect(findIntegrityProblems([r], TODAY).map((p) => p.code)).toContain('quote_too_long');
  });

  it('flags a non-official source, a missing quote, a missing basis for no date, and an approved record', () => {
    const r = clone(DEVICE_BENEFIT_RECORDS[1]);
    r.facts.laptopProvision.sourceUrl = 'https://example.com/x';
    r.facts.amount.quote = ' ';
    r.facts.phoneProvision.publishedOn = null;
    r.facts.phoneProvision.publishedNote = null;
    r.reviewStatus = 'approved';
    const codes = findIntegrityProblems([r], TODAY).map((p) => p.code);
    expect(codes).toEqual(expect.arrayContaining(['fact_source_not_official', 'quote_missing', 'no_date_and_no_basis', 'not_pending_review']));
  });

  it('flags dates given without a dated notice and a duplicate id', () => {
    const r = clone(DEVICE_BENEFIT_RECORDS[2]);
    r.application.opensOn = '2026-12-01';
    const codes = findIntegrityProblems([r, clone(DEVICE_BENEFIT_RECORDS[2])], TODAY).map((p) => p.code);
    expect(codes).toContain('dates_without_dated_notice');
    expect(codes).toContain('duplicate_id');
  });

  it('flags a journey step that points at a missing fact', () => {
    const r = clone(DEVICE_BENEFIT_RECORDS[3]);
    r.journey.push({ n: 9, field: 'invented', text: 'x' });
    expect(findIntegrityProblems([r], TODAY).map((p) => p.code)).toContain('journey_step_without_fact');
  });
});

describe('quote checking against fetched text', () => {
  const record = { id: 't', facts: { a: { quote: 'Sanctioned once  in a life time.', sourceUrl: 'https://x.gov.in/a' }, b: { quote: 'not there', sourceUrl: 'https://x.gov.in/a' }, c: { quote: 'q', sourceUrl: 'https://x.gov.in/c' } } };

  it('finds a quote across line breaks, reports a miss, and reports an unread source', () => {
    const res = checkQuotesAgainstText([record], { 'https://x.gov.in/a': 'Eligibility:\nSanctioned once in a\nlife time.' });
    expect(res.find((r) => r.field === 'a').ok).toBe(true);
    expect(res.find((r) => r.field === 'b')).toMatchObject({ ok: false, reason: 'quote_not_found' });
    expect(res.find((r) => r.field === 'c')).toMatchObject({ ok: false, reason: 'source_text_not_supplied' });
  });
});

describe('printable guide', () => {
  it('prints sources, the ended-period warning, coverage gaps and offline help, and claims nothing is open', () => {
    const text = printableDeviceGuide(DEVICE_BENEFIT_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/awaiting maintainer review/);
    expect(text).toMatch(/scheme period ended on 2026-03-31/);
    expect(text).toMatch(/Not covered: Tablets/);
    expect(text).toMatch(/Offline help/);
    expect(text).not.toMatch(/application route: (open|ongoing)/);
  });
});
