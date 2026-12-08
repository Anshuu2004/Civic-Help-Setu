import { describe, it, expect } from 'vitest';
import {
  buildChecklist,
  checkSourceUrl,
  diffRecords,
  evaluateApplicationWindow,
  evaluateEvidence,
  istDay,
  itemIds,
  parseDay,
  parsePublished,
  printableChecklist,
  selfCheck,
} from './issue2446PmayU2DocumentsService.js';
import { PMAY_U2_CHECKLIST_RECORDS, FRAUD_WARNING, VERIFIED_ON } from '../data/issue2446PmayU2DocumentsData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2026-12-07');
const R = PMAY_U2_CHECKLIST_RECORDS;

// TEST DATA ONLY: placeholder host and years; not a real scheme, date or document list.
const ev = () => ({ value: 'Test data.', quote: 'test quote', locator: 'Para 0', sourceUrl: 'https://example.gov.in/test', publishedOn: '2099-01-01', lastVerifiedOn: '2099-03-01' });
const base = () => ({
  id: 'test-docs',
  vertical: 'BLC',
  name: 'TEST DATA checklist',
  administeringBody: 'TEST DATA body',
  sourceUrl: 'https://example.gov.in/test',
  publishedOn: '2099-01-01',
  lastVerifiedOn: '2099-03-01',
  reviewStatus: 'approved',
  version: 1,
  application: { status: 'open', opensOn: '2099-03-01', closesOn: '2099-03-31', noticeUrl: 'https://example.gov.in/notice', noticeDate: '2099-02-20', note: '' },
  items: [
    { id: 'a', label: 'Test A', kind: 'mandatory', sensitive: false, evidence: ev(), note: '' },
    { id: 'b', label: 'Test B', kind: 'conditional', sensitive: false, evidence: ev(), note: '' },
    { id: 'c', label: 'Test C', kind: 'unverified', sensitive: false, evidence: null, note: 'not stated' },
  ],
  history: [],
});
const T = at('2099-03-10');

