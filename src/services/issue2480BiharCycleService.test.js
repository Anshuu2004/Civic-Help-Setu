import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  evaluateFact,
  evaluateRecord,
  evaluateWindow,
  listRecords,
  printableGuide,
} from './issue2480BiharCycleService.js';
import {
  BENEFIT_TYPES,
  BIHAR_CYCLE_RECORDS,
  NOT_FOUND,
  OFFICIAL_LINKS,
  SAFETY_WARNINGS,
  UNVERIFIED_CLAIMS,
} from '../data/issue2480BiharCycleData.js';
import { STUDENT_ASSET_RECORDS } from '../data/issue2461StudentAssetData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const rec = () => BIHAR_CYCLE_RECORDS[0];

describe('researched record', () => {
  it('has one record with 3 sourced facts, pending review, with an allowed benefit type', () => {
    expect(BIHAR_CYCLE_RECORDS).toHaveLength(1);
    expect(Object.keys(rec().facts)).toHaveLength(3);
    expect(rec().reviewStatus).toBe('pending_review');
    expect(Object.keys(BENEFIT_TYPES)).toContain(rec().benefitType);
  });
  it('every fact has an official https source, locator, quote of at most 25 words and a date or basis', () => {
    for (const f of Object.values(rec().facts)) {
      expect(evaluateFact(f, TODAY).shown).toBe(true);
      expect(f.sourceUrl).toMatch(/^https:\/\/www\.newsonair\.gov\.in\//);
      expect(f.lastVerifiedOn).toBe('2026-12-07');
      expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
      expect(f.publishedOn).toBe('2025-09-20');
    }
  });
  it('states only what the report prints and flags that the total is not the cycle scheme alone', () => {
    expect(rec().facts.dbtPayment.value).toMatch(/more than 49 lakh students/);
    expect(rec().facts.dbtPayment.value).toMatch(/amount per student for the cycle scheme is not stated/);
    expect(rec().facts.totalTransfer.value).toMatch(/not the cycle scheme alone/);
  });
  it('does not repeat the Rs 3000 / Class 9 / 2007 facts that #2461 already holds, and cross-references that record', () => {
    expect(JSON.stringify(rec().facts)).not.toMatch(/3000|3,000|2007|67 lakh/);
    const ref = rec().related.find((r) => r.directory === '#2461');
    expect(STUDENT_ASSET_RECORDS.map((r) => r.id)).toContain(ref.id);
  });
  it('keeps news-only claims out of the facts and lists them as unverified', () => {
    expect(UNVERIFIED_CLAIMS.length).toBeGreaterThanOrEqual(3);
    expect(UNVERIFIED_CLAIMS.map((c) => c.claim).join(' | ')).toMatch(/75 percent attendance/);
    expect(JSON.stringify(rec().facts)).not.toMatch(/75|attendance|14417/);
  });
  it('says plainly what was not found: current order, amount, attendance, steps, correction, grievance', () => {
    const items = NOT_FOUND.map((n) => n.item).join(' | ');
    expect(items).toMatch(/Current academic-year order/);
    expect(items).toMatch(/Current amount/);
    expect(items).toMatch(/Attendance/);
    expect(items).toMatch(/correction/);
    expect(items).toMatch(/grievance/);
    expect(NOT_FOUND.every((n) => ['not_found', 'not_confirmed', 'not_stated', 'not_announced'].includes(n.state))).toBe(true);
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
  it('is not confirmed as running: the only dated official source is over a year old', () => {
    const v = evaluateRecord(rec(), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.SOURCE_OLD);
    expect(v.showAsCurrent).toBe(false);
    expect(v.applications.state).toBe('not_announced');
    expect(v.statusText).toMatch(/more than a year old/);
    expect(v.reviewed).toBe(false);
  });
  it('lists it under unconfirmed, never under current', () => {
    const g = listRecords(BIHAR_CYCLE_RECORDS, TODAY);
    expect(g.current).toHaveLength(0);
    expect(g.unconfirmed).toHaveLength(1);
    expect(listRecords(BIHAR_CYCLE_RECORDS, TODAY, { region: 'assam' }).unconfirmed).toHaveLength(0);
  });
  it('a record marked historical is never available', () => {
    const v = evaluateRecord({ ...rec(), programme: { ...rec().programme, historical: true } }, TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.HISTORICAL);
    expect(v.showAsCurrent).toBe(false);
  });
  it('withholds facts and is not shown as current when facts are stale', () => {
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
  });
});

describe('citizen view', () => {
  it('gives a four-step journey where each step points to a fact and none invents a registration link', () => {
    const v = evaluateRecord(rec(), TODAY);
    expect(v.journey).toHaveLength(4);
    v.journey.forEach((s, i) => {
      expect(s.step).toBe(i + 1);
      expect(Object.keys(rec().facts)).toContain(s.basis);
    });
    expect(JSON.stringify(v.journey)).not.toMatch(/https?:\/\//);
    expect(v.documents.listed).toBe(false);
  });
  it('prints a plain-text guide with sources, dates and the not-found list', () => {
    const text = printableGuide(BIHAR_CYCLE_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/as of 2026-12-07 \(Asia\/Kolkata\)/);
    expect(text).toMatch(/Applications: not announced/);
    expect(text).toMatch(/published 2025-09-20/);
    expect(text).toMatch(/Not found: Current academic-year order/);
    expect(text).not.toMatch(/Applications are open/);
  });
});
