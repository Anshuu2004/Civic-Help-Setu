// Tests for the meeting action-item tracker (#2801).
// All fixtures are SYNTHETIC: invented bodies, offices and dates. No real minutes.
import { describe, it, expect } from 'vitest';
import {
  createTrackerState, extractActionItems, evaluateExtraction, ingestMinutes, reviewItem, publishItem,
  updateFollowUp, fileCorrection, resolveCorrection, appealCorrection, getPublicView, getRestrictedView,
  buildFollowUpReport, exportAudit, verifyAuditChain, applyRetention, effectiveFollowUp, redactText,
  hashString, addDays, daysBetween, parseIsoDate, TrackerError, MODEL_LIMITATIONS, LIMITS,
} from './meetingActionItemTrackerService.js';

const OFFICIAL = { id: 'off_alpha', role: 'official' };
const OFFICIAL2 = { id: 'off_beta', role: 'official' };
const AUDITOR = { id: 'aud_one', role: 'auditor' };
const PUBLIC = { id: 'pub_one', role: 'public' };
const MEETING = '2026-03-10';
const NOW = '2026-03-20';

const MINUTES_TEXT = [
  'Present: members as per attendance register.',
  '1. The Executive Engineer shall repair the lane lights in Ward 5 by 2026-04-15.',
  '2. Resolved that the Health Officer will clear the drain silt within 15 days.',
  '3. Sanitary Inspector and Revenue Officer are directed to report on encroachment by 20 April 2026.',
  '4. The committee noted the budget statement.',
  '5. Secretary to be informed; action to be reviewed by next meeting.',
  '6. Commissioner shall circulate the tender notice; contact Shri Ramesh Kumar on 9876543210.',
  '7. Water supply timing discussed.',
  '8. Executive Engineer should consider extra tankers if possible.',
].join('\n');

const baseInput = (over = {}) => ({
  jurisdiction: { state: 'Exampleland', body: 'Sample Municipal Council', ward: null },
  meetingDate: MEETING,
  status: 'CONFIRMED',
  version: 1,
  effectiveDate: '2026-03-18',
  source: { title: 'Sample council minutes, March 2026 (synthetic)', url: 'https://example.invalid/minutes/2026-03' },
  authorization: { basis: 'OFFICIAL_RECORD', reference: 'REG-001' },
  text: MINUTES_TEXT,
  ...over,
});

const ingested = (over, state = createTrackerState()) => ingestMinutes(state, baseInput(over), OFFICIAL, NOW);
const code = (fn) => { try { fn(); } catch (e) { return e instanceof TrackerError ? e.code : `other:${e.message}`; } return 'none'; };

describe('date helpers', () => {
  it('validates calendar dates strictly', () => {
    expect(parseIsoDate('2026-02-29')).toBeNull();
    expect(parseIsoDate('2028-02-29')).toBe('2028-02-29');
    expect(parseIsoDate('2026-13-01')).toBeNull();
    expect(parseIsoDate('26-01-01')).toBeNull();
    expect(parseIsoDate(null)).toBeNull();
  });
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-30', 5)).toBe('2027-01-04');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(daysBetween('2026-03-10', '2026-03-20')).toBe(10);
  });
});

