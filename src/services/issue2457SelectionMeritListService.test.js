import { describe, it, expect } from 'vitest';
import { compareSchemes, datedNotices, diffRecords, evaluateRecord, evaluateWindow, findIntegrityProblems, printableExplainer, selectionStages, whatNext } from './issue2457SelectionMeritListService.js';
import { SAFETY_NOTES, SELECTION_RECORDS as R, STAGES } from '../data/issue2457SelectionMeritListData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const NOW = at('2026-12-08');
const raj = R[0];
const pmay = R[1];

describe('researched records', () => {
  it('has 2 records, pending review, none open', () => {
    expect(R).toHaveLength(2);
    for (const r of R) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(evaluateRecord(r, STAGES, NOW).window.showAsOpen).toBe(false);
    }
  });
  it('passes integrity and shows all 14 facts on 2026-12-08', () => {
    expect(findIntegrityProblems(R, NOW)).toEqual([]);
    expect(R.flatMap((r) => evaluateRecord(r, STAGES, NOW).facts)).toHaveLength(14);
  });
  it('withholds stages once stale (>90 days)', () => {
    const s = selectionStages(raj, STAGES, at('2027-04-01'));
    expect(s.find((x) => x.id === 'merit_list').status).toBe('withheld');
  });
});

describe('stages: documented versus not found', () => {
  it('Rajasthan documents merit list, cut-off and verification but not a draw or waiting list', () => {
    const s = Object.fromEntries(selectionStages(raj, STAGES, NOW).map((x) => [x.id, x.status]));
    expect(s).toMatchObject({ merit_list: 'documented', cut_off: 'documented', verification: 'documented', draw: 'not_found_in_sources_read', waiting_list: 'not_found_in_sources_read', grievance: 'not_found_in_sources_read' });
  });
  it('PMAY-U documents committee verification and transparent allotment but no merit list or lottery', () => {
    const s = Object.fromEntries(selectionStages(pmay, STAGES, NOW).map((x) => [x.id, x.status]));
    expect(s).toMatchObject({ verification: 'documented', transparent_allotment: 'documented', merit_list: 'not_found_in_sources_read', draw: 'not_found_in_sources_read', waiting_list: 'not_found_in_sources_read' });
  });
  it('compareSchemes lists every stage for both schemes', () => {
    const c = compareSchemes(R, STAGES, NOW);
    expect(c).toHaveLength(STAGES.length);
    expect(c.find((x) => x.stage === 'merit_list').schemes.map((x) => x.status)).toEqual(['documented', 'not_found_in_sources_read']);
  });
  it('says the cut-off varies by district, stream and board (no single number)', () => {
    const cut = evaluateRecord(raj, STAGES, NOW).stages.find((x) => x.id === 'cut_off');
    expect(cut.value).toMatch(/no single cut-off number/);
  });
});

describe('dated notices and the window', () => {
  it('lists notices newest first with ages and labels earlier-session lists historical', () => {
    const n = datedNotices(raj, NOW);
    expect(n[0]).toMatchObject({ id: 'portal-extension', date: '2026-11-30', ageDays: 8 });
    expect(n.find((x) => x.id === 'final-merit-list-12th')).toMatchObject({ historicalSession: true, session: '2025-26' });
    expect(n.find((x) => x.id === 'portal-opening').historicalSession).toBe(false);
  });
  it('compares the printed deadline with today but never shows it open', () => {
    const d = datedNotices(raj, NOW).find((x) => x.id === 'portal-extension').deadline;
    expect(d).toMatchObject({ date: '2026-12-31', status: 'in_future', daysLeft: 23, showAsOpen: false });
    expect(datedNotices(raj, at('2027-01-05')).find((x) => x.id === 'portal-extension').deadline.status).toBe('passed');
  });
  it('window: deadline noticed but opening date unread, never open while pending review', () => {
    expect(evaluateWindow(raj, NOW)).toMatchObject({ status: 'deadline_noticed_open_date_unread', showAsOpen: false, daysToDeadline: 23 });
    expect(evaluateWindow(raj, at('2027-01-05')).status).toBe('deadline_passed');
  });
  it('opens only with both dates, a notice link, approval and fresh verification', () => {
    const full = { ...raj, reviewStatus: 'approved', application: { opensOn: '2026-09-29', closesOn: '2026-12-31', noticeUrl: raj.application.noticeUrl } };
    expect(evaluateWindow(full, NOW).showAsOpen).toBe(true);
    expect(evaluateWindow({ ...full, reviewStatus: 'pending_review' }, NOW).showAsOpen).toBe(false);
    expect(evaluateWindow({ ...full, application: { ...full.application, noticeUrl: null } }, NOW).showAsOpen).toBe(false);
    expect(evaluateWindow(full, at('2027-03-01')).showAsOpen).toBe(false);
  });
});

describe('whatNext', () => {
  it('for "not on list" points to the lists and says the waiting list and correction window are not found', () => {
    const r = whatNext(R, STAGES, { schemeId: raj.id, situation: 'not_on_list' }, NOW);
    expect(r.steps.map((s) => s.stage)).toEqual(['merit_list', 'cut_off', 'correction']);
    expect(r.unverified.map((u) => u.stage)).toEqual(['waiting_list']);
    expect(r.decision).toBe('none');
  });
  it('for a rejected PMAY-U application gives the rejected list and grievance route', () => {
    const r = whatNext(R, STAGES, { schemeId: pmay.id, situation: 'application_rejected' }, NOW);
    expect(r.steps.map((s) => s.stage)).toEqual(['correction', 'grievance']);
  });
  it('rejects bad input', () => {
    expect(() => whatNext(R, STAGES, { schemeId: raj.id, situation: 'x' }, NOW)).toThrow();
    expect(() => whatNext(R, STAGES, { schemeId: 'nope', situation: 'not_on_list' }, NOW)).toThrow(/Unknown/);
    expect(() => whatNext(R, STAGES, { schemeId: raj.id, situation: 'not_on_list', aadhaar: '1' }, NOW)).toThrow(/not accepted/);
    expect(() => whatNext(R, STAGES, { schemeId: '123456789012', situation: 'not_on_list' }, NOW)).toThrow();
  });
});

describe('review support', () => {
  it('diffRecords flags changes', () => {
    const a = { ...pmay, version: 2, facts: { ...pmay.facts, committee: { ...pmay.facts.committee, value: 'x' } } };
    expect(diffRecords(pmay, a).requiresHumanReview).toBe(true);
  });
  it('printable explainer has provenance, not-found stages, notices and safety notes', () => {
    const t = printableExplainer(R, STAGES, NOW, SAFETY_NOTES).join('\n');
    expect(t).toMatch(/Lottery or draw: not found in sources read/);
    expect(t).toMatch(/Notice 2026-11-30/);
    expect(t).toMatch(/Safety: Civic Help Setu never asks for Aadhaar/);
    expect(t).not.toMatch(/window open/);
  });
});
