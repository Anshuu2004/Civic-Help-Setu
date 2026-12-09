import { describe, it, expect, beforeEach } from 'vitest';
import {
  FEEDBACK_STORE_KEY,
  DEFAULT_FEEDBACK_CONFIG,
  seedSyntheticCases,
  listCasesForActor,
  markCaseResolved,
  validateFeedbackAnswers,
  containsSensitiveContent,
  saveFeedbackDraft,
  getFeedbackDraft,
  submitFeedback,
  declineSurvey,
  getFeedbackAggregate,
  updateFeedbackConfig,
  getFeedbackAuditLog,
  resetFeedbackStore,
} from './resolutionFeedbackService.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
    raw: () => data,
  };
}

const NOW = Date.parse('2026-12-09T10:00:00.000Z');
const admin = { role: 'admin', id: 'demo-admin' };
const reviewer = { role: 'reviewer', id: 'demo-reviewer' };
const officer = { role: 'case_officer', id: 'demo-officer' };
const citizenA = { role: 'citizen', id: 'demo-citizen-a' };
const citizenB = { role: 'citizen', id: 'demo-citizen-b' };
const citizenC = { role: 'citizen', id: 'demo-citizen-c' };
const good = { rating: 4, issueFixed: 'yes', ease: 5, comment: 'Fixed quickly.' };

let storage;
let opts;

beforeEach(() => {
  storage = memoryStorage();
  opts = { storage, now: NOW };
  seedSyntheticCases(opts);
});

describe('seeding and case listing', () => {
  it('seeds only once and never overwrites existing data', () => {
    expect(seedSyntheticCases(opts)).toEqual({ ok: true, seeded: false });
  });

  it('shows a citizen only their own cases', () => {
    const res = listCasesForActor(citizenA, opts);
    expect(res.cases.map((c) => c.caseId).sort()).toEqual(['SYN-1001']);
  });

  it('shows staff every case', () => {
    expect(listCasesForActor(officer, opts).cases).toHaveLength(5);
  });

  it('requires an actor', () => {
    expect(listCasesForActor(null, opts)).toMatchObject({ ok: false, status: 401 });
  });

  it('labels the official status separately from the survey state', () => {
    const view = listCasesForActor(citizenA, opts).cases.find((c) => c.caseId === 'SYN-1001');
    expect(view.officialStatusLabel).toMatch(/official/i);
    expect(view.surveyState).toBe('offered');
  });

  it('reads an expired offer as expired once the window passes', () => {
    const view = listCasesForActor({ role: 'citizen', id: 'demo-citizen-e' }, opts).cases.find((c) => c.caseId === 'SYN-1005');
    expect(view.surveyState).toBe('expired');
  });
});

describe('marking a case resolved', () => {
  it('opens the survey only after an authorised staff member resolves the case', () => {
    expect(listCasesForActor(officer, opts).cases.find((c) => c.caseId === 'SYN-1004').surveyState).toBeNull();
    const res = markCaseResolved({ actor: officer, caseId: 'SYN-1004' }, opts);
    expect(res.ok).toBe(true);
    expect(res.case.status).toBe('resolved');
    expect(res.case.surveyState).toBe('offered');
  });

  it('rejects a citizen, a reviewer and an anonymous caller', () => {
    expect(markCaseResolved({ actor: { role: 'citizen', id: 'demo-citizen-d' }, caseId: 'SYN-1004' }, opts).status).toBe(403);
    expect(markCaseResolved({ actor: reviewer, caseId: 'SYN-1004' }, opts).status).toBe(403);
    expect(markCaseResolved({ caseId: 'SYN-1004' }, opts).status).toBe(401);
  });

  it('rejects unknown and already-resolved cases', () => {
    expect(markCaseResolved({ actor: officer, caseId: 'NOPE' }, opts).status).toBe(404);
    expect(markCaseResolved({ actor: officer, caseId: 'SYN-1001' }, opts).status).toBe(409);
  });

  it('does not offer a survey when the feature is switched off', () => {
    updateFeedbackConfig({ actor: admin, patch: { enabled: false } }, opts);
    const res = markCaseResolved({ actor: officer, caseId: 'SYN-1004' }, opts);
    expect(res.case.surveyState).toBeNull();
    const submit = submitFeedback({ actor: { role: 'citizen', id: 'demo-citizen-d' }, caseId: 'SYN-1004', answers: good }, opts);
    expect(submit).toMatchObject({ ok: false, status: 409, error: 'survey_not_available' });
  });
});