describe('extraction', () => {
  const items = extractActionItems(MINUTES_TEXT, { meetingDate: MEETING });
  const byLine = (n) => items.find((i) => i.lineIndex === n);

  it('finds action lines and skips attendance, notes and plain discussion', () => {
    expect(items.map((i) => i.lineIndex)).toEqual([1, 2, 3, 5, 6, 8]);
  });
  it('reads owner and explicit ISO due date', () => {
    expect(byLine(1)).toMatchObject({ owner: 'Executive Engineer', dueDate: '2026-04-15', dueKind: 'EXPLICIT', band: 'HIGH' });
  });
  it('resolves relative dates from the meeting date', () => {
    expect(byLine(2)).toMatchObject({ owner: 'Health Officer', dueDate: '2026-03-25', dueKind: 'RELATIVE' });
  });
  it('refuses to guess between two owners', () => {
    expect(byLine(3).owner).toBeNull();
    expect([...byLine(3).ownerCandidates].sort()).toEqual(['Revenue Officer', 'Sanitary Inspector']);
    expect(byLine(3).flags).toContain('AMBIGUOUS_OWNER');
    expect(byLine(3).dueDate).toBe('2026-04-20');
  });
  it('marks next-meeting deadlines as unresolved, not as a date', () => {
    expect(byLine(5)).toMatchObject({ dueDate: null, dueKind: 'NEXT_MEETING' });
    expect(byLine(5).flags).toContain('DUE_NEXT_MEETING');
  });
  it('redacts names and phone numbers in evidence and keeps counts only', () => {
    const it6 = byLine(6);
    expect(it6.text).not.toMatch(/Ramesh|9876543210/);
    expect(it6.text).toContain('[NAME]');
    expect(it6.text).toContain('[PHONE]');
    expect(it6.redactions).toEqual({ PHONE: 1, NAME: 1 });
  });
  it('hedged weak cues get low confidence and a flag', () => {
    expect(byLine(8).flags).toContain('HEDGED');
    expect(byLine(8).band).toBe('LOW');
    expect(byLine(8).uncertainty).toBeCloseTo(1 - byLine(8).confidence, 2);
  });
  it('confidence is explainable and bounded', () => {
    for (const i of items) {
      expect(i.confidence).toBeGreaterThanOrEqual(0);
      expect(i.confidence).toBeLessThanOrEqual(1);
      expect(i.reasons.length).toBeGreaterThan(0);
    }
  });
  it('is deterministic', () => {
    expect(extractActionItems(MINUTES_TEXT, { meetingDate: MEETING })).toEqual(items);
  });
  it('rejects ambiguous dates, past dates and impossible dates instead of guessing', () => {
    const t = (s) => extractActionItems(s, { meetingDate: MEETING })[0];
    expect(t('Secretary shall file it by 2026-04-01 and again by 2026-05-01.')).toMatchObject({ dueDate: null, dueKind: 'AMBIGUOUS' });
    expect(t('Secretary shall file it by 2026-02-01.').flags).toContain('DUE_BEFORE_MEETING');
    expect(t('Secretary shall file it by 2026-02-30.').flags).toContain('INVALID_DATE');
    expect(t('Secretary shall file it by 31/04/2026.').flags).toContain('INVALID_DATE');
  });
  it('reads day-first numeric dates, month names and number words', () => {
    const t = (s) => extractActionItems(s, { meetingDate: MEETING })[0];
    expect(t('Secretary shall file it by 03/04/2026.').dueDate).toBe('2026-04-03');
    expect(t('Secretary shall file it by April 3rd, 2026.').dueDate).toBe('2026-04-03');
    expect(t('Secretary shall file it within two weeks.').dueDate).toBe('2026-03-24');
    expect(t('Secretary shall file it within 1 month.').dueDate).toBe('2026-04-09');
  });
  it('reads Hindi cues and roles', () => {
    const [h] = extractActionItems('\u0906\u092f\u0941\u0915\u094d\u0924 \u0915\u094b \u0928\u093f\u0930\u094d\u0926\u0947\u0936 \u0926\u093f\u092f\u093e \u0917\u092f\u093e 2026-04-01', { meetingDate: MEETING });
    expect(h).toMatchObject({ owner: 'Commissioner', dueDate: '2026-04-01' });
  });
  it('lowers confidence for a poor transcript', () => {
    const [good] = extractActionItems('Secretary shall file it by 2026-04-01.', { meetingDate: MEETING });
    const [poor] = extractActionItems('Secretary shall file it by 2026-04-01.', { meetingDate: MEETING, transcriptConfidence: 0.6 });
    expect(poor.confidence).toBeLessThan(good.confidence);
    expect(poor.flags).toContain('LOW_TRANSCRIPT_CONFIDENCE');
  });
  it('handles empty, huge and malformed input', () => {
    expect(extractActionItems('', { meetingDate: MEETING })).toEqual([]);
    expect(extractActionItems(null, { meetingDate: MEETING })).toEqual([]);
    expect(code(() => extractActionItems('x'.repeat(LIMITS.maxTextChars + 1), { meetingDate: MEETING }))).toBe('TOO_LARGE');
    expect(code(() => extractActionItems('a', { meetingDate: 'bad' }))).toBe('INVALID_DATE');
    expect(code(() => extractActionItems('a', { meetingDate: MEETING, transcriptConfidence: 2 }))).toBe('INVALID_INPUT');
  });
  it('caps items per minutes', () => {
    const many = Array.from({ length: 600 }, (_, i) => `Secretary shall do task ${i}.`).join('\n');
    expect(extractActionItems(many, { meetingDate: MEETING })).toHaveLength(LIMITS.maxItemsPerMinutes);
  });
  it('resists pathological input quickly', () => {
    const t0 = Date.now();
    extractActionItems(`${'a '.repeat(50000)}shall ${'1'.repeat(50000)}`, { meetingDate: MEETING });
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it('does not treat injected markup as anything special and keeps it as inert text', () => {
    const [x] = extractActionItems('Secretary shall fix <script>alert(1)</script> now', { meetingDate: MEETING });
    expect(typeof x.text).toBe('string');
    expect(x.owner).toBe('Secretary');
  });
});

describe('evaluation on a labelled synthetic set', () => {
  const gold = [
    { lineIndex: 1, owner: 'Executive Engineer', dueDate: '2026-04-15' },
    { lineIndex: 2, owner: 'Health Officer', dueDate: '2026-03-25' },
    { lineIndex: 3, owner: null, dueDate: '2026-04-20' },
    { lineIndex: 5, owner: null, dueDate: null },
    { lineIndex: 6, owner: 'Commissioner', dueDate: null },
  ];
  it('reports precision, recall and field accuracy', () => {
    const ev = evaluateExtraction(extractActionItems(MINUTES_TEXT, { meetingDate: MEETING }), gold);
    expect(ev.recall).toBe(1);
    expect(ev.falsePositives).toBe(1); // the hedged "should consider" line, deliberately flagged LOW
    expect(ev.precision).toBeCloseTo(5 / 6, 2);
    // Line 5 ("Secretary to be informed") gets Secretary as owner although the Secretary is only
    // informed: a known limit of role matching, kept in the set on purpose.
    expect(ev.ownerAccuracy).toBe(0.8);
    expect(ev.dueDateAccuracy).toBe(1);
  });
  it('handles empty sets', () => {
    expect(evaluateExtraction([], [])).toMatchObject({ precision: 1, recall: 1 });
  });
});

describe('redaction', () => {
  it('masks email, Aadhaar-shaped, PAN-shaped and phone values', () => {
    const r = redactText('mail a.b@example.invalid, id 1234 5678 9012, PAN ABCDE1234F, call +91 98765 43210');
    expect(r.text).toBe('mail [EMAIL], id [AADHAAR], PAN [PAN], call [PHONE]');
    expect(r.counts).toEqual({ EMAIL: 1, AADHAAR: 1, PAN: 1, PHONE: 1 });
  });
  it('leaves plain text alone', () => {
    expect(redactText('Ward 5 lane lights').text).toBe('Ward 5 lane lights');
  });
});

describe('ingest and conflict resolution', () => {
  it('requires an official and an authorization basis', () => {
    expect(code(() => ingestMinutes(createTrackerState(), baseInput(), PUBLIC, NOW))).toBe('FORBIDDEN');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput(), AUDITOR, NOW))).toBe('FORBIDDEN');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput({ authorization: {} }), OFFICIAL, NOW))).toBe('NOT_AUTHORIZED');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput({ authorization: { basis: 'GUESS', reference: 'x' } }), OFFICIAL, NOW))).toBe('NOT_AUTHORIZED');
  });
  it('rejects bad actors, ids that look like contact details and bad urls', () => {
    expect(code(() => ingestMinutes(createTrackerState(), baseInput(), { id: 'a@b.invalid', role: 'official' }, NOW))).toBe('FORBIDDEN');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput(), null, NOW))).toBe('FORBIDDEN');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput({ source: { title: 't', url: 'http://x.invalid' } }), OFFICIAL, NOW))).toBe('INVALID_URL');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput({ source: { title: 't', url: 'https://u:p@x.invalid' } }), OFFICIAL, NOW))).toBe('INVALID_URL');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput({ source: { title: 't', url: 'javascript:alert(1)' } }), OFFICIAL, NOW))).toBe('INVALID_URL');
  });
  it('validates dates, status and version', () => {
    expect(code(() => ingestMinutes(createTrackerState(), baseInput({ meetingDate: '2027-01-01' }), OFFICIAL, NOW))).toBe('INVALID_DATE');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput({ effectiveDate: '2026-03-01' }), OFFICIAL, NOW))).toBe('INVALID_DATE');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput({ status: 'FINAL' }), OFFICIAL, NOW))).toBe('INVALID_INPUT');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput({ version: 0 }), OFFICIAL, NOW))).toBe('INVALID_INPUT');
    expect(code(() => ingestMinutes(createTrackerState(), baseInput({ jurisdiction: {} }), OFFICIAL, NOW))).toBe('INVALID_INPUT');
  });
  it('stores a hash and redacted evidence, never the raw text', () => {
    const { state } = ingested();
    const blob = JSON.stringify(state);
    expect(blob).not.toContain('Ramesh');
    expect(blob).not.toContain('9876543210');
    expect(blob).not.toContain('Present: members as per attendance register');
    expect(Object.values(state.minutes)[0].textHash).toMatch(/^[0-9a-f]{28}$/);
  });
  it('does not mutate the input state', () => {
    const s0 = createTrackerState();
    const snap = JSON.stringify(s0);
    ingested(undefined, s0);
    expect(JSON.stringify(s0)).toBe(snap);
  });
  it('flags duplicates and same-version conflicts', () => {
    const { state } = ingested();
    expect(code(() => ingested(undefined, state))).toBe('DUPLICATE');
    expect(code(() => ingested({ text: 'Secretary shall do something else.' }, state))).toBe('CONFLICT');
  });
  it('a confirmed record supersedes a draft: unpublished items are superseded', () => {
    const d = ingested({ status: 'DRAFT' });
    const c = ingested({ status: 'CONFIRMED', version: 1, text: 'Secretary shall file the report by 2026-04-30.' }, d.state);
    const draftItem = d.itemIds[0];
    expect(c.state.items[draftItem].status).toBe('SUPERSEDED');
    expect(Object.values(c.state.minutes).filter((m) => !m.superseded)).toHaveLength(1);
  });
  it('a lower ranked record cannot replace a higher ranked one', () => {
    const c = ingested({ status: 'CONFIRMED' });
    expect(code(() => ingested({ status: 'DRAFT', version: 5, text: 'Secretary shall do x.' }, c.state))).toBe('OUTRANKED');
  });
  it('a newer record flags already-published items for re-review', () => {
    let { state, itemIds } = ingested();
    state = reviewItem(state, itemIds[0], { decision: 'APPROVE' }, OFFICIAL, NOW).state;
    state = publishItem(state, itemIds[0], OFFICIAL, NOW).state;
    state = ingested({ version: 2, effectiveDate: '2026-03-19', text: 'Secretary shall file the report by 2026-04-30.' }, state).state;
    expect(state.items[itemIds[0]].needsReReview).toBe(true);
    expect(getPublicView(state, { asOf: NOW }).items).toHaveLength(0);
  });
});

