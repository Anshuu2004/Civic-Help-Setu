import { describe, it, expect } from 'vitest';
import {
  ROUTE_STATUS,
  applicationJourney,
  compareRoutes,
  diffRecords,
  documentChecklist,
  evaluateRecord,
  listRecords,
  printableGuide,
  routeForState,
} from './issue2519PmKusumStateApplicationService.js';
import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { ROUTE_RECORDS, SAFETY_WARNINGS, BENEFIT_TYPES, NOT_FOUND, STATES_WITH_ROUTE } from '../data/issue2519PmKusumStateApplicationData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const HOSTS = ['icssr.org', 'sansad.in'];
const byId = (id) => ROUTE_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 8 State routes plus the general journey and the status record, 49 sourced facts', () => {
    expect(ROUTE_RECORDS).toHaveLength(10);
    expect(STATES_WITH_ROUTE).toEqual(['Telangana', 'Assam', 'Himachal Pradesh', 'Jharkhand', 'Ladakh', 'Tamil Nadu', 'Tripura', 'Punjab']);
    expect(ROUTE_RECORDS.flatMap((r) => Object.values(r.facts))).toHaveLength(49);
    expect(new Set(ROUTE_RECORDS.map((r) => r.id)).size).toBe(10);
  });
  it('every fact has an official source, locator, quote of at most 25 words, verified date and a date or basis', () => {
    for (const r of ROUTE_RECORDS) {
      for (const [k, f] of Object.entries(r.facts)) {
        expect(evaluateSupportFact(f, TODAY, { extraHosts: HOSTS }).shown, `${r.id}.${k}`).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
  });
  it('all records are pending review, never show an open window and give no registration address', () => {
    for (const r of ROUTE_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.windowStatus).toBe('not_announced');
      expect(evaluateRecord(r, TODAY).application.windowStatus).toBe('not_announced');
      expect(JSON.stringify(r.application)).not.toMatch(/https?:\/\/|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/);
    }
  });
  it('labels each State route as online, offline or both, as the chart says', () => {
    const kinds = Object.fromEntries(ROUTE_RECORDS.filter((r) => r.state).map((r) => [r.state, r.routeKind]));
    expect(kinds).toEqual({ Telangana: 'online', Assam: 'online', 'Himachal Pradesh': 'online', Jharkhand: 'online', Ladakh: 'offline', 'Tamil Nadu': 'online_or_offline', Tripura: 'offline', Punjab: 'online' });
  });
  it('states the State-specific payees, fees and documents as printed', () => {
    expect(byId('route-telangana').facts.beneficiaryShare.value).toMatch(/paid to TSREDCO/);
    expect(byId('route-ladakh').facts.fee.value).toMatch(/Rs 20 per form/);
    expect(byId('route-tamil-nadu').facts.farmerContribution.value).toMatch(/demand draft in favour of the selected company/);
    expect(byId('route-punjab').facts.scCertificate.value).toMatch(/only for SC farmers/);
    expect(byId('route-jharkhand').facts.addressProof.value).toMatch(/Aadhaar, voter ID or ration card/);
    expect(byId('route-tripura').facts.documents.value).toMatch(/not less than 3 months old/);
  });
  it('records the dated gaps and the chart age basis', () => {
    expect(NOT_FOUND.join(' ')).toMatch(/grievance telephone number/);
    expect(NOT_FOUND.join(' ')).toMatch(/status-tracking/);
    for (const r of ROUTE_RECORDS.filter((x) => x.state)) {
      expect(r.routeDocumentDate).toMatch(/^2022-10-\d\d$/);
      expect(Object.values(r.facts).filter((f) => f.sourceUrl.includes('Agencies%20component%20B') || f.sourceUrl.includes('Punjab_14')).every((f) => /file name carries/.test(f.dateBasis))).toBe(true);
    }
  });
  it('has anti-fraud warnings and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    const keys = new Set(ROUTE_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
});

