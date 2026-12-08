import { describe, it, expect } from 'vitest';
import {
  APPROVED_STAGE,
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  evaluateFact,
  evaluateRecord,
  evaluateWindow,
  listRecords,
  printableGuide,
} from './issue2478UpScootyService.js';
import {
  BENEFIT_TYPES,
  NOT_FOUND,
  OFFICIAL_LINKS,
  SAFETY_WARNINGS,
  UNVERIFIED_CLAIMS,
  UP_SCOOTY_RECORDS,
} from '../data/issue2478UpScootyData.js';
import { STUDENT_ASSET_RECORDS } from '../data/issue2461StudentAssetData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const rec = () => UP_SCOOTY_RECORDS[0];

describe('researched record', () => {
  it('has one record with 7 sourced facts, all pending review', () => {
    expect(UP_SCOOTY_RECORDS).toHaveLength(1);
    expect(Object.keys(rec().facts)).toHaveLength(7);
    expect(rec().reviewStatus).toBe('pending_review');
    expect(Object.keys(BENEFIT_TYPES)).toContain(rec().benefitType);
  });
  it('every fact has an official https source, locator, quote of at most 25 words and a date or basis', () => {
    for (const f of Object.values(rec().facts)) {
      expect(evaluateFact(f, TODAY).shown).toBe(true);
      expect(f.sourceUrl).toMatch(/^https:\/\/(newsonair\.gov\.in|uphed\.gov\.in)\//);
      expect(f.lastVerifiedOn).toBe('2026-12-07');
      expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
      expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
    }
  });
  it('states only what the report prints: merit from top 5 percent, in-kind benefit with 4 litres, no cash value', () => {
    const f = rec().facts;
    expect(f.selection.value).toMatch(/top 5 percent of female graduates/);
    expect(f.benefit.value).toMatch(/4 litres of petrol/);
    expect(f.benefit.value).toMatch(/No cash value/);
    expect(f.incomeRelaxation.value).toMatch(/limit itself is not printed/);
    expect(f.cabinetApproval.publishedOn).toBe('2026-07-22');
  });
  it('keeps news-only figures out of the facts', () => {
    const all = JSON.stringify(rec().facts);
    expect(all).not.toMatch(/12 lakh|50,000|400 crore|5 litres/);
    expect(UNVERIFIED_CLAIMS.length).toBeGreaterThanOrEqual(4);
    expect(UNVERIFIED_CLAIMS.find((c) => /12 lakh/.test(c.claim)).why).toMatch(/No official source/);
  });
  it('says plainly what was not found, including the portal, window, income limit and documents', () => {
    const items = NOT_FOUND.map((n) => n.item).join(' | ');
    expect(items).toMatch(/Application portal/);
    expect(items).toMatch(/Application window/);
    expect(items).toMatch(/income limit/i);
    expect(items).toMatch(/Documents/);
    expect(rec().application.selfRegistration).toBe('not_found');
    expect(rec().application.window).toBeNull();
  });
  it('cross-references the Rajasthan record in #2461 instead of repeating it', () => {
    const ref = rec().related.find((r) => r.directory === '#2461');
    expect(STUDENT_ASSET_RECORDS.map((r) => r.id)).toContain(ref.id);
    expect(UP_SCOOTY_RECORDS.map((r) => r.id)).not.toContain(ref.id);
  });
  it('has anti-fraud warnings, labelled links that are not registration forms, and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && /Not a registration form/.test(l.purpose) && l.httpStatusOn20261207 === 200)).toBe(true);
    const keys = new Set([...Object.keys(rec()), ...Object.keys(rec().application)]);
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
});

describe('status on 2026-12-07', () => {
  it('is approved with applications not announced, never open or current', () => {
    const v = evaluateRecord(rec(), TODAY);
    expect(v.status.status).toBe(APPROVED_STAGE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.applications.state).toBe('not_announced');
    expect(v.statusText).toMatch(/applications are not open/);
    expect(v.reviewed).toBe(false);
  });
  it('lists it under approvedNotOpen and never under current', () => {
    const g = listRecords(UP_SCOOTY_RECORDS, TODAY);
    expect(g.current).toHaveLength(0);
    expect(g.approvedNotOpen).toHaveLength(1);
  });
  it('filters by region', () => {
    expect(listRecords(UP_SCOOTY_RECORDS, TODAY, { region: 'bihar' }).approvedNotOpen).toHaveLength(0);
    expect(listRecords(UP_SCOOTY_RECORDS, TODAY, { region: 'uttar-pradesh' }).approvedNotOpen).toHaveLength(1);
  });
  it('is not shown as ongoing once the dated source is more than a year old', () => {
    const v = evaluateRecord(rec(), at('2027-08-01'), { });
    expect(v.showAsCurrent).toBe(false);
    expect(v.status.status).not.toBe(RECORD_STATUS.OPEN);
  });
  it('withholds every fact, and shows nothing as current, when facts are stale', () => {
    const v = evaluateRecord(rec(), at('2027-04-01'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.facts).toHaveLength(0);
    expect(v.showAsCurrent).toBe(false);
  });
  it('never shows an open window without a dated notice link and an approved review', () => {
    const withWin = { ...rec(), application: { ...rec().application, window: { opensOn: '2026-12-01', closesOn: '2026-12-31' } } };
    expect(evaluateWindow(withWin, TODAY).state).toBe('invalid');
    const noticed = { ...withWin, application: { ...withWin.application, window: { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/n' } } };
    expect(evaluateWindow(noticed, TODAY).state).toBe('dates_in_range_pending_review');
    expect(evaluateRecord(noticed, TODAY).showAsCurrent).toBe(false);
  });
});

describe('citizen view', () => {
  it('gives a three-step journey that points to the official site and not to any registration link', () => {
    const v = evaluateRecord(rec(), TODAY);
    expect(v.journey).toHaveLength(3);
    expect(v.journey[2].text).toMatch(/uphed\.gov\.in/);
    expect(JSON.stringify(v.journey)).not.toMatch(/register at|apply at https/i);
    expect(v.documents.listed).toBe(false);
  });
  it('prints a plain-text guide with sources, dates and the not-found list', () => {
    const text = printableGuide(UP_SCOOTY_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/as of 2026-12-07 \(Asia\/Kolkata\)/);
    expect(text).toMatch(/Applications: not announced/);
    expect(text).toMatch(/Not found: Application portal/);
    expect(text).toMatch(/published 2026-07-22/);
    expect(text).not.toMatch(/Applications are open/);
  });
});