describe('human approval, publication and access', () => {
  const setup = () => ingested();

  it('public view is empty until an official verifies and publishes', () => {
    const { state, itemIds } = setup();
    expect(getPublicView(state, { asOf: NOW }).items).toEqual([]);
    const v = reviewItem(state, itemIds[0], { decision: 'APPROVE' }, OFFICIAL, NOW).state;
    expect(getPublicView(v, { asOf: NOW }).items).toEqual([]);
    const p = publishItem(v, itemIds[0], OFFICIAL, NOW).state;
    expect(getPublicView(p, { asOf: NOW }).items).toHaveLength(1);
  });
  it('only officials review and publish', () => {
    const { state, itemIds } = setup();
    for (const a of [PUBLIC, AUDITOR]) {
      expect(code(() => reviewItem(state, itemIds[0], { decision: 'APPROVE' }, a, NOW))).toBe('FORBIDDEN');
      expect(code(() => publishItem(state, itemIds[0], a, NOW))).toBe('FORBIDDEN');
    }
  });
  it('cannot publish an unreviewed item or an item from draft minutes', () => {
    const { state, itemIds } = setup();
    expect(code(() => publishItem(state, itemIds[0], OFFICIAL, NOW))).toBe('BAD_STATE');
    const d = ingested({ status: 'DRAFT', meetingDate: '2026-03-11' });
    const v = reviewItem(d.state, d.itemIds[0], { decision: 'APPROVE' }, OFFICIAL, NOW).state;
    expect(code(() => publishItem(v, d.itemIds[0], OFFICIAL, NOW))).toBe('MINUTES_NOT_CONFIRMED');
  });
  it('a rejection needs a note and removes the item from the flow', () => {
    const { state, itemIds } = setup();
    expect(code(() => reviewItem(state, itemIds[0], { decision: 'REJECT' }, OFFICIAL, NOW))).toBe('INVALID_INPUT');
    const r = reviewItem(state, itemIds[0], { decision: 'REJECT', note: 'not an action' }, OFFICIAL, NOW).state;
    expect(r.items[itemIds[0]].status).toBe('REJECTED');
    expect(code(() => reviewItem(r, itemIds[0], { decision: 'APPROVE' }, OFFICIAL, NOW))).toBe('BAD_STATE');
  });
  it('an edit can set owner and date but validates them and redacts text', () => {
    const { state, itemIds } = setup();
    const id = itemIds[2];
    const r = reviewItem(state, id, { decision: 'EDIT', edits: { owner: 'Revenue Officer', dueDate: '2026-04-21', text: 'Report by Shri Anil Rao, 9123456789' } }, OFFICIAL, NOW).state;
    expect(r.items[id]).toMatchObject({ owner: 'Revenue Officer', dueDate: '2026-04-21', status: 'VERIFIED' });
    expect(r.items[id].text).not.toMatch(/Anil|9123456789/);
    expect(code(() => reviewItem(state, id, { decision: 'EDIT', edits: { dueDate: '2026-02-01' } }, OFFICIAL, NOW))).toBe('INVALID_DATE');
    expect(code(() => reviewItem(state, id, { decision: 'EDIT', edits: { dueDate: 'soon' } }, OFFICIAL, NOW))).toBe('INVALID_DATE');
    expect(code(() => reviewItem(state, id, { decision: 'MAYBE' }, OFFICIAL, NOW))).toBe('INVALID_INPUT');
    expect(code(() => reviewItem(state, 'nope', { decision: 'APPROVE' }, OFFICIAL, NOW))).toBe('NOT_FOUND');
  });
  it('public projection hides confidence, flags, history, reviewer refs and raw ids of people', () => {
    let { state, itemIds } = setup();
    state = reviewItem(state, itemIds[0], { decision: 'APPROVE' }, OFFICIAL, NOW).state;
    state = publishItem(state, itemIds[0], OFFICIAL, NOW).state;
    const pub = getPublicView(state, { asOf: NOW });
    const blob = JSON.stringify(pub.items);
    expect(blob).not.toMatch(/confidence|reasons|flags|history|byRef|ref_|off_alpha|textHash|authorizationRef|REG-001/);
    expect(Object.keys(pub.items[0]).sort()).toEqual(['action', 'dueDate', 'dueNote', 'id', 'owner', 'source', 'status', 'statusLabel', 'underReview', 'verification']);
    expect(pub.items[0]).toMatchObject({ owner: 'Executive Engineer', dueDate: '2026-04-15', statusLabel: 'Open' });
    expect(pub.items[0].source).toMatchObject({ minutesStatus: 'CONFIRMED', effectiveDate: '2026-03-18', minutesVersion: 1 });
    expect(pub.limitations).toEqual(MODEL_LIMITATIONS);
  });
  it('restricted view needs an official or auditor', () => {
    const { state } = setup();
    expect(code(() => getRestrictedView(state, PUBLIC, NOW))).toBe('FORBIDDEN');
    expect(getRestrictedView(state, AUDITOR, NOW).items.length).toBeGreaterThan(0);
    expect(getRestrictedView(state, OFFICIAL, NOW).items[0]).toHaveProperty('confidence');
  });
  it('unassigned owner and missing date use plain labels, in Hindi too', () => {
    let { state, itemIds } = ingested({ text: 'Resolved that the budget item be circulated.' });
    state = reviewItem(state, itemIds[0], { decision: 'APPROVE' }, OFFICIAL, NOW).state;
    state = publishItem(state, itemIds[0], OFFICIAL, NOW).state;
    expect(getPublicView(state, { asOf: NOW }).items[0]).toMatchObject({ owner: 'Owner not stated', dueNote: 'No due date stated' });
    const hi = getPublicView(state, { asOf: NOW, lang: 'hi' }).items[0];
    expect(hi.statusLabel).toBe('\u0916\u0941\u0932\u093e');
    expect(getPublicView(state, { asOf: NOW, lang: 'xx' }).lang).toBe('en');
  });
});

