import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  evaluateFact,
  evaluateRecord,
  evaluateWindow,
  listRecords,
  printableGuide,
} from './issue2481WbSaboojSathiService.js';
import {
  BENEFIT_TYPES,
  NOT_FOUND,
  OFFICIAL_LINKS,
  SAFETY_WARNINGS,
  SOURCE_CONFLICTS,
  UNVERIFIED_CLAIMS,
  WB_SABOOJ_SATHI_RECORDS,
} from '../data/issue2481WbSaboojSathiData.js';
import { STUDENT_ASSET_RECORDS } from '../data/issue2461StudentAssetData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => WB_SABOOJ_SATHI_RECORDS.find((r) => r.id === id);
const ROUTE = 'wb-sabooj-sathi-school-route-cooch-behar';
const NOTICES = 'wb-bcwtd-sabooj-sathi-procurement-notices';

describe('researched records', () => {
  it('has 2 records with 6 sourced facts, all pending review', () => {
    expect(WB_SABOOJ_SATHI_RECORDS).toHaveLength(2);
    expect(WB_SABOOJ_SATHI_RECORDS.reduce((n, r) => n + Object.keys(r.facts).length, 0)).toBe(6);
    for (const r of WB_SABOOJ_SATHI_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('every fact has an official https source, locator, quote of at most 25 words and an explicit not-printed date basis', () => {
    for (const r of WB_SABOOJ_SATHI_RECORDS) {
      for (const f of Object.values(r.facts)) {
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.sourceUrl).toMatch(/^https:\/\/(coochbehar|anagrasarkalyan)\.gov\.in\//);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn).toBeNull();
        expect(f.dateBasis.length).toBeGreaterThan(20);
      }
    }
  });
  it('states the route as school-mediated with school enrolment proof as the only document', () => {
    const r = byId(ROUTE);
    expect(r.application.route).toBe('institution_mediated');
    expect(r.application.selfRegistration).toBe('not_available');
    expect(r.facts.howToApply.value).toMatch(/online through the respective schools/);
    expect(r.documents.items).toHaveLength(1);
    expect(r.documents.items[0].doc).toBe('School enrolment proof');
  });
  it('does not claim a rename or a Class VIII extension as fact', () => {
    const all = JSON.stringify(WB_SABOOJ_SATHI_RECORDS.map((r) => r.facts));
    expect(all).not.toMatch(/Class VIII|renamed|12\.59|60 percent/);
    expect(byId(NOTICES).facts.sarathiOrder.value).toMatch(/no rename of the scheme is claimed/);
    expect(UNVERIFIED_CLAIMS.map((c) => c.claim).join(' | ')).toMatch(/renamed "Sarathi"/);
    expect(SOURCE_CONFLICTS[0].recordId).toBe(NOTICES);
    expect(SOURCE_CONFLICTS[0].summary).toMatch(/could not be read/);
  });
  it('cross-references the #2461 record instead of repeating the class range facts there', () => {
    const ref = byId(ROUTE).related.find((r) => r.directory === '#2461');
    expect(STUDENT_ASSET_RECORDS.map((r) => r.id)).toContain(ref.id);
    expect(WB_SABOOJ_SATHI_RECORDS.map((r) => r.id)).not.toContain(ref.id);
    expect(JSON.stringify(byId(ROUTE).facts)).not.toMatch(/40 lakh|nodal agency|2015-16/);
  });
  it('says plainly what was not found, including the current order, class range, correction and grievance contact', () => {
    const items = NOT_FOUND.map((n) => n.item).join(' | ');
    expect(items).toMatch(/Current-year order/);
    expect(items).toMatch(/Current class range/);
    expect(items).toMatch(/correction/);
    expect(items).toMatch(/grievance/);
  });
  it('marks the unreachable portal links as not usable and keeps every link labelled as not a registration form', () => {
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && /not a registration form/i.test(l.purpose))).toBe(true);
    const down = OFFICIAL_LINKS.filter((l) => l.httpStatusOn20261207 === null);
    expect(down.map((l) => l.url).sort()).toEqual(['https://saboojsathi.wb.gov.in/', 'https://wbsaboojsathi.gov.in/']);
    expect(down.every((l) => /do not use until confirmed/i.test(l.purpose))).toBe(true);
    expect(OFFICIAL_LINKS.filter((l) => l.httpStatusOn20261207 === 200).length).toBe(4);
  });
  it('has anti-fraud warnings and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    const keys = new Set(WB_SABOOJ_SATHI_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
});

describe('status on 2026-12-07', () => {
  it('the district page footer is from 2022, so the route record is not confirmed as running', () => {
    const v = evaluateRecord(byId(ROUTE), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.SOURCE_OLD);
    expect(v.showAsCurrent).toBe(false);
    expect(v.applications.state).toBe('not_announced');
  });
  it('the undated notice list is not confirmed as running either', () => {
    const v = evaluateRecord(byId(NOTICES), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.SOURCE_UNDATED);
    expect(v.showAsCurrent).toBe(false);
  });
  it('lists both under unconfirmed and none under current', () => {
    const g = listRecords(WB_SABOOJ_SATHI_RECORDS, TODAY);
    expect(g.current).toHaveLength(0);
    expect(g.unconfirmed).toHaveLength(2);
    expect(listRecords(WB_SABOOJ_SATHI_RECORDS, TODAY, { region: 'assam' }).unconfirmed).toHaveLength(0);
  });
  it('shows the source conflict only on the record it concerns', () => {
    expect(evaluateRecord(byId(NOTICES), TODAY).sourceConflicts).toHaveLength(1);
    expect(evaluateRecord(byId(ROUTE), TODAY).sourceConflicts).toHaveLength(0);
  });
  it('withholds facts when they are stale', () => {
    const v = evaluateRecord(byId(ROUTE), at('2027-04-01'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.facts).toHaveLength(0);
    expect(v.showAsCurrent).toBe(false);
  });
  it('never shows an open window without a notice link and an approved review', () => {
    const base = byId(ROUTE);
    const win = (extra = {}) => ({ ...base, application: { ...base.application, window: { opensOn: '2026-12-01', closesOn: '2026-12-31', ...extra } } });
    expect(evaluateWindow(win(), TODAY).state).toBe('invalid');
    const linked = win({ noticeUrl: 'https://example.gov.in/n' });
    expect(evaluateWindow(linked, TODAY).state).toBe('dates_in_range_pending_review');
    expect(evaluateRecord(linked, TODAY).showAsCurrent).toBe(false);
    expect(evaluateRecord({ ...linked, reviewStatus: 'approved' }, TODAY).status.status).toBe(RECORD_STATUS.OPEN);
  });
});

describe('citizen view', () => {
  it('gives a four-step school-mediated journey pointing to facts, with no link to an unreachable form', () => {
    const v = evaluateRecord(byId(ROUTE), TODAY);
    expect(v.journey).toHaveLength(4);
    v.journey.forEach((s, i) => {
      expect(s.step).toBe(i + 1);
      expect(Object.keys(byId(ROUTE).facts)).toContain(s.basis);
    });
    expect(JSON.stringify(v.journey)).not.toMatch(/https?:\/\//);
  });
  it('prints a plain-text guide with sources and the not-found list', () => {
    const text = printableGuide(WB_SABOOJ_SATHI_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/as of 2026-12-07 \(Asia\/Kolkata\)/);
    expect(text).toMatch(/route: institution_mediated/);
    expect(text).toMatch(/published not printed/);
    expect(text).toMatch(/Not found: Current-year order/);
    expect(text).not.toMatch(/Applications are open/);
  });
});