describe('answer validation', () => {
  const cfg = DEFAULT_FEEDBACK_CONFIG;

  it('accepts a complete answer and trims the comment', () => {
    const r = validateFeedbackAnswers({ rating: '5', issueFixed: 'partly', comment: '  ok  ' }, cfg);
    expect(r.valid).toBe(true);
    expect(r.clean).toEqual({ rating: 5, issueFixed: 'partly', comment: 'ok' });
  });

  it('requires rating and issueFixed for a final submission', () => {
    const r = validateFeedbackAnswers({}, cfg);
    expect(Object.keys(r.errors).sort()).toEqual(['issueFixed', 'rating']);
  });

  it('allows empty answers for a draft', () => {
    expect(validateFeedbackAnswers({}, cfg, { partial: true }).valid).toBe(true);
  });

  it.each([0, 6, 2.5, 'abc', -1])('rejects rating %s', (rating) => {
    expect(validateFeedbackAnswers({ rating, issueFixed: 'yes' }, cfg).errors.rating).toBeTruthy();
  });

  it('rejects unknown fixed option and bad ease', () => {
    const r = validateFeedbackAnswers({ rating: 3, issueFixed: 'maybe', ease: 9 }, cfg);
    expect(r.errors.issueFixed).toBeTruthy();
    expect(r.errors.ease).toBeTruthy();
  });

  it('enforces the comment length limit exactly', () => {
    const base = { rating: 3, issueFixed: 'no' };
    expect(validateFeedbackAnswers({ ...base, comment: 'a'.repeat(500) }, cfg).valid).toBe(true);
    expect(validateFeedbackAnswers({ ...base, comment: 'a'.repeat(501) }, cfg).errors.comment).toBeTruthy();
  });

  it('rejects non-string comments', () => {
    expect(validateFeedbackAnswers({ rating: 3, issueFixed: 'no', comment: { x: 1 } }, cfg).errors.comment).toBeTruthy();
  });

  it('strips control characters from the comment', () => {
    const r = validateFeedbackAnswers({ rating: 3, issueFixed: 'no', comment: 'hi\u0000 there' }, cfg);
    expect(r.clean.comment).toBe('hi there');
  });

  it.each([
    'mail me at someone@example.org',
    'call 98765 43210',
    'my number 123412341234',
    'PAN ABCDE1234F',
    'otp: 123456',
    'password=hunter2',
  ])('rejects sensitive content: %s', (comment) => {
    expect(containsSensitiveContent(comment)).toBe(true);
    expect(validateFeedbackAnswers({ rating: 3, issueFixed: 'no', comment }, cfg).errors.comment).toBeTruthy();
  });

  it('does not flag ordinary text', () => {
    expect(containsSensitiveContent('The pipe was fixed in 3 days.')).toBe(false);
    expect(containsSensitiveContent('')).toBe(false);
    expect(containsSensitiveContent(null)).toBe(false);
  });
});