describe('follow-up tracking', () => {
  const published = () => {
    let { state, itemIds } = ingested();
    state = reviewItem(state, itemIds[1], { decision: 'APPROVE' }, OFFICIAL, NOW).state; // due 2026-03-25
    state = publishItem(state, itemIds[1], OFFICIAL, NOW).state;
    return { state, id: itemIds[1] };
  };
  it('computes DUE_SOON, OVERDUE and boundaries', () => {
    const { state, id } = published();
    const it = state.items[id];
    expect(effectiveFollowUp(it, '2026-03-17')).toBe('OPEN');
    expect(effectiveFollowUp(it, '2026-03-18')).toBe('DUE_SOON');
    expect(effectiveFollowUp(it, '2026-03-25')).toBe('DUE_SOON');
    expect(effectiveFollowUp(it, '2026-03-26')).toBe('OVERDUE');
  });
  it('DONE needs a note and ends the overdue state', () => {
    const { state, id } = published();
    expect(code(() => updateFollowUp(state, id, { status: 'DONE' }, OFFICIAL, NOW))).toBe('INVALID_INPUT');
    const d = updateFollowUp(state, id, { status: 'DONE', note: 'completed and photographed' }, OFFICIAL, '2026-03-30').state;
    expect(effectiveFollowUp(d.items[id], '2026-04-30')).toBe('DONE');
  });
  it('deferral needs a reason and a later date, and keeps the history', () => {
    const { state, id } = published();
    expect(code(() => updateFollowUp(state, id, { status: 'DEFERRED', newDueDate: '2026-03-20', note: 'rain' }, OFFICIAL, NOW))).toBe('INVALID_DATE');
    expect(code(() => updateFollowUp(state, id, { status: 'DEFERRED', newDueDate: '2026-04-20' }, OFFICIAL, NOW))).toBe('INVALID_INPUT');
    const d = updateFollowUp(state, id, { status: 'DEFERRED', newDueDate: '2026-04-20', note: 'monsoon delay' }, OFFICIAL, NOW).state;
    expect(d.items[id]).toMatchObject({ dueDate: '2026-04-20', deferrals: 1 });
    expect(d.items[id].history.some((h) => h.event === 'DUE_DATE_CHANGED' && h.from === '2026-03-25')).toBe(true);
  });
  it('only officials update, only published items are tracked, statuses validated', () => {
    const { state, id } = published();
    expect(code(() => updateFollowUp(state, id, { status: 'DONE', note: 'x' }, PUBLIC, NOW))).toBe('FORBIDDEN');
    const other = Object.keys(state.items).find((k) => k !== id);
    expect(code(() => updateFollowUp(state, other, { status: 'IN_PROGRESS' }, OFFICIAL, NOW))).toBe('BAD_STATE');
    expect(code(() => updateFollowUp(state, id, { status: 'WHATEVER' }, OFFICIAL, NOW))).toBe('INVALID_INPUT');
    expect(code(() => updateFollowUp(state, id, { status: 'BLOCKED' }, OFFICIAL, NOW))).toBe('INVALID_INPUT');
  });
  it('report counts statuses and lists overdue items worst first', () => {
    let { state, itemIds } = ingested();
    for (const id of [itemIds[0], itemIds[1], itemIds[2]]) {
      state = reviewItem(state, id, { decision: 'APPROVE' }, OFFICIAL, NOW).state;
      state = publishItem(state, id, OFFICIAL, NOW).state;
    }
    const rep = buildFollowUpReport(state, AUDITOR, '2026-04-25');
    expect(rep.published).toBe(3);
    expect(rep.counts.OVERDUE).toBe(3);
    expect(rep.overdue.map((o) => o.dueDate)).toEqual(['2026-03-25', '2026-04-15', '2026-04-20']);
    expect(rep.pendingReview).toBe(3);
    expect(code(() => buildFollowUpReport(state, PUBLIC, NOW))).toBe('FORBIDDEN');
  });
});

