import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS, WINDOW_STATUS, NEEDS, evaluateFact, evaluateRecordFacts, recordCurrency, scheduledWindow, windowStatus,
  banishreeAmount, aidsCostShare, compareBenefits, conditionsSideBySide, documentsByCategory, buildGuide, printableGuide,
  coreLaptopRecord, BENEFIT_FORM_MEANING,
} from './issue2472OdishaAssistiveLaptopService.js';
import {
  ODISHA_ASSISTIVE_RECORDS, BENEFIT_CATEGORIES, FETCH_EVIDENCE, OFFICIAL_LINKS, SAFETY_WARNINGS, COVERAGE_GAPS, BANISHREE_RATES,
} from '../data/issue2472OdishaAssistiveLaptopData.js';
import { DEVICE_BENEFIT_RECORDS } from '../data/issue2477DisabilityDeviceData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => ODISHA_ASSISTIVE_RECORDS.find((r) => r.id === id);
const BAN = byId('odisha-banishree-scholarship-2026');
const AIDS = byId('odisha-bbsa-aids-appliances');
const EDU = byId('odisha-bbsa-education-supports');
const clone = (o) => JSON.parse(JSON.stringify(o));

describe('researched records', () => {
  it('has three records and 35 sourced facts, all pending review', () => {
    expect(ODISHA_ASSISTIVE_RECORDS).toHaveLength(3);
    expect(Object.keys(BAN.facts)).toHaveLength(16);
    expect(Object.keys(AIDS.facts)).toHaveLength(13);
    expect(Object.keys(EDU.facts)).toHaveLength(6);
    for (const r of ODISHA_ASSISTIVE_RECORDS) expect(r.reviewStatus).toBe('pending_review');
  });
  it('every fact is shown on the verification day with host, locator, quote of at most 25 words, quote basis and a date or date basis', () => {
    for (const r of ODISHA_ASSISTIVE_RECORDS) {
      for (const [field, f] of Object.entries(r.facts)) {
        expect(evaluateFact(f, TODAY).shown, `${r.id}.${field}`).toBe(true);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
        expect(['machine_checked_text', 'visual_read_scanned_pdf']).toContain(f.quoteBasis);
        expect(new URL(f.sourceUrl).hostname).toBe('ssepd.odisha.gov.in');
      }
    }
  });
  it('marks the scanned Banishree notification as visual-read (except its page) and the BBSA text as machine-checked', () => {
    for (const [k, f] of Object.entries(BAN.facts)) expect(f.quoteBasis).toBe(k === 'departmentPage' ? 'machine_checked_text' : 'visual_read_scanned_pdf');
    for (const r of [AIDS, EDU]) for (const f of Object.values(r.facts)) expect(f.quoteBasis).toBe('machine_checked_text');
  });
  it('dates: Banishree 2026-09-29, BBSA as on 2018-04-01', () => {
    expect(BAN.publishedOn).toBe('2026-09-29');
    expect(AIDS.publishedOn).toBe('2018-04-01');
    expect(EDU.publishedOn).toBe('2018-04-01');
  });
  it('fetch evidence has a 64-hex hash per file', () => {
    expect(FETCH_EVIDENCE).toHaveLength(3);
    for (const e of FETCH_EVIDENCE) expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('links are https and labelled by purpose', () => {
    for (const l of OFFICIAL_LINKS) {
      expect(l.url.startsWith('https://')).toBe(true);
      expect(l.purpose.length).toBeGreaterThan(10);
    }
  });
  it('imports the #2477 laptop record instead of copying it', () => {
    const core = coreLaptopRecord();
    expect(core.id).toBe('odisha-ssepd-free-laptop-visually-impaired');
    expect(ODISHA_ASSISTIVE_RECORDS.some((r) => r.id === core.id)).toBe(false);
    expect(coreLaptopRecord([])).toBeNull();
  });
});

describe('fact evaluation rules', () => {
  const f = () => clone(BAN.facts.window);
  it('withholds non-official hosts, missing locator, long quote, missing quote basis and http links', () => {
    expect(evaluateFact({ ...f(), sourceUrl: 'https://example.com/x' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), locator: '' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), quote: Array(26).fill('w').join(' ') }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), quoteBasis: undefined }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), sourceUrl: 'http://ssepd.odisha.gov.in/x' }, TODAY).shown).toBe(false);
  });
  it('withholds everything after 90 days and marks it stale', () => {
    const { facts, withheld } = evaluateRecordFacts(BAN, at('2027-03-15'));
    expect(Object.keys(facts)).toHaveLength(0);
    expect(withheld.every((w) => w.state === 'stale')).toBe(true);
  });
  it('withholds a fact published after it was verified', () => {
    expect(evaluateFact({ ...f(), publishedOn: '2026-12-08' }, TODAY).shown).toBe(false);
  });
});