describe('draft, submit and decline', () => {
  it('saves a draft and returns it to the owner only', () => {
    const saved = saveFeedbackDraft({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 3 } }, opts);
    expect(saved).toMatchObject({ ok: true, status: 'draft' });
    expect(getFeedbackDraft({ actor: citizenA, caseId: 'SYN-1001' }, opts).draft.rating).toBe(3);
    expect(getFeedbackDraft({ actor: citizenB, caseId: 'SYN-1001' }, opts).status).toBe(403);
    expect(listCasesForActor(citizenA, opts).cases.find((c) => c.caseId === 'SYN-1001')).toMatchObject({ surveyState: 'draft', hasDraft: true });
  });

  it('rejects an invalid draft without changing state', () => {
    const res = saveFeedbackDraft({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 9 } }, opts);
    expect(res).toMatchObject({ ok: false, status: 400, error: 'validation_failed' });
    expect(getFeedbackDraft({ actor: citizenA, caseId: 'SYN-1001' }, opts).draft).toBeNull();
  });

  it('submits once and clears the draft', () => {
    saveFeedbackDraft({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 3 } }, opts);
    expect(submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: good }, opts)).toMatchObject({ ok: true, status: 'submitted' });
    expect(getFeedbackDraft({ actor: citizenA, caseId: 'SYN-1001' }, opts).draft).toBeNull();
  });

  it('blocks repeated submissions, even with different answers', () => {
    submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: good }, opts);
    const again = submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 1, issueFixed: 'no' } }, opts);
    expect(again).toMatchObject({ ok: false, status: 409, error: 'already_submitted' });
    expect(saveFeedbackDraft({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 2 } }, opts).status).toBe(409);
    expect(declineSurvey({ actor: citizenA, caseId: 'SYN-1001' }, opts).status).toBe(409);
  });

  it('keeps the first response when a repeat is attempted', () => {
    submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: good }, opts);
    submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 1, issueFixed: 'no' } }, opts);
    const stored = JSON.parse(storage.raw()[FEEDBACK_STORE_KEY]);
    expect(stored.cases['SYN-1001'].survey.response.rating).toBe(4);
  });

  it('keeps the survey optional: a citizen can decline and then cannot submit', () => {
    expect(declineSurvey({ actor: citizenB, caseId: 'SYN-1002' }, opts)).toMatchObject({ ok: true, status: 'declined' });
    expect(submitFeedback({ actor: citizenB, caseId: 'SYN-1002', answers: good }, opts)).toMatchObject({ status: 409, error: 'survey_declined' });
  });

  it('refuses another citizen, staff acting as owner, and anonymous callers', () => {
    expect(submitFeedback({ actor: citizenB, caseId: 'SYN-1001', answers: good }, opts).status).toBe(403);
    expect(submitFeedback({ actor: admin, caseId: 'SYN-1001', answers: good }, opts).status).toBe(403);
    expect(submitFeedback({ caseId: 'SYN-1001', answers: good }, opts).status).toBe(401);
    expect(submitFeedback({ actor: citizenA, caseId: 'NOPE', answers: good }, opts).status).toBe(404);
  });

  it('refuses a citizen who spoofs the role of the owner id with another role', () => {
    expect(submitFeedback({ actor: { role: 'reviewer', id: 'demo-citizen-a' }, caseId: 'SYN-1001', answers: good }, opts).status).toBe(403);
  });

  it('rejects a submission on an open case', () => {
    const res = submitFeedback({ actor: { role: 'citizen', id: 'demo-citizen-d' }, caseId: 'SYN-1004', answers: good }, opts);
    expect(res).toMatchObject({ ok: false, status: 409, error: 'survey_not_available' });
  });

  it('rejects an expired survey with 410', () => {
    const res = submitFeedback({ actor: { role: 'citizen', id: 'demo-citizen-e' }, caseId: 'SYN-1005', answers: good }, opts);
    expect(res).toMatchObject({ ok: false, status: 410, error: 'survey_expired' });
  });

  it('honours the window boundary', () => {
    const resolvedAt = Date.parse('2026-12-01T09:00:00.000Z');
    const edge = { storage, now: resolvedAt + 14 * 86_400_000 };
    expect(saveFeedbackDraft({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 2 } }, edge).ok).toBe(true);
    const after = { storage, now: resolvedAt + 14 * 86_400_000 + 1 };
    expect(submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: good }, after).status).toBe(410);
  });

  it('returns validation errors per field on submit', () => {
    const res = submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 0, comment: 'a@b.co' } }, opts);
    expect(res.status).toBe(400);
    expect(Object.keys(res.errors).sort()).toEqual(['comment', 'issueFixed', 'rating']);
  });
});

