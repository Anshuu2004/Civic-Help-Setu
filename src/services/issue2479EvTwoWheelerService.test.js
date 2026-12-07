import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  evaluateFact,
  evaluateRecord,
  evaluateWindow,
  listRecords,
  printableGuide,
} from './issue2479EvTwoWheelerService.js';
import {
  BENEFIT_TYPES,
  EV_TWO_WHEELER_RECORDS,
  NOT_FOUND,
  OFFICIAL_LINKS,
  SAFETY_WARNINGS,
  SOURCE_CONFLICTS,
} from '../data/issue2479EvTwoWheelerData.js';
import { STUDENT_ASSET_RECORDS } from '../data/issue2461StudentAssetData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => EV_TWO_WHEELER_RECORDS.find((r) => r.id === id);
const PM = 'pm-e-drive-e2w-purchase-incentive';
const DL = 'delhi-ev-policy-2026-e2w';
const UP = 'up-ev-policy-2022-two-wheeler-relief';

describe('researched records', () => {
  it('has 3 records: 1 central and 2 state, all pending review', () => {
    expect(EV_TWO_WHEELER_RECORDS).toHaveLength(3);
    expect(EV_TWO_WHEELER_RECORDS.map((r) => r.kind).sort()).toEqual(['central_scheme', 'state_scheme', 'state_scheme']);
    for (const r of EV_TWO_WHEELER_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('every fact has an official https source, locator, quote of at most 25 words, last-verified date and a date or basis', () => {
    let n = 0;
    for (const r of EV_TWO_WHEELER_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.sourceUrl).toMatch(/^https:\/\/[^/]*(gov\.in|nic\.in)\//);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(36);
  });
  it('states PM E-DRIVE amounts only as printed', () => {
    const f = byId(PM).facts;
    expect(f.incentiveRate.value).toMatch(/Rs 2,500 per kWh, capped at Rs 5,000 per vehicle/);
    expect(f.exFactoryLimit.value).toMatch(/Rs 1.5 lakh/);
    expect(f.terminalDate.value).toMatch(/31 March 2028.*31 December 2027/);
    expect(f.incentiveRate.publishedOn).toBe('2026-10-01');
    expect(f.terminalDate.publishedOn).toBe('2026-08-10');
  });
  it('states Delhi amounts only as printed and flags the year mapping', () => {
    const f = byId(DL).facts;
    expect(f.priceCap.value).toMatch(/Rs 2.25 lakh/);
    expect(f.incentiveRate.value).toMatch(/Rs 10,000 per kWh up to Rs 30,000.*Check the year mapping/);
    expect(f.scrapping.value).toMatch(/Rs 10,000/);
    expect(f.applyWithin30Days.value).toMatch(/30 days/);
    expect(f.disbursal.value).toMatch(/60 days/);
    expect(SOURCE_CONFLICTS.find((c) => c.id === 'delhi-year-1-rate-mapping').recordId).toBe(DL);
  });
  it('keeps the Delhi document list to what the official individual form prints, as conditional where it says so', () => {
    const d = byId(DL).documents;
    expect(d.listed).toBe(true);
    expect(d.items.map((i) => i.doc).join(' | ')).toMatch(/Aadhaar card.*Registration Certificate.*Voter ID.*Tax invoice/);
    expect(d.items.find((i) => /Any other/.test(i.doc)).conditional).toBe(true);
    expect(d.note).toMatch(/Nothing is collected here/);
  });
  it('has a numbered journey for PM E-DRIVE (4 steps) and Delhi (5 steps), each pointing to a fact', () => {
    for (const [id, n] of [[PM, 4], [DL, 5]]) {
      const r = byId(id);
      expect(r.journey).toHaveLength(n);
      r.journey.forEach((s, i) => {
        expect(s.step).toBe(i + 1);
        expect(Object.keys(r.facts)).toContain(s.basis);
      });
    }
  });
  it('records the grievance route for Delhi and a support page for PM E-DRIVE', () => {
    expect(byId(DL).facts.grievance.value).toMatch(/3 working days.*7 working days/);
    expect(byId(PM).facts.support.sourceUrl).toMatch(/\/support$/);
  });
  it('says plainly that the UP relief status is not confirmed and the Hindi extension text was not read', () => {
    expect(byId(UP).facts.extensionNotice.value).toMatch(/could not be read/);
    expect(byId(UP).application.note).toMatch(/not confirmed/);
    expect(SOURCE_CONFLICTS.find((c) => c.id === 'up-policy-period-ended').summary).toMatch(/not confirmed/);
  });
  it('shows the out-of-date PM E-DRIVE FAQ line as a conflict, not as a rule', () => {
    const c = SOURCE_CONFLICTS.find((x) => x.id === 'pm-e-drive-faq-terminal-date');
    expect(c.summary).toMatch(/do not use that line/);
    expect(JSON.stringify(byId(PM).facts)).not.toMatch(/31st September 2024/);
  });
  it('cross-references the #2461 record that exists and does not repeat it', () => {
    const ref = byId(PM).related.find((r) => r.directory === '#2461');
    expect(STUDENT_ASSET_RECORDS.map((r) => r.id)).toContain(ref.id);
    expect(EV_TWO_WHEELER_RECORDS.map((r) => r.id)).not.toContain(ref.id);
  });
  it('has anti-fraud warnings, labelled links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS[0]).toMatch(/not a free scooter/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && /not a registration form|Not a registration form/i.test(l.purpose) && l.httpStatusOn20261207 === 200)).toBe(true);
    expect(NOT_FOUND.find((n) => /free electric scooty/.test(n.item)).state).toBe('not_found');
    const keys = new Set(EV_TWO_WHEELER_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
});

describe('status on 2026-12-07', () => {
  it('describes PM E-DRIVE and Delhi as running per source but never says applications are open', () => {
    for (const id of [PM, DL]) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
      expect(v.applications.state).toBe('not_announced');
      expect(v.statusText).toMatch(/not announced/);
      expect(v.status.status).not.toBe(RECORD_STATUS.OPEN);
    }
  });
  it('does not show the UP 2022 relief as current: its latest dated source is over a year old', () => {
    const v = evaluateRecord(byId(UP), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.SOURCE_OLD);
    expect(v.showAsCurrent).toBe(false);
    expect(v.statusText).toMatch(/more than a year old/);
  });
  it('lists the UP record under unconfirmed and the other two as current with caveats', () => {
    const g = listRecords(EV_TWO_WHEELER_RECORDS, TODAY);
    expect(g.current.map((v) => v.id).sort()).toEqual([DL, PM].sort());
    expect(g.unconfirmed.map((v) => v.id)).toEqual([UP]);
  });
  it('filters by region', () => {
    expect(listRecords(EV_TWO_WHEELER_RECORDS, TODAY, { region: 'delhi' }).current.map((v) => v.id)).toEqual([DL]);
    expect(listRecords(EV_TWO_WHEELER_RECORDS, TODAY, { region: 'bihar' }).current).toHaveLength(0);
  });
  it('never calls a purchase incentive a free vehicle', () => {
    for (const r of EV_TWO_WHEELER_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.isFreeVehicle).toBe(false);
    }
    expect(evaluateRecord(byId(PM), TODAY).benefitTypeMeaning).toMatch(/You still buy the vehicle/);
  });
  it('shows only the source conflicts that concern each record', () => {
    expect(evaluateRecord(byId(PM), TODAY).sourceConflicts).toHaveLength(2);
    expect(evaluateRecord(byId(DL), TODAY).sourceConflicts).toHaveLength(1);
    expect(evaluateRecord(byId(UP), TODAY).sourceConflicts).toHaveLength(1);
  });
  it('withholds all facts once they are older than the freshness limit and stops showing the record as current', () => {
    const v = evaluateRecord(byId(PM), at('2027-04-01'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.facts).toHaveLength(0);
    expect(v.showAsCurrent).toBe(false);
  });
  it('treats a dated window as open only with a notice link and an approved review', () => {
    const base = byId(DL);
    const noLink = { ...base, application: { ...base.application, window: { opensOn: '2026-12-01', closesOn: '2026-12-31' } } };
    expect(evaluateWindow(noLink, TODAY).state).toBe('invalid');
    const linked = { ...base, application: { ...base.application, window: { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/n' } } };
    expect(evaluateWindow(linked, TODAY).state).toBe('dates_in_range_pending_review');
    expect(evaluateRecord(linked, TODAY).status.status).toBe(RECORD_STATUS.DATES_IN_RANGE_PENDING_REVIEW);
    expect(evaluateRecord({ ...linked, reviewStatus: 'approved' }, TODAY).status.status).toBe(RECORD_STATUS.OPEN);
  });
});

describe('printable guide', () => {
  it('prints sources, dates, journey steps, conflicts-free facts and the not-found list', () => {
    const text = printableGuide(EV_TWO_WHEELER_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/as of 2026-12-07 \(Asia\/Kolkata\)/);
    expect(text).toMatch(/Step 1:/);
    expect(text).toMatch(/published 2026-10-01/);
    expect(text).toMatch(/Not found: A "free electric scooty" scheme/);
    expect(text).not.toMatch(/Applications are open/);
  });
});