describe('currency', () => {
  it('Banishree is within a year; the 2018 BBSA guideline is old and unconfirmed; none is current', () => {
    expect(recordCurrency(BAN, TODAY).status).toBe('within_a_year');
    expect(recordCurrency(AIDS, TODAY).status).toBe('source_old_status_unconfirmed');
    expect(recordCurrency(EDU, TODAY).status).toBe('source_old_status_unconfirmed');
    for (const r of ODISHA_ASSISTIVE_RECORDS) expect(recordCurrency(r, TODAY).showAsCurrent).toBe(false);
  });
  it('Banishree becomes old after a year, stale after 90 days', () => {
    expect(recordCurrency(BAN, at('2027-10-01')).status).toBe('stale');
    const r = clone(BAN);
    for (const x of Object.values(r.facts)) x.lastVerifiedOn = '2027-09-30';
    expect(recordCurrency(r, at('2027-10-01')).status).toBe('source_old_status_unconfirmed');
  });
});

describe('Banishree scheduled window', () => {
  it('is closed for 2026 on 2026-12-07, with the next scheduled opening on 2027-08-01, and never open', () => {
    const w = scheduledWindow(BAN, TODAY);
    expect(w.status).toBe('closed_for_this_year');
    expect(w.nextScheduledOpening).toBe('2027-08-01');
    expect(w.showAsOpen).toBe(false);
    expect(w.basis).toBe('standing_rule_in_notification_not_a_dated_notice');
  });
  // Records re-verified on an earlier or later day, so the rule fact is fresh on the day being tested.
  const verifiedOn = (day, publishedOn = '2026-09-29') => {
    const r = clone(BAN);
    for (const x of Object.values(r.facts)) { x.lastVerifiedOn = day; x.publishedOn = x.publishedOn ? publishedOn : null; }
    return r;
  };
  it('treats 30 November as inside and 1 December as closed (IST boundary)', () => {
    const r = verifiedOn('2026-11-01');
    expect(scheduledWindow(r, new Date('2026-11-30T12:00:00Z')).status).toBe('in_scheduled_window_unconfirmed');
    expect(scheduledWindow(r, new Date('2026-11-30T19:00:00Z')).status).toBe('closed_for_this_year');
  });
  it('is before the window until 1 August of a later year, and inside it from 1 August', () => {
    const r = verifiedOn('2027-07-01');
    expect(scheduledWindow(r, at('2027-07-31')).status).toBe('before_window');
    expect(scheduledWindow(r, at('2027-07-31')).nextScheduledOpening).toBe('2027-08-01');
    const w = scheduledWindow(r, at('2027-08-01'));
    expect(w.status).toBe('in_scheduled_window_unconfirmed');
    expect(w.showAsOpen).toBe(false);
    expect(w.text).toMatch(/not a notice/);
  });
  it('is before_notification on dates before the notification was issued', () => {
    const r = verifiedOn('2026-08-30', '2026-08-30');
    expect(scheduledWindow(r, at('2026-09-01')).status).toBe('before_notification');
  });
  it('shows nothing when the rule fact is stale, and has no rule for the other records', () => {
    expect(scheduledWindow(BAN, at('2027-03-15')).status).toBe('rule_unverified');
    expect(scheduledWindow(AIDS, TODAY).applicable).toBe(false);
  });
  it('the #2346 window is not_announced for every record and stays so when approved without a notice', () => {
    for (const r of ODISHA_ASSISTIVE_RECORDS) expect(windowStatus(r, TODAY).status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
    expect(windowStatus({ ...clone(BAN), reviewStatus: 'approved' }, TODAY).showAsOpen).toBe(false);
  });
});

describe('Banishree amounts', () => {
  it('looks up the printed monthly rates by level', () => {
    const rate = (level, location) => banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level, location }, TODAY).monthlyRs;
    expect(rate('primary')).toBe(400);
    expect(rate('middle_high')).toBe(500);
    expect(rate('higher_secondary')).toBe(600);
    expect(rate('graduation')).toBe(600);
    expect(rate('postgraduate')).toBe(700);
    expect(rate('technical_vocational')).toBe(700);
    expect(rate('graduation', 'domiciled_in_odisha_studying_outside')).toBe(700);
    expect(rate('postgraduate', 'distance_ug_or_above')).toBe(700);
  });
  it('gives a yearly figure as labelled arithmetic over 10 payable months', () => {
    const a = banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level: 'middle_high' }, TODAY);
    expect(a.yearlyRsAtBaseRate).toBe(5000);
    expect(a.payableMonthsPerYear).toBe(10);
    expect(a.yearlyNote).toMatch(/Arithmetic/);
    expect(a.notAnApproval).toMatch(/not an approval/i);
  });
  it('adds the reader and transport allowances only when asked, with their conditions', () => {
    const a = banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level: 'primary', visuallyImpaired: true, locomotor75: true }, TODAY);
    expect(a.extras.map((e) => [e.kind, e.monthlyRs])).toEqual([['readers_allowance', 200], ['transport_allowance', 200]]);
    expect(a.extras[0].condition).toMatch(/Head of the Institution/);
    const b = banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level: 'postgraduate', visuallyImpaired: true }, TODAY);
    expect(b.extras[0].monthlyRs).toBe(400);
    expect(banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level: 'middle_high', visuallyImpaired: true }, TODAY).extras[0].monthlyRs).toBe(300);
    expect(banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level: 'primary' }, TODAY).extras).toEqual([]);
  });
  it('does not apply the distance rate below UG', () => {
    const a = banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level: 'primary', location: 'distance_ug_or_above' }, TODAY);
    expect(a.available).toBe(false);
    expect(a.reason).toBe('distance_rate_applies_to_ug_or_above_only');
  });
  it('rejects free text, unknown choices and extra fields such as an identity number', () => {
    expect(() => banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level: 'primary', aadhaar: '1' }, TODAY)).toThrow(/not accepted/);
    expect(() => banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level: 'kindergarten' }, TODAY)).toThrow(/level must be/);
    expect(() => banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level: 'primary', location: 'abroad' }, TODAY)).toThrow(/location must be/);
    expect(() => banishreeAmount(ODISHA_ASSISTIVE_RECORDS, undefined, TODAY)).toThrow();
  });
  it('shows no money when the rates fact is stale or removed', () => {
    expect(banishreeAmount(ODISHA_ASSISTIVE_RECORDS, { level: 'primary' }, at('2027-03-15')).available).toBe(false);
    const r = clone(ODISHA_ASSISTIVE_RECORDS);
    delete r[0].facts.rates;
    expect(banishreeAmount(r, { level: 'primary' }, TODAY).reason).toBe('rates_fact_not_verified');
  });
  it('the numeric table matches the printed values of the rates fact text', () => {
    const text = BAN.facts.rates.value;
    for (const n of [400, 500, 600, 700]) expect(text).toContain(`Rs ${n}`);
    expect(BANISHREE_RATES.paidMonths).toBe(10);
  });
});