describe('aggregate view', () => {
  function submitAll() {
    submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 5, issueFixed: 'yes', comment: 'Great' } }, opts);
    submitFeedback({ actor: citizenB, caseId: 'SYN-1002', answers: { rating: 3, issueFixed: 'partly' } }, opts);
    submitFeedback({ actor: citizenC, caseId: 'SYN-1003', answers: { rating: 4, issueFixed: 'yes', comment: 'Okay' } }, opts);
  }

  it('is restricted to reviewers and admins', () => {
    expect(getFeedbackAggregate({ actor: citizenA }, opts).status).toBe(403);
    expect(getFeedbackAggregate({ actor: officer }, opts).status).toBe(403);
    expect(getFeedbackAggregate({}, opts).status).toBe(401);
    expect(getFeedbackAggregate({ actor: reviewer }, opts).ok).toBe(true);
  });

  it('suppresses details below the minimum group size', () => {
    submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 5, issueFixed: 'yes', comment: 'Great' } }, opts);
    const agg = getFeedbackAggregate({ actor: admin }, opts);
    expect(agg.overall.suppressed).toBe(true);
    expect(agg.overall.averageRating).toBeUndefined();
    expect(agg.comments).toEqual([]);
    expect(agg.totals.submitted).toBe(1);
  });

  it('computes totals, distribution and response rate once enough responses exist', () => {
    submitAll();
    const agg = getFeedbackAggregate({ actor: admin }, opts);
    expect(agg.overall).toMatchObject({ suppressed: false, count: 3, averageRating: 4, distribution: { 3: 1, 4: 1, 5: 1 }, issueFixed: { yes: 2, partly: 1, no: 0 } });
    expect(agg.totals).toMatchObject({ resolvedCases: 4, submitted: 3, expired: 1, responseRate: 75 });
    expect(agg.comments).toHaveLength(2);
  });

  it('never exposes owner identifiers in comments or categories', () => {
    submitAll();
    expect(JSON.stringify(getFeedbackAggregate({ actor: admin }, opts))).not.toMatch(/demo-citizen/);
  });

  it('suppresses small categories while showing the large overall group', () => {
    submitAll();
    const agg = getFeedbackAggregate({ actor: admin }, opts);
    expect(agg.byCategory['Water supply'].suppressed).toBe(true);
  });

  it('filters by category and counts declined surveys', () => {
    declineSurvey({ actor: citizenA, caseId: 'SYN-1001' }, opts);
    const agg = getFeedbackAggregate({ actor: admin, category: 'Water supply' }, opts);
    expect(agg.totals).toMatchObject({ resolvedCases: 2, declined: 1, expired: 1 });
  });

  it('reports zero rates on an empty store', () => {
    const empty = { storage: memoryStorage(), now: NOW };
    const agg = getFeedbackAggregate({ actor: admin }, empty);
    expect(agg.totals.responseRate).toBe(0);
    expect(agg.overall.suppressed).toBe(true);
  });
});