describe('dates and sources', () => {
  it('parses strict days and month-only dates', () => {
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parsePublished('2024-09')).toEqual({ day: '2024-09-01', monthOnly: true });
    expect(parsePublished('2024-00')).toBeNull();
  });
  it('uses India calendar day', () => {
    expect(istDay(new Date('2099-03-09T19:00:00Z'))).toBe('2099-03-10');
    expect(() => istDay('nope')).toThrow(TypeError);
  });
  it('accepts official hosts and rejects lookalikes', () => {
    expect(checkSourceUrl('https://pmaymis.gov.in/x').ok).toBe(true);
    expect(checkSourceUrl('https://pmaymis.gov.in.evil.com/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('https://fakegov.in/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('http://pmaymis.gov.in').reason).toBe('source_not_https_or_invalid');
    expect(checkSourceUrl('https://bit.ly/a').reason).toBe('shortened_or_ip_link');
    expect(checkSourceUrl('').reason).toBe('missing_source');
  });
});

describe('evidence', () => {
  it('shows complete, fresh, official evidence', () => expect(evaluateEvidence(ev(), T)).toMatchObject({ shown: true, state: 'verified' }));
  it('requires value, quote, locator and an official source', () => {
    expect(evaluateEvidence({ ...ev(), value: '' }, T).state).toBe('missing');
    expect(evaluateEvidence({ ...ev(), quote: '' }, T).notes).toContain('missing_quote');
    expect(evaluateEvidence({ ...ev(), locator: '' }, T).notes).toContain('missing_locator');
    expect(evaluateEvidence({ ...ev(), sourceUrl: 'https://example.com/a' }, T).state).toBe('unverified');
    expect(evaluateEvidence(null, T).shown).toBe(false);
  });
  it('notes a missing publication date only with a basis', () => {
    expect(evaluateEvidence({ ...ev(), publishedOn: null, publicationBasis: 'No date.' }, T).notes).toContain('publication_date_not_shown');
    expect(evaluateEvidence({ ...ev(), publishedOn: null }, T).notes).toContain('missing_publication_basis');
  });
  it('rejects bad and impossible dates', () => {
    expect(evaluateEvidence({ ...ev(), lastVerifiedOn: '2099-04-01' }, T).notes).toContain('verified_in_future');
    expect(evaluateEvidence({ ...ev(), publishedOn: '2099-05-01' }, T).notes).toContain('published_in_future');
    expect(evaluateEvidence({ ...ev(), publishedOn: '2099-03-05' }, T).notes).toContain('verified_before_published');
    expect(evaluateEvidence({ ...ev(), publishedOn: '99' }, T).notes).toContain('invalid_published_date');
  });
  it('treats 90 days as fresh and 91 as stale', () => {
    const undated = { ...ev(), publishedOn: null, publicationBasis: 'Page shows no date.' };
    expect(evaluateEvidence({ ...undated, lastVerifiedOn: '2098-12-10' }, T).shown).toBe(true);
    expect(evaluateEvidence({ ...undated, lastVerifiedOn: '2098-12-09' }, T)).toMatchObject({ shown: false, state: 'stale' });
  });
});

describe('application window', () => {
  const w = (patch = {}, appPatch = {}, now = T) => evaluateApplicationWindow({ ...base(), ...patch, application: { ...base().application, ...appPatch } }, now);
  it('is open inside the window and closed the day after', () => {
    expect(w()).toMatchObject({ status: 'open', showAsOpen: true, daysToClose: 21 });
    expect(w({}, {}, at('2099-03-31', '23:59:59')).status).toBe('open');
    expect(w({}, {}, at('2099-04-01')).status).toBe('closed');
  });
  it('is upcoming before the opening day', () => expect(w({ lastVerifiedOn: '2099-02-20' }, {}, at('2099-02-25')).status).toBe('upcoming'));
  it('is not open without approval, notice or fresh verification', () => {
    expect(w({ reviewStatus: 'pending_review' })).toMatchObject({ status: 'unverified', showAsOpen: false });
    expect(w({}, { noticeUrl: null }).status).toBe('unverified');
    expect(w({ lastVerifiedOn: '2098-01-01' }).status).toBe('stale');
  });
  it('is not announced without dates and invalid when malformed', () => {
    expect(w({}, { opensOn: null, closesOn: null }).status).toBe('not_announced');
    expect(w({}, { closesOn: null }).reasons).toContain('incomplete_dates');
    expect(w({}, { closesOn: '2099-02-01' }).status).toBe('invalid');
    expect(w({ sourceUrl: 'https://example.com' }).status).toBe('invalid');
  });
});

describe('checklist engine on test data', () => {
  it('groups items and keeps unverified items unverified', () => {
    const c = buildChecklist([base()], 'BLC', T);
    expect(c.mandatory.map((i) => i.id)).toEqual(['a']);
    expect(c.conditional.map((i) => i.id)).toEqual(['b']);
    expect(c.unverified.map((i) => i.id)).toEqual(['c']);
    expect(c.unverified[0].evidence).toBeNull();
    expect(c.window.status).toBe('open');
  });
  it('withholds an item with stale or broken evidence instead of showing it as required', () => {
    const rec = base();
    rec.items[0].evidence = { ...ev(), publishedOn: null, publicationBasis: 'Page shows no date.', lastVerifiedOn: '2098-01-01' };
    rec.items[1].kind = 'nonsense';
    const c = buildChecklist([rec], 'BLC', T);
    expect(c.mandatory).toHaveLength(0);
    expect(c.withheld).toEqual([
      { id: 'a', state: 'stale', notes: ['publication_date_not_shown', 'verification_too_old'] },
      { id: 'b', state: 'invalid_kind', notes: ['unknown_kind'] },
    ]);
  });
  it('rejects an unknown vertical or a missing checklist', () => {
    expect(() => buildChecklist([base()], 'XYZ', T)).toThrow(/vertical/);
    expect(() => buildChecklist([base()], 'ISS', T)).toThrow(/No checklist/);
  });
});

describe('real PMAY-U 2.0 checklists', () => {
  const evidenced = R.flatMap((r) => r.items.filter((i) => i.evidence).map((i) => ({ r, i })));

  it('has one separate checklist per vertical with different items', () => {
    expect(R.map((r) => r.vertical)).toEqual(['BLC', 'AHP', 'ARH', 'ISS']);
    const sets = R.map((r) => new Set(r.items.map((i) => i.id)));
    expect(sets[0].has('land-ownership')).toBe(true);
    expect(sets[1].has('land-ownership')).toBe(false);
    expect(sets[3].has('loan-records')).toBe(true);
    expect(sets[2].has('rent-agreement')).toBe(true);
    expect(sets[0].has('rent-agreement')).toBe(false);
  });
  it('has at least 30 sourced items', () => expect(evidenced.length).toBeGreaterThanOrEqual(30));
  it('every sourced item passes the evidence checks on the verification day', () => {
    for (const { r, i } of evidenced) {
      expect(evaluateEvidence(i.evidence, NOW), `${r.id}.${i.id}`).toMatchObject({ shown: true, state: 'verified' });
      expect(i.evidence.lastVerifiedOn).toBe(VERIFIED_ON);
      expect(i.evidence.quote.length).toBeGreaterThan(8);
      expect(i.evidence.quote.length).toBeLessThan(320);
      expect(i.kind).not.toBe('unverified');
      if (i.evidence.publishedOn == null) expect(i.evidence.publicationBasis).toMatch(/shows no/);
    }
  });
  it('items with no official source are marked unverified and carry a reason', () => {
    for (const r of R) {
      for (const i of r.items.filter((x) => x.evidence == null)) {
        expect(i.kind).toBe('unverified');
        expect(i.note.length).toBeGreaterThan(20);
      }
    }
    expect(R.find((r) => r.vertical === 'ARH').items.filter((i) => i.kind === 'unverified').length).toBeGreaterThanOrEqual(4);
  });
  it('every checklist has an undertaking where the guidelines give a format, and a local-documents item', () => {
    for (const v of ['BLC', 'AHP', 'ISS']) {
      const c = buildChecklist(R, v, NOW);
      expect(c.mandatory.some((i) => i.id === 'undertaking')).toBe(true);
    }
    for (const v of ['BLC', 'AHP', 'ARH', 'ISS']) expect(buildChecklist(R, v, NOW).local_specific.some((i) => i.id === 'other-local-documents')).toBe(true);
    expect(buildChecklist(R, 'ARH', NOW).mandatory.some((i) => i.id === 'undertaking')).toBe(false);
  });
  it('BLC lists the five FAQ documents as named by an official source', () => {
    const ids = buildChecklist(R, 'BLC', NOW).mandatory.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['identity-proof', 'address-proof', 'income-certificate', 'land-ownership', 'no-pucca-affidavit']));
  });
  it('ISS marks identity, address and income certificate as "may include", not mandatory', () => {
    const c = buildChecklist(R, 'ISS', NOW);
    expect(c.conditional.map((i) => i.id)).toEqual(expect.arrayContaining(['identity-proof', 'address-proof', 'income-certificate']));
    expect(c.mandatory.map((i) => i.id)).toEqual(expect.arrayContaining(['income-self-certificate', 'portal-demand', 'loan-records']));
  });
  it('flags identity and bank items as sensitive', () => {
    const blc = buildChecklist(R, 'BLC', NOW);
    const sens = [...blc.mandatory, ...blc.conditional, ...blc.local_specific].filter((i) => i.sensitive).map((i) => i.id);
    expect(sens).toEqual(expect.arrayContaining(['identity-proof', 'bank-account', 'aadhaar-linkage']));
  });
  it('shows no window as open and no record as approved', () => {
    for (const r of R) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(evaluateApplicationWindow(r, NOW)).toMatchObject({ status: 'not_announced', showAsOpen: false });
      expect(buildChecklist(R, r.vertical, NOW).window.showAsOpen).toBe(false);
    }
  });
  it('withholds every sourced item after the freshness limit', () => {
    const c = buildChecklist(R, 'BLC', at('2027-06-01'));
    expect(c.mandatory).toHaveLength(0);
    expect(c.conditional).toHaveLength(0);
    expect(c.withheld.length).toBeGreaterThan(5);
    expect(c.withheld.every((w) => w.state === 'stale')).toBe(true);
    expect(c.unverified.length).toBe(0);
    expect(buildChecklist(R, 'ARH', at('2027-06-01')).unverified.length).toBeGreaterThanOrEqual(4);
  });
  it('never stores identifier-like data in the records', () => {
    const text = JSON.stringify(R);
    expect(text).not.toMatch(/\b\d{4}\s\d{4}\s\d{4}\b/);
    expect(text).not.toMatch(/@gmail\./i);
    expect(FRAUD_WARNING).toMatch(/does not collect Aadhaar/);
  });
});

