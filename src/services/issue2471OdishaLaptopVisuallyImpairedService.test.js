import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS, WINDOW_STATUS, evaluateFact, evaluateRecordFacts, guidelineCurrency, windowStatus, collectorForwardingDate,
  verificationChecklist, applicationJourney, forwardingDateConflict, buildGuide, printableGuide,
} from './issue2471OdishaLaptopVisuallyImpairedService.js';
import {
  ODISHA_LAPTOP_RECORDS, VERIFICATION_ITEMS, CORE_RECORD_ID, FETCH_EVIDENCE, OFFICIAL_LINKS, SAFETY_WARNINGS, COVERAGE_GAPS,
} from '../data/issue2471OdishaLaptopVisuallyImpairedData.js';
import { DEVICE_BENEFIT_RECORDS } from '../data/issue2477DisabilityDeviceData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => ODISHA_LAPTOP_RECORDS.find((r) => r.id === id);
const GUIDE = byId('odisha-laptop-vi-guideline-revision-2018');
const clone = (o) => JSON.parse(JSON.stringify(o));

describe('researched records', () => {
  it('has two records and 14 sourced facts, all pending review', () => {
    expect(ODISHA_LAPTOP_RECORDS).toHaveLength(2);
    let n = 0;
    for (const r of ODISHA_LAPTOP_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      n += Object.keys(r.facts).length;
    }
    expect(n).toBe(14);
  });
  it('every fact is shown on the verification day with source, locator, a quote of at most 25 words, a basis and a date or date basis', () => {
    for (const r of ODISHA_LAPTOP_RECORDS) {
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
  it('marks scanned-page facts as visual and typed-page facts as machine-checked', () => {
    const f = GUIDE.facts;
    for (const k of ['coverLetter', 'effectiveFrom', 'prescribedFormatEnclosed', 'olderForwardingDate', 'printedContact']) expect(f[k].quoteBasis).toBe('visual_read_scanned_pdf');
    for (const k of ['parentScheme', 'legalMandate', 'certificateNotUdid', 'forwardingDate', 'procurement', 'distribution']) expect(f[k].quoteBasis).toBe('machine_checked_text');
  });
  it('fetch evidence records a 64-hex hash for each file and shows the two guideline links are the same file', () => {
    expect(FETCH_EVIDENCE).toHaveLength(4);
    for (const e of FETCH_EVIDENCE) expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(FETCH_EVIDENCE[0].sha256).toBe(FETCH_EVIDENCE[1].sha256);
  });
  it('does not repeat the #2477 record: no fact field name or value is copied from it', () => {
    const core = DEVICE_BENEFIT_RECORDS.find((r) => r.id === CORE_RECORD_ID);
    expect(core).toBeTruthy();
    const coreValues = new Set(Object.values(core.facts).map((f) => f.value));
    for (const r of ODISHA_LAPTOP_RECORDS) for (const f of Object.values(r.facts)) expect(coreValues.has(f.value)).toBe(false);
  });
  it('official links are https and labelled by purpose', () => {
    for (const l of OFFICIAL_LINKS) {
      expect(l.url.startsWith('https://')).toBe(true);
      expect(l.purpose.length).toBeGreaterThan(10);
    }
  });
});

describe('fact evaluation rules', () => {
  const f = () => clone(GUIDE.facts.forwardingDate);
  it('withholds a non-official host, a missing locator, a long quote, a missing quote basis and an http link', () => {
    expect(evaluateFact({ ...f(), sourceUrl: 'https://example.com/x' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), locator: '' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), quote: Array(26).fill('w').join(' ') }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), quoteBasis: undefined }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), sourceUrl: 'http://ssepd.odisha.gov.in/x' }, TODAY).shown).toBe(false);
  });
  it('requires a date basis when no publication date is printed', () => {
    expect(evaluateFact({ ...f(), dateBasis: null }, TODAY).shown).toBe(false);
  });
  it('marks facts stale after 90 days and withholds them', () => {
    const { facts, withheld } = evaluateRecordFacts(GUIDE, at('2027-03-15'));
    expect(Object.keys(facts)).toHaveLength(0);
    expect(withheld.every((w) => w.state === 'stale')).toBe(true);
  });
  it('withholds a fact verified in the future or published after it was verified', () => {
    expect(evaluateFact({ ...f(), lastVerifiedOn: '2026-12-31' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), publishedOn: '2026-12-08', lastVerifiedOn: '2026-12-07' }, TODAY).shown).toBe(false);
  });
});