describe('chart age and freshness', () => {
  it('State charts from October 2022 are not shown as current on 2026-12-07', () => {
    for (const r of ROUTE_RECORDS.filter((x) => x.state)) {
      const v = evaluateRecord(r, TODAY);
      expect(v.routeStatus, r.id).toBe(ROUTE_STATUS.OLD);
      expect(v.showAsCurrent).toBe(false);
      expect(v.routeAgeDays).toBeGreaterThan(1500);
      expect(v.routeStatusText).toMatch(/Confirm with your State agency/);
      expect(v.programme.status).toBe('in_approved_period');
    }
  });
  it('the general journey and status records are current while their facts are fresh', () => {
    for (const id of ['route-generic-sia-journey', 'route-status-and-grievance']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.routeStatus).toBe(ROUTE_STATUS.NOT_A_STATE_CHART);
      expect(v.showAsCurrent).toBe(true);
    }
  });
  it('a chart under a year old would be shown as recent', () => {
    const fresh = { ...byId('route-telangana'), routeDocumentDate: '2026-10-17' };
    const v = evaluateRecord(fresh, TODAY);
    expect(v.routeStatus).toBe(ROUTE_STATUS.RECENT);
    expect(v.showAsCurrent).toBe(true);
    const day365 = evaluateRecord({ ...byId('route-telangana'), routeDocumentDate: '2025-12-07' }, TODAY);
    expect(day365.routeStatus).toBe(ROUTE_STATUS.RECENT);
    expect(evaluateRecord({ ...byId('route-telangana'), routeDocumentDate: '2025-12-06' }, TODAY).routeStatus).toBe(ROUTE_STATUS.OLD);
    expect(evaluateRecord({ ...byId('route-telangana'), routeDocumentDate: '2027-01-01' }, TODAY).routeStatus).toBe(ROUTE_STATUS.OLD);
    expect(evaluateRecord({ ...byId('route-telangana'), routeDocumentDate: 'not-a-date' }, TODAY).routeStatus).toBe(ROUTE_STATUS.OLD);
  });
  it('stale facts are withheld on day 91 and nothing is current', () => {
    const v = evaluateRecord(byId('route-generic-sia-journey'), at('2027-03-08'));
    expect(v.programme.status).toBe('stale');
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('without the Parliament host the Lok Sabha facts are withheld', () => {
    const v = evaluateRecord(byId('route-status-and-grievance'), TODAY, { extraHosts: ['icssr.org'] });
    expect(v.withheld.map((w) => w.field).sort()).toEqual(['period', 'responsibility']);
  });
  it('groups records: old charts apart from current general records', () => {
    const g = listRecords(ROUTE_RECORDS, TODAY);
    expect(g.current.map((v) => v.id).sort()).toEqual(['route-generic-sia-journey', 'route-status-and-grievance']);
    expect(g.oldCharts).toHaveLength(8);
    expect(listRecords(ROUTE_RECORDS, TODAY, { routeKind: 'offline' }).oldCharts.map((v) => v.state).sort()).toEqual(['Ladakh', 'Tripura']);
  });
});

describe('State lookups', () => {
  it('returns the route for a State with a chart and "not read" for one without', () => {
    const t = routeForState(ROUTE_RECORDS, TODAY, 'Telangana');
    expect(t.listed).toBe(true);
    expect(t.view.routeKind).toBe('online');
    const k = routeForState(ROUTE_RECORDS, TODAY, 'Kerala');
    expect(k.listed).toBe(false);
    expect(k.message).toMatch(/No State chart/);
    expect(k.generalProcess).toBe('route-generic-sia-journey');
  });
  it('accepts only a listed State name', () => {
    expect(() => routeForState(ROUTE_RECORDS, TODAY, 'Atlantis')).toThrow(/state must be one of/);
    expect(() => routeForState(ROUTE_RECORDS, TODAY, '9876543210')).toThrow();
    expect(() => applicationJourney(ROUTE_RECORDS, TODAY, 'someone@example.com')).toThrow();
    expect(() => documentChecklist(ROUTE_RECORDS, TODAY, undefined)).toThrow();
  });
  it('lists document names only, with the chart age and a privacy line', () => {
    const d = documentChecklist(ROUTE_RECORDS, TODAY, 'Punjab');
    expect(d.documents.map((x) => x.field)).toEqual(['documents', 'scCertificate', 'microIrrigation']);
    expect(d.routeStatus).toBe(ROUTE_STATUS.OLD);
    expect(d.privacy).toMatch(/does not collect or store any document or identity number/);
    expect(documentChecklist(ROUTE_RECORDS, TODAY, 'Goa')).toMatchObject({ listed: false, documents: [] });
  });
  it('compares routes with chart age and no State shown as current', () => {
    const rows = compareRoutes(ROUTE_RECORDS, TODAY);
    expect(rows).toHaveLength(8);
    expect(rows.every((r) => r.showAsCurrent === false && r.routeStatus === ROUTE_STATUS.OLD)).toBe(true);
  });
});

describe('application journey', () => {
  it('gives seven numbered steps, sourced where read, with chart age on State steps and no open window', () => {
    const j = applicationJourney(ROUTE_RECORDS, TODAY, 'Tamil Nadu');
    expect(j.steps.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // the Tamil Nadu chart names no documents, so step 2 says it was not read; every other step is sourced
    expect(j.steps.map((s) => s.sourced)).toEqual([true, false, true, true, true, true, true]);
    expect(j.steps[0].chartStatus).toBe(ROUTE_STATUS.OLD);
    expect(j.steps[4].detail).toMatch(/demand draft/);
    expect(j.windowStatus).toBe('not_announced');
    expect(JSON.stringify(j)).not.toMatch(/now open|window is open|applications are open/i);
  });
  it('uses the general farmer-share step where the State chart has none', () => {
    const j = applicationJourney(ROUTE_RECORDS, TODAY, 'Ladakh');
    expect(j.steps[4].field).toBe('farmerShare');
    expect(j.steps[3].sourced).toBe(false);
  });
  it('gives no steps for a State without a chart', () => {
    const j = applicationJourney(ROUTE_RECORDS, TODAY, 'Bihar');
    expect(j).toMatchObject({ listed: false, steps: [] });
    expect(j.message).toMatch(/Ask your State implementing agency/);
  });
  it('steps become unsourced when facts are stale', () => {
    const j = applicationJourney(ROUTE_RECORDS, at('2027-03-08'), 'Assam');
    expect(j.steps.every((s) => !s.sourced)).toBe(true);
  });
});

describe('change detection and printable guide', () => {
  it('reuses the diff and flags a changed value for review', () => {
    const a = byId('route-ladakh');
    const b = { ...a, version: 2, facts: { ...a.facts, fee: { ...a.facts.fee, value: 'Changed.' } } };
    const d = diffRecords(a, b);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes[0]).toMatchObject({ field: 'facts.fee', to: 'Changed.' });
    expect(() => diffRecords(a, a)).toThrow(/higher version/);
  });
  it('printable lines carry source, locator, dates and the chart-age warning', () => {
    const lines = printableGuide(ROUTE_RECORDS, TODAY);
    expect(lines[1]).toMatch(/grievance telephone number/);
    const t = lines.find((l) => l.startsWith('- PM-KUSUM Component B application route: Telangana'));
    expect(t).toMatch(/more than one year old/);
    expect(t).toMatch(/Awaiting maintainer review/);
    expect(lines.some((l) => l.includes('Telangana_17.10.2022.pdf') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
    expect(lines.filter((l) => l.includes('window status: not announced'))).toHaveLength(10);
  });
});