describe('configuration and audit log', () => {
  it('lets only admins change settings and validates each value', () => {
    expect(updateFeedbackConfig({ actor: reviewer, patch: { minGroupSize: 2 } }, opts).status).toBe(403);
    expect(updateFeedbackConfig({ actor: citizenA, patch: { minGroupSize: 2 } }, opts).status).toBe(403);
    expect(updateFeedbackConfig({ patch: { minGroupSize: 2 } }, opts).status).toBe(401);
    expect(updateFeedbackConfig({ actor: admin, patch: { minGroupSize: 0 } }, opts).errors.minGroupSize).toBeTruthy();
    expect(updateFeedbackConfig({ actor: admin, patch: { surveyWindowDays: 91 } }, opts).errors.surveyWindowDays).toBeTruthy();
    expect(updateFeedbackConfig({ actor: admin, patch: { maxCommentLength: 10 } }, opts).errors.maxCommentLength).toBeTruthy();
    expect(updateFeedbackConfig({ actor: admin, patch: { enabled: 'yes' } }, opts).errors.enabled).toBeTruthy();
    expect(updateFeedbackConfig({ actor: admin, patch: {} }, opts).error).toBe('no_changes');
  });

  it('applies a valid change to later checks', () => {
    updateFeedbackConfig({ actor: admin, patch: { minGroupSize: 1, maxCommentLength: 50 } }, opts);
    const long = submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: { ...good, comment: 'x'.repeat(51) } }, opts);
    expect(long.errors.comment).toBeTruthy();
    submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: good }, opts);
    expect(getFeedbackAggregate({ actor: admin }, opts).overall.suppressed).toBe(false);
  });

  it('records resolution, drafts, submissions, declines and config changes', () => {
    markCaseResolved({ actor: officer, caseId: 'SYN-1004' }, opts);
    saveFeedbackDraft({ actor: citizenA, caseId: 'SYN-1001', answers: { rating: 2 } }, opts);
    submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: good }, opts);
    declineSurvey({ actor: citizenB, caseId: 'SYN-1002' }, opts);
    updateFeedbackConfig({ actor: admin, patch: { surveyWindowDays: 30 } }, opts);
    const actions = getFeedbackAuditLog({ actor: reviewer }, opts).entries.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['seed_synthetic_cases', 'case_resolved', 'draft_saved', 'feedback_submitted', 'survey_declined', 'config_changed']));
    const cfg = getFeedbackAuditLog({ actor: admin }, opts).entries.find((e) => e.action === 'config_changed');
    expect(cfg.detail).toBe('surveyWindowDays: 14 -> 30');
    expect(cfg.actorRole).toBe('admin');
  });

  it('never stores comment text in the audit log and does not log rejected attempts', () => {
    submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: { ...good, comment: 'Unique words here' } }, opts);
    submitFeedback({ actor: citizenB, caseId: 'SYN-1001', answers: good }, opts);
    const log = getFeedbackAuditLog({ actor: admin }, opts).entries;
    expect(JSON.stringify(log)).not.toMatch(/Unique words/);
    expect(log.filter((e) => e.action === 'feedback_submitted')).toHaveLength(1);
  });

  it('restricts the audit log to reviewers and admins and lists newest first', () => {
    expect(getFeedbackAuditLog({ actor: citizenA }, opts).status).toBe(403);
    markCaseResolved({ actor: officer, caseId: 'SYN-1004' }, opts);
    expect(getFeedbackAuditLog({ actor: admin }, opts).entries[0].action).toBe('case_resolved');
  });

  it('allows only admins to reset', () => {
    expect(resetFeedbackStore({ actor: reviewer }, opts).status).toBe(403);
    expect(resetFeedbackStore({ actor: admin }, opts).ok).toBe(true);
    expect(listCasesForActor(officer, opts).cases).toHaveLength(0);
  });
});

describe('storage failures and corruption', () => {
  it('reports a write failure instead of claiming success', () => {
    const broken = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    const res = seedSyntheticCases({ storage: broken, now: NOW });
    expect(res).toMatchObject({ ok: false, status: 500, error: 'storage_unavailable' });
  });

  it('recovers from a corrupt blob', () => {
    const bad = memoryStorage({ [FEEDBACK_STORE_KEY]: '{not json' });
    expect(listCasesForActor(officer, { storage: bad, now: NOW }).cases).toEqual([]);
  });

  it('ignores a malformed shape without crashing', () => {
    const odd = memoryStorage({ [FEEDBACK_STORE_KEY]: JSON.stringify({ cases: 5, auditLog: 'x', config: null }) });
    expect(listCasesForActor(officer, { storage: odd, now: NOW }).ok).toBe(true);
  });

  it('works without any storage (in-memory fallback)', () => {
    const o = { storage: null, now: NOW };
    resetFeedbackStore({ actor: admin }, o);
    expect(seedSyntheticCases(o).seeded).toBe(true);
    expect(submitFeedback({ actor: citizenA, caseId: 'SYN-1001', answers: good }, o).ok).toBe(true);
  });
});