describe('currency of the guideline', () => {
  it('is source_old_status_unconfirmed for the January 2018 guideline and never current', () => {
    const c = guidelineCurrency(GUIDE, TODAY);
    expect(c.status).toBe('source_old_status_unconfirmed');
    expect(c.showAsCurrent).toBe(false);
    expect(c.sourceDate).toBe('2018-01-10');
    expect(c.ageInDays).toBeGreaterThan(365 * 8);
    expect(c.text).toMatch(/not confirmed/);
  });
  it('is source_undated for an undated record', () => {
    expect(guidelineCurrency(byId('odisha-laptop-vi-department-page'), TODAY).status).toBe('source_undated_status_unconfirmed');
  });
  it('is within_a_year only for a recent dated source, and still not current or open', () => {
    const r = clone(GUIDE);
    r.publishedOn = '2026-06-01';
    for (const f of Object.values(r.facts)) if (f.publishedOn) f.publishedOn = '2026-06-01';
    const c = guidelineCurrency(r, TODAY);
    expect(c.status).toBe('within_a_year');
    expect(c.showAsCurrent).toBe(false);
  });
  it('is stale when every fact is older than 90 days, and unverified with a future source date', () => {
    expect(guidelineCurrency(GUIDE, at('2027-03-15')).status).toBe('stale');
    const r = clone(GUIDE);
    r.publishedOn = '2027-01-01';
    expect(guidelineCurrency(r, TODAY).status).toBe('unverified');
  });
});