describe('self-check', () => {
  it('lists mandatory items still missing and never says eligible', () => {
    const r = selfCheck(R, 'BLC', ['identity-proof', 'address-proof'], NOW);
    expect(r.mandatoryHave).toBe(2);
    expect(r.mandatoryMissing).toEqual(expect.arrayContaining(['undertaking', 'land-ownership']));
    expect(r.summary).toMatch(/not yet marked/);
    expect(r.disclaimer).toMatch(/not an eligibility check or an approval/);
    expect(r.windowStatus).toBe('not_announced');
    expect(JSON.stringify(r)).not.toMatch(/"summary":"[^"]*(eligible|approved)/);
  });
  it('reports everything marked without implying approval', () => {
    const all = buildChecklist(R, 'ISS', NOW).mandatory.map((i) => i.id);
    const r = selfCheck(R, 'ISS', all, NOW);
    expect(r.mandatoryMissing).toEqual([]);
    expect(r.summary).toMatch(/Confirm the conditional, local and unverified/);
    expect(r.unverifiedToConfirm).toContain('property-documents');
  });
  it('accepts an empty list', () => expect(selfCheck(R, 'AHP', [], NOW).mandatoryHave).toBe(0));
  it('rejects unknown ids, identifiers and non-arrays', () => {
    expect(() => selfCheck(R, 'BLC', ['made-up'], NOW)).toThrow(/Unknown checklist item/);
    expect(() => selfCheck(R, 'BLC', ['1234 5678 9012'], NOW)).toThrow(/Only checklist item ids/);
    expect(() => selfCheck(R, 'BLC', ['9876543210'], NOW)).toThrow(/Only checklist item ids/);
    expect(() => selfCheck(R, 'BLC', ['me@example.com'], NOW)).toThrow(/Only checklist item ids/);
    expect(() => selfCheck(R, 'BLC', [42], NOW)).toThrow(/Only checklist item ids/);
    expect(() => selfCheck(R, 'BLC', 'undertaking', NOW)).toThrow(/array/);
    expect(() => selfCheck(R, 'XXX', [], NOW)).toThrow(/vertical/);
  });
  it('lists item ids per vertical', () => expect(itemIds(R, 'ISS')).toContain('loan-records'));
});