describe('aids cost share', () => {
  it('is free up to the printed threshold band and half of cost above it, with the ceiling and a currency warning', () => {
    const free = aidsCostShare(ODISHA_ASSISTIVE_RECORDS, 'up_to_2_40_lakh', TODAY);
    expect(free.share).toBe('free_of_cost');
    expect(free.ceilingPerApplianceRs).toBe(20000);
    expect(free.currency.status).toBe('source_old_status_unconfirmed');
    expect(aidsCostShare(ODISHA_ASSISTIVE_RECORDS, 'above_2_40_lakh', TODAY).share).toBe('fifty_percent_of_cost');
    expect(aidsCostShare(ODISHA_ASSISTIVE_RECORDS, 'unsure', TODAY).share).toBe('depends_on_income');
  });
  it('rejects a number or free text instead of a band', () => {
    expect(() => aidsCostShare(ODISHA_ASSISTIVE_RECORDS, 300000, TODAY)).toThrow(/band must be/);
    expect(() => aidsCostShare(ODISHA_ASSISTIVE_RECORDS, 'rich', TODAY)).toThrow();
  });
  it('is unavailable when a cost fact is stale', () => {
    expect(aidsCostShare(ODISHA_ASSISTIVE_RECORDS, 'up_to_2_40_lakh', at('2027-03-15')).available).toBe(false);
  });
});

