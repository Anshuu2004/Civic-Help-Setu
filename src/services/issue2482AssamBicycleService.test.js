import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  PAGE_OLD_STAGE,
  RECORD_STATUS,
  evaluateFact,
  evaluateRecord,
  evaluateWindow,
  listRecords,
  printableGuide,
} from './issue2482AssamBicycleService.js';
import {
  ASSAM_BICYCLE_RECORDS,
  BENEFIT_TYPES,
  NOT_FOUND,
  OFFICIAL_LINKS,
  SAFETY_WARNINGS,
  SOURCE_CONFLICTS,
  UNVERIFIED_CLAIMS,
} from '../data/issue2482AssamBicycleData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const rec = () => ASSAM_BICYCLE_RECORDS[0];

describe('researched record', () => {
  it('has one record with 7 sourced facts, pending review, in-kind', () => {
    expect(ASSAM_BICYCLE_RECORDS).toHaveLength(1);
    expect(Object.keys(rec().facts)).toHaveLength(7);
    expect(rec().reviewStatus).toBe('pending_review');
    expect(rec().benefitType).toBe('in-kind');
    expect(Object.keys(BENEFIT_TYPES)).toContain(rec().benefitType);
  });
  it('every fact has an official https source, locator, quote of at most 25 words and an explicit update-stamp date basis', () => {
    for (const f of Object.values(rec().facts)) {
      expect(evaluateFact(f, TODAY).shown).toBe(true);
      expect(f.sourceUrl).toMatch(/^https:\/\/education\.assam\.gov\.in\//);
      expect(f.lastVerifiedOn).toBe('2026-12-07');
      expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
      expect(f.publishedOn).toBeNull();
      expect(f.dateBasis).toMatch(/Last Updated on: October 27, 2026/);
    }
  });
  it('states the benefit, route and selection as the page prints them', () => {
    const f = rec().facts;
    expect(f.benefit.value).toMatch(/up to Class X/);
    expect(f.benefit.value).toMatch(/no beneficiary contribution is stated/);
    expect(f.selection.value).toMatch(/Inspector of Schools/);
    expect(f.selection.value).toMatch(/not a student application/);
    expect(rec().application.route).toBe('inspector_of_schools_selection');
    expect(rec().application.selfRegistration).toBe('not_available');
  });
  it('shows that the printed figures end in 2016-17 and states no later year', () => {
    expect(rec().facts.lastFigures.value).toMatch(/ends at 2016-17/);
    expect(rec().facts.lastFigures.value).toMatch(/no figure for any later year/);
    expect(JSON.stringify(rec().facts)).not.toMatch(/2025|2026-27/);
  });
  it('records the BPL wording as a conflict between two official pages and does not decide it', () => {
    expect(SOURCE_CONFLICTS).toHaveLength(1);
    expect(SOURCE_CONFLICTS[0].summary).toMatch(/not settled/);
    expect(rec().facts.bplWording.sourceUrl).toMatch(/significant-schemes$/);
    expect(rec().facts.benefit.value).not.toMatch(/BPL/);
  });
  it('keeps the December 2025 drive and the Class V promise out of the facts', () => {
    expect(UNVERIFIED_CLAIMS.length).toBeGreaterThanOrEqual(3);
    expect(UNVERIFIED_CLAIMS.map((c) => c.claim).join(' | ')).toMatch(/December 2025/);
    expect(JSON.stringify(rec().facts)).not.toMatch(/December 2025|Class V |Class IX|13529/);
  });
  it('says plainly what was not found: current order, criteria, boys, data format, documents, district contact', () => {
    const items = NOT_FOUND.map((n) => n.item).join(' | ');
    expect(items).toMatch(/Current academic-year order/);
    expect(items).toMatch(/Current-year class and school criteria/);
    expect(items).toMatch(/boys/);
    expect(items).toMatch(/data submission/);
    expect(items).toMatch(/Documents/);
    expect(items).toMatch(/District education contact/);
  });
  it('has anti-fraud warnings, labelled links that are not registration forms, and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && /not a registration form/i.test(l.purpose) && l.httpStatusOn20261207 === 200)).toBe(true);
    const keys = new Set([...Object.keys(rec()), ...Object.keys(rec().application)]);
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
});

describe('status on 2026-12-07', () => {
  it('is not confirmed for this year: the page stamp is recent but the figures are old', () => {
    const v = evaluateRecord(rec(), TODAY);
    expect(v.status.status).toBe(PAGE_OLD_STAGE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.applications.state).toBe('not_announced');
    expect(v.statusText).toMatch(/Not confirmed for this year/);
    expect(v.reviewed).toBe(false);
  });
  it('lists it under unconfirmed and never under current', () => {
    const g = listRecords(ASSAM_BICYCLE_RECORDS, TODAY);
    expect(g.current).toHaveLength(0);
    expect(g.unconfirmed).toHaveLength(1);
    expect(listRecords(ASSAM_BICYCLE_RECORDS, TODAY, { region: 'bihar' }).unconfirmed).toHaveLength(0);
  });
  it('shows the BPL conflict on the record', () => {
    expect(evaluateRecord(rec(), TODAY).sourceConflicts).toHaveLength(1);
  });
  it('a record marked historical is never available', () => {
    const v = evaluateRecord({ ...rec(), programme: { ...rec().programme, historical: true } }, TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.HISTORICAL);
    expect(v.showAsCurrent).toBe(false);
  });
  it('withholds all facts when they are stale', () => {
    const v = evaluateRecord(rec(), at('2027-04-01'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.facts).toHaveLength(0);
    expect(v.showAsCurrent).toBe(false);
  });
  it('never shows an open window without a notice link and an approved review', () => {
    const win = (extra = {}) => ({ ...rec(), application: { ...rec().application, window: { opensOn: '2026-12-01', closesOn: '2026-12-31', ...extra } } });
    expect(evaluateWindow(win(), TODAY).state).toBe('invalid');
    const linked = win({ noticeUrl: 'https://example.gov.in/n' });
    expect(evaluateWindow(linked, TODAY).state).toBe('dates_in_range_pending_review');
    expect(evaluateRecord(linked, TODAY).showAsCurrent).toBe(false);
    expect(evaluateRecord({ ...linked, reviewStatus: 'approved' }, TODAY).status.status).toBe(RECORD_STATUS.OPEN);
  });
});

describe('citizen view', () => {
  it('gives a four-step journey where each step points to a fact and none invents a link', () => {
    const v = evaluateRecord(rec(), TODAY);
    expect(v.journey).toHaveLength(4);
    v.journey.forEach((s, i) => {
      expect(s.step).toBe(i + 1);
      expect(Object.keys(rec().facts)).toContain(s.basis);
    });
    expect(JSON.stringify(v.journey)).not.toMatch(/https?:\/\//);
    expect(v.documents.listed).toBe(false);
  });
  it('prints a plain-text guide with sources, update-stamp basis and the not-found list', () => {
    const text = printableGuide(ASSAM_BICYCLE_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/as of 2026-12-07 \(Asia\/Kolkata\)/);
    expect(text).toMatch(/Applications: not announced; route: inspector_of_schools_selection/);
    expect(text).toMatch(/published not printed/);
    expect(text).toMatch(/Not found: Current academic-year order/);
    expect(text).not.toMatch(/Applications are open/);
  });
});