describe('corrections and appeals', () => {
  const published = () => {
    let { state, itemIds } = ingested();
    state = reviewItem(state, itemIds[0], { decision: 'APPROVE' }, OFFICIAL, NOW).state;
    state = publishItem(state, itemIds[0], OFFICIAL, NOW).state;
    return { state, id: itemIds[0] };
  };
  it('a privacy report hides the item at once and cannot be republished while held', () => {
    const { state, id } = published();
    const f = fileCorrection(state, { itemId: id, kind: 'PRIVACY', description: 'My number 9876543210 is in this', handle: 'citizen_abc123' }, NOW);
    expect(getPublicView(f.state, { asOf: NOW }).items).toHaveLength(0);
    expect(JSON.stringify(f.state)).not.toContain('9876543210');
    const rej = resolveCorrection(f.state, f.correctionId, { outcome: 'REJECTED', note: 'nothing personal found' }, OFFICIAL, NOW).state;
    expect(getPublicView(rej, { asOf: NOW }).items).toHaveLength(1);
  });
  it('an accepted correction sends the item back to review', () => {
    const { state, id } = published();
    const f = fileCorrection(state, { itemId: id, kind: 'WRONG_DATE', description: 'The date was 20 April' }, NOW);
    const r = resolveCorrection(f.state, f.correctionId, { outcome: 'ACCEPTED', note: 'confirmed against register' }, OFFICIAL, NOW).state;
    expect(r.items[id].needsReReview).toBe(true);
    expect(getPublicView(r, { asOf: NOW }).items[0].underReview).toBe(true);
    const re = reviewItem(r, id, { decision: 'EDIT', edits: { dueDate: '2026-04-20' } }, OFFICIAL, NOW).state;
    expect(re.items[id]).toMatchObject({ dueDate: '2026-04-20', needsReReview: false });
  });
  it('an accepted privacy correction keeps the item hidden', () => {
    const { state, id } = published();
    const f = fileCorrection(state, { itemId: id, kind: 'PRIVACY', description: 'names a private person' }, NOW);
    const r = resolveCorrection(f.state, f.correctionId, { outcome: 'ACCEPTED', note: 'will edit' }, OFFICIAL, NOW).state;
    expect(r.items[id].hold).toBe(true);
    expect(getPublicView(r, { asOf: NOW }).items).toHaveLength(0);
  });
  it('a rejected correction can be appealed once, by the filer, decided by a different official', () => {
    const { state, id } = published();
    const f = fileCorrection(state, { itemId: id, kind: 'WRONG_OWNER', description: 'owner is wrong', handle: 'citizen_abc123' }, NOW);
    const rej = resolveCorrection(f.state, f.correctionId, { outcome: 'REJECTED', note: 'owner matches the register' }, OFFICIAL, NOW).state;
    expect(code(() => appealCorrection(rej, f.correctionId, 'check again', 'someone_else_1', NOW))).toBe('FORBIDDEN');
    const ap = appealCorrection(rej, f.correctionId, 'check the second register', 'citizen_abc123', NOW).state;
    expect(code(() => appealCorrection(ap, f.correctionId, 'again', 'citizen_abc123', NOW))).toBe('BAD_STATE');
    expect(code(() => resolveCorrection(ap, f.correctionId, { outcome: 'REJECTED', note: 'same view' }, OFFICIAL, NOW))).toBe('SAME_REVIEWER');
    const fin = resolveCorrection(ap, f.correctionId, { outcome: 'ACCEPTED', note: 'second register differs' }, OFFICIAL2, NOW).state;
    expect(fin.corrections[f.correctionId]).toMatchObject({ status: 'CLOSED', outcome: 'ACCEPTED' });
  });
  it('cannot appeal an open or accepted correction, and contact details are refused as handles', () => {
    const { state, id } = published();
    const f = fileCorrection(state, { itemId: id, kind: 'OTHER', description: 'typo', handle: 'citizen_abc123' }, NOW);
    expect(code(() => appealCorrection(f.state, f.correctionId, 'x', 'citizen_abc123', NOW))).toBe('BAD_STATE');
    expect(code(() => fileCorrection(state, { itemId: id, kind: 'OTHER', description: 'typo', handle: 'me@example.invalid' }, NOW))).toBe('INVALID_INPUT');
    expect(code(() => fileCorrection(state, { itemId: id, kind: 'OTHER', description: 'typo', handle: '9876543210' }, NOW))).not.toBe('none');
    expect(code(() => fileCorrection(state, { itemId: id, kind: 'BOGUS', description: 'x' }, NOW))).toBe('INVALID_INPUT');
    expect(code(() => fileCorrection(state, { itemId: 'nope', kind: 'OTHER', description: 'x' }, NOW))).toBe('NOT_FOUND');
    expect(code(() => fileCorrection(state, { itemId: id, kind: 'OTHER', description: '   ' }, NOW))).toBe('INVALID_INPUT');
    expect(code(() => resolveCorrection(f.state, f.correctionId, { outcome: 'MAYBE', note: 'x' }, OFFICIAL, NOW))).toBe('INVALID_INPUT');
    expect(code(() => resolveCorrection(f.state, f.correctionId, { outcome: 'ACCEPTED', note: 'ok' }, PUBLIC, NOW))).toBe('FORBIDDEN');
  });
});