describe('comparison of benefits', () => {
  it('a laptop need returns only the laptop provision and says scholarships and aids are not laptops', () => {
    const c = compareBenefits(ODISHA_ASSISTIVE_RECORDS, 'laptop', TODAY);
    expect(c.rows.map((r) => r.id)).toEqual(['laptop-visually-impaired']);
    expect(c.note).toMatch(/A scholarship or an aid is not a laptop/);
    expect(c.rows[0].benefitForm).toBe('in-kind-asset');
    expect(c.rows[0].who.text).toMatch(/resident of Odisha/);
  });
  it('an assistive-device need returns aids and smart appliances, neither of which is a laptop', () => {
    const c = compareBenefits(ODISHA_ASSISTIVE_RECORDS, 'assistive_device', TODAY);
    expect(c.rows.map((r) => r.id)).toEqual(['aids-appliances', 'smart-appliances']);
    expect(c.rows[0].notFor).toMatch(/no laptop/);
  });
  it('a scholarship need separates Banishree, the children-of-PwD scholarship and the merit incentive by audience and form', () => {
    const c = compareBenefits(ODISHA_ASSISTIVE_RECORDS, 'scholarship', TODAY);
    expect(c.rows.map((r) => r.id)).toEqual(['banishree-scholarship', 'children-of-pwd-scholarship', 'merit-incentive']);
    expect(c.rows.map((r) => r.benefitForm)).toEqual(['dbt-cash', 'reimbursement', 'case-by-case']);
    expect(c.rows[1].who.text).toMatch(/CHILDREN/);
    expect(c.rows[1].notFor).toMatch(/Banishree/);
  });
  it('a parent-with-disability need returns the children scholarship', () => {
    expect(compareBenefits(ODISHA_ASSISTIVE_RECORDS, 'parent_has_disability', TODAY).rows.map((r) => r.id)).toEqual(['children-of-pwd-scholarship']);
  });
  it('unsure returns every category and none is shown open', () => {
    const c = compareBenefits(ODISHA_ASSISTIVE_RECORDS, 'unsure', TODAY);
    expect(c.rows).toHaveLength(BENEFIT_CATEGORIES.length);
    expect(c.rows.every((r) => r.showAsOpen === false && r.scheduledWindow.showAsOpen === false)).toBe(true);
    expect(c.notADecision).toMatch(/Not an eligibility decision/);
  });
  it('rejects a need outside the fixed list', () => {
    expect(() => compareBenefits(ODISHA_ASSISTIVE_RECORDS, 'phone', TODAY)).toThrow(/need must be/);
    expect(NEEDS).toContain('unsure');
  });
  it('drops a field when its fact is stale, but keeps the label and the "not for" note', () => {
    const c = compareBenefits(ODISHA_ASSISTIVE_RECORDS, 'scholarship', at('2027-03-15'));
    for (const r of c.rows) {
      expect(r.who).toBeNull();
      expect(r.notFor.length).toBeGreaterThan(10);
    }
  });
  it('every benefit form has a plain meaning', () => {
    for (const c of BENEFIT_CATEGORIES) expect(BENEFIT_FORM_MEANING[c.benefitForm].length).toBeGreaterThan(10);
  });
  it('every category points at facts that exist', () => {
    const core = coreLaptopRecord();
    for (const c of BENEFIT_CATEGORIES) {
      const rec = c.source === 'core' ? core : byId(c.recordId);
      for (const k of [c.whoFact, c.routeFact, c.documentsFact].filter(Boolean)) expect(rec.facts[k], `${c.id}.${k}`).toBeTruthy();
    }
  });
});