describe('change detection', () => {
  it('reports changed windows, item kinds, evidence and added or removed items', () => {
    const a = base();
    const b = { ...base(), version: 2, application: { ...a.application, closesOn: '2099-04-30' } };
    b.items = [{ ...a.items[0], kind: 'conditional', evidence: { ...ev(), quote: 'new quote' } }, a.items[1], { id: 'd', label: 'New', kind: 'unverified', evidence: null }];
    const d = diffRecords(a, b);
    const fields = d.changes.map((c) => c.field);
    expect(d.requiresHumanReview).toBe(true);
    expect(fields).toEqual(expect.arrayContaining(['application', 'items.a.kind', 'items.a.evidence.quote', 'items.c', 'items.d']));
  });
  it('requires the same id and a higher version, and reports no change for identical content', () => {
    expect(() => diffRecords(base(), { ...base(), id: 'x', version: 2 })).toThrow(/same id/);
    expect(() => diffRecords(base(), base())).toThrow(/higher version/);
    expect(diffRecords(base(), { ...base(), version: 2 }).requiresHumanReview).toBe(false);
  });
});

describe('printable checklist', () => {
  it('prints checkboxes, locators, sources, the warning, and never OPEN', () => {
    const lines = printableChecklist(R, 'BLC', NOW, FRAUD_WARNING);
    const text = lines.join('\n');
    expect(lines[1]).toMatch(/2026-12-07/);
    expect(text).toMatch(/does not collect Aadhaar/);
    expect(text).toMatch(/\[ \] Land ownership documents/);
    expect(text).toMatch(/Annexure-2A, printed p\. 55 \(PDF p\. 69\)/);
    expect(text).toMatch(/application window: not announced/);
    expect(text).toMatch(/carries identity or bank details/);
    expect(text).not.toMatch(/OPEN until/);
  });
  it('prints unverified items under their own heading without a source line', () => {
    const text = printableChecklist(R, 'ARH', NOW, FRAUD_WARNING).join('\n');
    expect(text).toMatch(/Not stated in the sources read: confirm locally:/);
    expect(text).toMatch(/\[ \] Proof of identity/);
  });
  it('lists withheld items when stale', () => {
    expect(printableChecklist(R, 'ISS', at('2027-06-01'), FRAUD_WARNING).some((l) => /withheld \(stale\)/.test(l))).toBe(true);
  });
});