describe('application window', () => {
  it('is not_announced for both records and never open', () => {
    for (const r of ODISHA_LAPTOP_RECORDS) {
      const w = windowStatus(r, TODAY);
      expect(w.status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
      expect(w.showAsOpen).toBe(false);
    }
  });
  it('stays not open for an approved record without dates', () => {
    expect(windowStatus({ ...clone(GUIDE), reviewStatus: 'approved' }, TODAY).showAsOpen).toBe(false);
  });
  // TEST DATA ONLY: invented dates and notice to exercise the window rules.
  const dated = (review = 'approved') => ({
    ...clone(GUIDE),
    reviewStatus: review,
    lastVerifiedOn: '2026-11-20',
    application: { ...GUIDE.application, opensOn: '2026-12-01', closesOn: '2026-12-20', noticeUrl: 'https://ssepd.odisha.gov.in/test-notice', noticeDate: '2026-11-30' },
  });
  it('opens only with dates, a notice link, an approved review and fresh verification', () => {
    expect(windowStatus(dated(), TODAY).status).toBe('open');
    expect(windowStatus(dated('pending_review'), TODAY).status).toBe('unverified');
    expect(windowStatus(dated(), at('2026-12-21')).status).toBe('closed');
  });
});

describe('collector forwarding date', () => {
  it('is 31 July of this year before or on that day, and of next year after it', () => {
    expect(collectorForwardingDate(at('2026-07-31')).date).toBe('2026-07-31');
    expect(collectorForwardingDate(at('2026-07-31')).daysAway).toBe(0);
    expect(collectorForwardingDate(at('2026-08-01')).date).toBe('2027-07-31');
    expect(collectorForwardingDate(TODAY).date).toBe('2027-07-31');
    expect(collectorForwardingDate(at('2027-01-05')).date).toBe('2027-07-31');
  });
  it('is labelled as the Collector date and never as a student deadline', () => {
    const d = collectorForwardingDate(TODAY);
    expect(d.audience).toBe('collector');
    expect(d.isStudentDeadline).toBe(false);
    expect(d.note).toMatch(/not|Collector/);
  });
  it('uses India Standard Time at the day boundary', () => {
    expect(collectorForwardingDate(new Date('2026-07-30T19:00:00Z')).date).toBe('2026-07-31');
    expect(collectorForwardingDate(new Date('2026-07-31T19:00:00Z')).date).toBe('2027-07-31');
  });
});

describe('verification checklist', () => {
  it('covers every item of the issue and answers or declares each one', () => {
    const c = verificationChecklist(ODISHA_LAPTOP_RECORDS, TODAY);
    expect(c).toHaveLength(VERIFICATION_ITEMS.length);
    const byKey = Object.fromEntries(c.map((x) => [x.id, x]));
    expect(byKey['disability-certificate-udid'].status).toBe('stated');
    expect(byKey['disability-certificate-udid'].text).toMatch(/does not name a UDID/);
    expect(byKey.residency.status).toBe('stated');
    expect(byKey['eligible-courses'].status).toBe('stated');
    expect(byKey['prior-benefit'].status).toBe('stated');
    expect(byKey['institution-recommendation'].status).toBe('stated');
    for (const k of ['household-income', 'age-limit', 'merit-rule']) expect(byKey[k].status).toBe('not_stated');
  });
  it('every stated item carries a source and a last-verified date', () => {
    for (const x of verificationChecklist(ODISHA_LAPTOP_RECORDS, TODAY).filter((i) => i.status === 'stated')) {
      expect(x.source.url).toMatch(/ssepd\.odisha\.gov\.in/);
      expect(x.source.lastVerifiedOn).toBe('2026-12-07');
    }
  });
  it('reports unverified, not stated, when the facts are stale', () => {
    const c = verificationChecklist(ODISHA_LAPTOP_RECORDS, at('2027-03-15'));
    expect(c.filter((x) => x.status === 'unverified')).toHaveLength(5);
    expect(c.filter((x) => x.status === 'not_stated')).toHaveLength(3);
  });
  it('reports unverified when the #2477 core record is missing', () => {
    const c = verificationChecklist(ODISHA_LAPTOP_RECORDS, TODAY, {}, []);
    expect(c.find((x) => x.id === 'residency').status).toBe('unverified');
  });
});

describe('application journey', () => {
  it('has 7 ordered steps across student, principal, Collector and Director, each with a source', () => {
    const j = applicationJourney(ODISHA_LAPTOP_RECORDS, TODAY);
    expect(j.steps.map((s) => s.actor)).toEqual(['student', 'student', 'student', 'principal', 'collector', 'director_ssepd', 'director_ssepd']);
    expect(j.steps.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const s of j.steps) expect(s.source).toMatch(/ssepd\.odisha\.gov\.in/);
  });
  it('has no apply link, says self-registration was not found, and lists what is not described', () => {
    const j = applicationJourney(ODISHA_LAPTOP_RECORDS, TODAY);
    expect(j.applyUrl).toBeNull();
    expect(j.selfRegistration).toBe('none_found');
    expect(j.notDescribed).toEqual(expect.arrayContaining(['the prescribed application format', 'status tracking', 'grievance or appeal route']));
    expect(j.offlineAssistance).toMatch(/offline/);
  });
  it('never tells the student to pay, upload or register online', () => {
    const text = applicationJourney(ODISHA_LAPTOP_RECORDS, TODAY).steps.map((s) => s.text).join(' ');
    expect(text).not.toMatch(/\bpay\b|upload|register online/i);
  });
  it('drops a step whose fact is withheld', () => {
    const r = clone(ODISHA_LAPTOP_RECORDS);
    delete r[0].facts.procurement;
    expect(applicationJourney(r, TODAY).steps).toHaveLength(6);
    expect(applicationJourney(ODISHA_LAPTOP_RECORDS, at('2027-03-15')).steps).toHaveLength(0);
  });
});

describe('forwarding date conflict', () => {
  it('shows both the 31 July and 30 September dates with the inference stated', () => {
    const c = forwardingDateConflict(ODISHA_LAPTOP_RECORDS, TODAY);
    expect(c.revisedText.date).toBe('31 July');
    expect(c.otherCopy.date).toBe('30 September');
    expect(c.otherCopy.quoteBasis).toBe('visual_read_scanned_pdf');
    expect(c.inference).toMatch(/inference/);
  });
  it('returns null unless both facts are verified', () => {
    expect(forwardingDateConflict(ODISHA_LAPTOP_RECORDS, at('2027-03-15'))).toBeNull();
    const r = clone(ODISHA_LAPTOP_RECORDS);
    delete r[0].facts.olderForwardingDate;
    expect(forwardingDateConflict(r, TODAY)).toBeNull();
  });
});

describe('whole guide', () => {
  it('shows nothing as open or current, carries gaps, links and the fraud warning', () => {
    const g = buildGuide(ODISHA_LAPTOP_RECORDS, TODAY);
    expect(g.records.every((r) => !r.window.showAsOpen && !r.currency.showAsCurrent && r.reviewed === false)).toBe(true);
    expect(g.safetyWarnings).toBe(SAFETY_WARNINGS);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/never collects Aadhaar, OTP, bank details or document scans/);
    expect(g.gaps).toBe(COVERAGE_GAPS);
    expect(g.gaps.some((x) => /prescribed application format/.test(x))).toBe(true);
    expect(g.asOf).toBe('2026-12-07');
    expect(g.collectorDate.isStudentDeadline).toBe(false);
  });
  it('prints lines that state currency and window and never say a window is open', () => {
    const lines = printableGuide(ODISHA_LAPTOP_RECORDS, TODAY);
    expect(lines.join('\n')).toMatch(/Application window: not_announced/);
    expect(lines.join('\n')).not.toMatch(/window: open/i);
    expect(lines.some((l) => /published not printed/.test(l))).toBe(true);
  });
  it('contains no Aadhaar-like 12-digit number', () => {
    expect(JSON.stringify(buildGuide(ODISHA_LAPTOP_RECORDS, TODAY))).not.toMatch(/\b\d{12}\b/);
  });
});