describe('conditions side by side', () => {
  it('shows the different income and repeat-benefit tests', () => {
    const rows = Object.fromEntries(conditionsSideBySide(ODISHA_ASSISTIVE_RECORDS, TODAY).map((r) => [r.id, r]));
    expect(rows['aids-appliances'].income).toMatch(/2,40,000/);
    expect(rows['banishree-scholarship'].income).toMatch(/income tax payee/);
    expect(rows['banishree-scholarship'].exclusionOrRepeatRule).toMatch(/over and above other scholarships/);
    expect(rows['children-of-pwd-scholarship'].exclusionOrRepeatRule).toMatch(/not considered/);
    expect(rows['laptop-visually-impaired'].exclusionOrRepeatRule).toMatch(/not have received/i);
  });
  it('shows unverified for stale facts', () => {
    const rows = conditionsSideBySide(ODISHA_ASSISTIVE_RECORDS, at('2027-03-15'));
    expect(rows.find((r) => r.id === 'aids-appliances').income).toBe('unverified');
  });
});

describe('documents', () => {
  it('marks Aadhaar, UDID and bank passbook as official-portal-only and says nothing is collected here', () => {
    const d = documentsByCategory(ODISHA_ASSISTIVE_RECORDS, TODAY);
    const ban = d.byCategory.find((x) => x.id === 'banishree-scholarship');
    const sensitive = ban.documents.filter((x) => x.sensitive).map((x) => x.label);
    expect(sensitive).toEqual(expect.arrayContaining(['Valid UDID certificate of the student', 'Aadhaar number', 'Bank passbook']));
    expect(ban.documents.find((x) => x.label === 'Academic certificate').sensitive).toBe(false);
    expect(d.collectedHere).toMatch(/does not collect/);
  });
  it('reports a missing document list as null with its state', () => {
    const d = documentsByCategory(ODISHA_ASSISTIVE_RECORDS, at('2027-03-15'));
    expect(d.byCategory.every((x) => x.documents === null)).toBe(true);
  });
});

describe('whole guide', () => {
  it('shows nothing open, nothing current, carries the fraud warning, gaps and links', () => {
    const g = buildGuide(ODISHA_ASSISTIVE_RECORDS, TODAY);
    expect(g.records.every((r) => !r.window.showAsOpen && !r.scheduledWindow.showAsOpen && !r.currency.showAsCurrent && !r.reviewed)).toBe(true);
    expect(g.safetyWarnings).toBe(SAFETY_WARNINGS);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/never collects Aadhaar numbers, OTPs, bank details, UDID cards or document scans/);
    expect(g.gaps).toBe(COVERAGE_GAPS);
    expect(g.gaps.some((x) => /script-rendered/.test(x))).toBe(true);
  });
  it('prints lines saying the window is not announced and that the standing rule is not a notice', () => {
    const text = printableGuide(ODISHA_ASSISTIVE_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/Application window: not_announced/);
    expect(text).toMatch(/standing rule/);
    expect(text).not.toMatch(/window: open/i);
  });
  it('contains no Aadhaar-like 12-digit number', () => {
    expect(JSON.stringify(buildGuide(ODISHA_ASSISTIVE_RECORDS, TODAY))).not.toMatch(/\b\d{12}\b/);
  });
  it('the imported laptop record is unchanged by this module', () => {
    const before = JSON.stringify(DEVICE_BENEFIT_RECORDS);
    buildGuide(ODISHA_ASSISTIVE_RECORDS, TODAY);
    compareBenefits(ODISHA_ASSISTIVE_RECORDS, 'laptop', TODAY);
    expect(JSON.stringify(DEVICE_BENEFIT_RECORDS)).toBe(before);
  });
});