describe('audit chain and retention', () => {
  const busy = () => {
    let { state, itemIds } = ingested();
    state = reviewItem(state, itemIds[0], { decision: 'APPROVE' }, OFFICIAL, NOW).state;
    state = publishItem(state, itemIds[0], OFFICIAL, NOW).state;
    state = updateFollowUp(state, itemIds[0], { status: 'DONE', note: 'finished' }, OFFICIAL, '2026-04-01').state;
    state = reviewItem(state, itemIds[1], { decision: 'REJECT', note: 'not an action' }, OFFICIAL, NOW).state;
    return { state, itemIds };
  };
  it('records every change and verifies', () => {
    const { state } = busy();
    expect(verifyAuditChain(state)).toMatchObject({ ok: true });
    expect(state.audit.map((e) => e.action)).toEqual(['INGEST_MINUTES', 'REVIEW_APPROVE', 'PUBLISH', 'FOLLOW_UP_DONE', 'REVIEW_REJECT']);
  });
  it('detects edits, deletions and reordering', () => {
    const { state } = busy();
    const edited = JSON.parse(JSON.stringify(state));
    edited.audit[1].action = 'REVIEW_REJECT';
    expect(verifyAuditChain(edited)).toEqual({ ok: false, brokenAtSeq: 2 });
    const cut = JSON.parse(JSON.stringify(state));
    cut.audit.splice(1, 1);
    expect(verifyAuditChain(cut).ok).toBe(false);
    const swapped = JSON.parse(JSON.stringify(state));
    [swapped.audit[1], swapped.audit[2]] = [swapped.audit[2], swapped.audit[1]];
    expect(verifyAuditChain(swapped).ok).toBe(false);
  });
  it('export is restricted, carries no raw actor ids and no minutes text', () => {
    const { state } = busy();
    expect(code(() => exportAudit(state, PUBLIC))).toBe('FORBIDDEN');
    const out = JSON.stringify(exportAudit(state, AUDITOR));
    expect(out).not.toMatch(/off_alpha|Ramesh|9876543210/);
    expect(out).toContain('"ok":true');
  });
  it('retention removes old closed items and folds old audit entries without breaking the chain', () => {
    const { state, itemIds } = busy();
    const early = applyRetention(state, { asOf: '2026-06-01' });
    expect(early.removed).toEqual({ items: 0, corrections: 0, auditEntries: 0 });
    const late = applyRetention(state, { asOf: '2028-01-01', closedDays: 365, auditDays: 400 });
    expect(late.state.items[itemIds[0]]).toBeUndefined();
    expect(late.state.items[itemIds[1]]).toBeUndefined();
    expect(late.state.items[itemIds[2]]).toBeDefined(); // still PROPOSED, never auto-deleted
    expect(late.removed.auditEntries).toBeGreaterThan(0);
    expect(verifyAuditChain(late.state).ok).toBe(true);
  });
  it('appending after retention continues the sequence and chain', () => {
    const { state, itemIds } = busy();
    const { state: kept } = applyRetention(state, { asOf: '2028-01-01', auditDays: 400 });
    const more = reviewItem(kept, itemIds[2], { decision: 'REJECT', note: 'n/a' }, OFFICIAL, '2028-01-02').state;
    expect(verifyAuditChain(more).ok).toBe(true);
    const seqs = more.audit.map((e) => e.seq);
    expect(new Set(seqs).size).toBe(seqs.length);
  });
});

describe('determinism and privacy of identifiers', () => {
  it('same inputs give identical ids and state', () => {
    expect(JSON.stringify(ingested().state)).toBe(JSON.stringify(ingested().state));
  });
  it('hashString is stable and varies with input', () => {
    expect(hashString('a')).toBe(hashString('a'));
    expect(hashString('a')).not.toBe(hashString('b'));
  });
  it('actor handles are hashed in stored history', () => {
    const { state } = ingested();
    expect(JSON.stringify(state)).not.toContain('off_alpha');
  });
});
