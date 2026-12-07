import { describe, it, expect } from 'vitest';
import {
  buildDocumentList,
  buildGuide,
  buildJourney,
  guideStatus,
  helpRoute,
  printableGuide,
  supersessionNotes,
  HELP_TOPICS,
} from './issue2440PmayGService.js';
import { checkSourceUrl } from './issue2441PmayU2OverviewService.js';
import { PMAY_G_RECORDS, JOURNEY, HELP_ROUTES, DOCUMENTS, FRAUD_WARNING, VERIFIED_ON } from '../data/issue2440PmayGData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const NOW = at('2026-12-07');
const allFacts = PMAY_G_RECORDS.flatMap((r) => Object.entries(r.facts).map(([k, f]) => ({ rec: r, key: k, f })));

describe('researched records', () => {
  it('has four records and at least 60 sourced facts', () => {
    expect(PMAY_G_RECORDS.map((r) => r.id)).toEqual(['pmay-g-scheme', 'pmay-g-selection', 'pmay-g-construction', 'pmay-g-help']);
    expect(allFacts.length).toBeGreaterThanOrEqual(60);
  });
  it('gives every fact provenance on an official https host', () => {
    for (const { rec, key, f } of allFacts) {
      const label = `${rec.id}.${key}`;
      expect(checkSourceUrl(f.sourceUrl).ok, label).toBe(true);
      expect(f.quote?.trim().length, label).toBeGreaterThan(0);
      expect(f.quote.trim().split(/\s+/).length, label).toBeLessThanOrEqual(25);
      expect(f.locator, label).toBeTruthy();
      expect(f.lastVerifiedOn, label).toBe(VERIFIED_ON);
      expect(f.publishedOn === null ? Boolean(f.publicationBasis) : /^\d{4}-\d{2}-\d{2}$/.test(f.publishedOn), label).toBe(true);
    }
  });
  it('keeps every record pending review with no window announced', () => {
    for (const r of PMAY_G_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.opensOn).toBeNull();
      expect(r.application.noticeUrl).toBeNull();
    }
  });
  it('states the unit assistance from the Framework and the Ministry, without inventing a top-up', () => {
    const scheme = PMAY_G_RECORDS[0].facts;
    expect(scheme.unitAssistanceFramework.value).toContain('Rs 1.20 lakh');
    expect(scheme.unitAssistanceCurrent.value).toContain('Rs 1.30 lakh');
    expect(scheme.stateTopUp.value).toMatch(/unverified/);
    expect(scheme.stateTopUp.value).not.toMatch(/Rs\s?\d/);
  });
});

describe('guide status', () => {
  it('never reports an open window and says selection is list-based', () => {
    const s = guideStatus(PMAY_G_RECORDS, NOW);
    expect(s.showAsOpen).toBe(false);
    expect(s.label).toBe('no_open_window_announced');
    expect(s.selectionModel).toBe('verified_list_and_survey');
    expect(s.invalidRecords).toEqual([]);
  });
  it('shows open only from a dated notice with approval and fresh verification (synthetic record)', () => {
    // TEST DATA ONLY: placeholder host and dates, not a real notice.
    const synthetic = [
      {
        id: 'test-g',
        name: 'TEST DATA',
        kind: 'scheme',
        administeringBody: 'TEST DATA body',
        sourceUrl: 'https://example.gov.in/t',
        lastVerifiedOn: '2099-03-01',
        reviewStatus: 'approved',
        application: { opensOn: '2099-03-01', closesOn: '2099-03-31', noticeUrl: 'https://example.gov.in/n' },
        facts: {},
      },
    ];
    expect(guideStatus(synthetic, at('2099-03-10')).showAsOpen).toBe(true);
    expect(guideStatus(synthetic, at('2099-04-01')).showAsOpen).toBe(false);
    expect(guideStatus([{ ...synthetic[0], reviewStatus: 'pending_review' }], at('2099-03-10')).showAsOpen).toBe(false);
  });
});

describe('guide view', () => {
  it('lists the 2022 exclusions as history with a caveat, not as current', () => {
    const guide = buildGuide(PMAY_G_RECORDS, NOW);
    const scheme = guide.records[0];
    expect(scheme.facts.some((f) => f.field === 'exclusionsFramework2022')).toBe(false);
    const hist = scheme.historicalFacts.find((f) => f.field === 'exclusionsFramework2022');
    expect(hist.caveat).toMatch(/13 to 10/);
    expect(scheme.facts.some((f) => f.field === 'exclusionsRevised')).toBe(true);
    expect(supersessionNotes(PMAY_G_RECORDS).map((n) => n.field)).toEqual(['exclusionsFramework2022']);
  });
  it('withholds every fact as stale after 90 days instead of showing it as current', () => {
    const guide = buildGuide(PMAY_G_RECORDS, at('2027-06-01'));
    for (const r of guide.records) {
      expect(r.facts).toHaveLength(0);
      expect(r.withheld.every((w) => w.state === 'stale')).toBe(true);
    }
  });
  it('reports a missing record', () => {
    expect(buildGuide(PMAY_G_RECORDS.slice(0, 2), NOW).missingRecords).toEqual(['pmay-g-construction', 'pmay-g-help']);
  });
});

describe('journey', () => {
  it('resolves ten ordered steps with sourced facts', () => {
    const steps = buildJourney(PMAY_G_RECORDS, JOURNEY, NOW);
    expect(steps.map((s) => s.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(steps.every((s) => s.state === 'shown' && s.facts.length > 0)).toBe(true);
  });
  it('marks steps withheld when facts are stale', () => {
    const steps = buildJourney(PMAY_G_RECORDS, JOURNEY, at('2027-06-01'));
    expect(steps.every((s) => s.state === 'withheld')).toBe(true);
  });
  it('throws on a reference to a missing fact', () => {
    expect(() => buildJourney(PMAY_G_RECORDS, [{ order: 1, id: 'x', title: 'x', where: 'x', refs: [['pmay-g-scheme', 'nope']] }], NOW)).toThrow(/missing fact/);
  });
});

describe('documents', () => {
  it('collects nothing, marks sourced items and keeps unnamed items unverified', () => {
    const list = buildDocumentList(DOCUMENTS, PMAY_G_RECORDS, NOW);
    expect(list.collectsNothing).toBe(true);
    const land = list.items.find((i) => i.item.startsWith('Land'));
    expect(land.showAsRequired).toBe(false);
    expect(land.label).toMatch(/unverified/);
    const job = list.items.find((i) => i.item.startsWith('MGNREGS'));
    expect(job.showAsRequired).toBe(true);
    expect(job.source.sourceUrl).toMatch(/dord\.gov\.in/);
  });
  it('stops showing items as required when the source is stale', () => {
    const list = buildDocumentList(DOCUMENTS, PMAY_G_RECORDS, at('2027-06-01'));
    expect(list.items.every((i) => !i.showAsRequired)).toBe(true);
  });
});

describe('help router', () => {
  it('resolves every topic to sourced steps', () => {
    for (const t of HELP_TOPICS) {
      const r = helpRoute(PMAY_G_RECORDS, HELP_ROUTES, t, NOW);
      expect(r.steps.length, t).toBeGreaterThan(0);
      expect(r.withheld, t).toEqual([]);
    }
  });
  it('cites the 15-day complaint window for a wrongly deleted household', () => {
    const r = helpRoute(PMAY_G_RECORDS, HELP_ROUTES, 'wrongly_deleted', NOW);
    expect(r.steps.some((s) => /fifteen-day/.test(s.value))).toBe(true);
  });
  it('rejects unknown topics and identifiers', () => {
    expect(() => helpRoute(PMAY_G_RECORDS, HELP_ROUTES, '1234 5678 9012', NOW)).toThrow();
    expect(() => helpRoute(PMAY_G_RECORDS, HELP_ROUTES, 'hello@example.com', NOW)).toThrow();
    expect(() => helpRoute(PMAY_G_RECORDS, HELP_ROUTES, undefined, NOW)).toThrow();
  });
});

describe('printable sheet and warning', () => {
  it('prints locators, marks history and includes the fraud warning', () => {
    const lines = printableGuide(PMAY_G_RECORDS, NOW, FRAUD_WARNING);
    const text = lines.join('\n');
    expect(text).toMatch(/not an approval or an application/);
    expect(text).toMatch(/HISTORY ONLY exclusionsFramework2022/);
    expect(text).toMatch(/printed p\. 18/);
    expect(text).toMatch(/awaiting maintainer review/);
  });
  it('fraud warning forbids collecting Aadhaar, OTP, bank details and fees', () => {
    expect(FRAUD_WARNING).toMatch(/does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee/);
  });
});
