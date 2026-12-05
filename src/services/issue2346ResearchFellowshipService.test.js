import { describe, it, expect } from 'vitest';
import {
  checkSourceUrl,
  diffRecords,
  evaluateApplicationWindow,
  evaluateFact,
  evaluateRecord,
  indicativeMatches,
  istDay,
  listRecords,
  parseDay,
  printableGuide,
} from './issue2346ResearchFellowshipService.js';
import { RESEARCH_FELLOWSHIP_RECORDS, BENEFIT_KIND_GUIDE } from '../data/issue2346ResearchFellowshipData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2099-03-10');

// TEST DATA ONLY: placeholder host and years; not a real scheme, date or amount.
const base = () => ({
  id: 'test-fellowship',
  name: 'TEST DATA fellowship',
  kind: 'fellowship',
  administeringBody: 'TEST DATA body',
  studyLevels: ['doctoral'],
  streams: ['science'],
  academicYear: '2099-00',
  sourceUrl: 'https://example.gov.in/test',
  publishedOn: '2099-01-01',
  lastVerifiedOn: '2099-03-01',
  reviewStatus: 'approved',
  version: 1,
  application: { status: 'open', opensOn: '2099-03-01', closesOn: '2099-03-31', noticeUrl: 'https://example.gov.in/notice', noticeDate: '2099-02-20', note: '' },
  facts: { duration: { value: 'Test data.', sourceUrl: 'https://example.gov.in/test', publishedOn: '2099-01-01', lastVerifiedOn: '2099-03-01' } },
  history: [],
});

describe('dates', () => {
  it('parses strict days only', () => {
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('28-02-2099')).toBeNull();
    expect(parseDay(null)).toBeNull();
  });
  it('uses India calendar day', () => {
    expect(istDay(new Date('2099-03-09T19:00:00Z'))).toBe('2099-03-10');
    expect(() => istDay('nope')).toThrow(TypeError);
  });
});

describe('source checks', () => {
  it('accepts official hosts and rejects lookalikes', () => {
    expect(checkSourceUrl('https://www.ugc.gov.in/x').ok).toBe(true);
    expect(checkSourceUrl('https://frg.ugc.ac.in/').ok).toBe(true);
    expect(checkSourceUrl('https://fakegov.in/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('https://gov.in.evil.com/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('http://example.gov.in').reason).toBe('source_not_https_or_invalid');
    expect(checkSourceUrl('https://bit.ly/abc').reason).toBe('shortened_or_ip_link');
    expect(checkSourceUrl('https://10.0.0.1/a').reason).toBe('shortened_or_ip_link');
    expect(checkSourceUrl('').reason).toBe('missing_source');
  });
});

describe('facts', () => {
  const fact = base().facts.duration;
  it('shows a sourced, fresh fact', () => expect(evaluateFact(fact, NOW)).toMatchObject({ shown: true, state: 'verified' }));
  it('notes a missing publication date instead of inventing one', () => {
    const r = evaluateFact({ ...fact, publishedOn: null }, NOW);
    expect(r.shown).toBe(true);
    expect(r.notes).toContain('publication_date_not_shown');
  });
  it('withholds a fact with no source or a non-official source', () => {
    expect(evaluateFact({ ...fact, sourceUrl: undefined }, NOW).shown).toBe(false);
    expect(evaluateFact({ ...fact, sourceUrl: 'https://example.com/a' }, NOW).state).toBe('unverified');
  });
  it('withholds an empty value and bad dates', () => {
    expect(evaluateFact({ ...fact, value: ' ' }, NOW).state).toBe('missing');
    expect(evaluateFact({ ...fact, lastVerifiedOn: '2099-13-01' }, NOW).shown).toBe(false);
    expect(evaluateFact({ ...fact, lastVerifiedOn: '2099-04-01' }, NOW).notes).toContain('verified_in_future');
    expect(evaluateFact({ ...fact, publishedOn: '2099-03-05', lastVerifiedOn: '2099-03-01' }, NOW).notes).toContain('verified_before_published');
  });
  it('treats verification exactly 90 days old as fresh and 91 as stale', () => {
    expect(evaluateFact({ ...fact, publishedOn: null, lastVerifiedOn: '2098-12-10' }, NOW).shown).toBe(true);
    expect(evaluateFact({ ...fact, publishedOn: null, lastVerifiedOn: '2098-12-09' }, NOW)).toMatchObject({ shown: false, state: 'stale' });
  });
});

describe('application window', () => {
  const w = (patch = {}, appPatch = {}, now = NOW) => evaluateApplicationWindow({ ...base(), ...patch, application: { ...base().application, ...appPatch } }, now);
  it('is open inside the window', () => expect(w()).toMatchObject({ status: 'open', showAsOpen: true, daysToClose: 21 }));
  it('is open on the opening day and on the closing day until the end of that day', () => {
    expect(w({}, {}, at('2099-03-01', '00:00:00')).status).toBe('open');
    expect(w({}, {}, at('2099-03-31', '23:59:59')).status).toBe('open');
    expect(w({}, {}, at('2099-04-01', '00:00:00')).status).toBe('closed');
  });
  it('is upcoming before opening', () => expect(w({ lastVerifiedOn: '2099-02-20' }, {}, at('2099-02-28')).status).toBe('upcoming'));
  it('shows a deadline extension only through a new closing date', () => {
    expect(w({}, { closesOn: '2099-04-15' }, at('2099-04-05')).status).toBe('open');
    expect(w({}, {}, at('2099-04-05')).status).toBe('closed');
  });
  it('never opens without dates, notice, review or fresh verification', () => {
    expect(w({}, { opensOn: null, closesOn: null }).status).toBe('not_announced');
    expect(w({}, { closesOn: null }).reasons).toContain('incomplete_dates');
    expect(w({}, { noticeUrl: null }).status).toBe('unverified');
    expect(w({}, { noticeUrl: 'https://example.com/n' }).status).toBe('unverified');
    expect(w({ reviewStatus: 'pending_review' }).status).toBe('unverified');
    expect(w({ lastVerifiedOn: '2098-01-01' }).status).toBe('stale');
  });
  it('is invalid for a missing source, owner, or malformed dates', () => {
    expect(w({ sourceUrl: '' }).status).toBe('invalid');
    expect(w({ administeringBody: '' }).reasons).toContain('missing_administering_body');
    expect(w({ lastVerifiedOn: 'x' }).status).toBe('invalid');
    expect(w({}, { closesOn: '2099-02-01' }).reasons).toContain('closes_before_opens');
    expect(w({}, { opensOn: '2099-02-31' }).reasons).toContain('invalid_opens_on');
  });
  it('a closed year does not reopen in a later academic year', () => {
    const old = { academicYear: '2098-99' };
    expect(w(old, { opensOn: '2098-09-01', closesOn: '2098-10-10' }).status).toBe('closed');
  });
  it('a closed window stays closed even when the record is stale or unreviewed', () => {
    expect(w({ lastVerifiedOn: '2090-01-01', reviewStatus: 'pending_review' }, { closesOn: '2099-03-02' }, at('2099-03-20')).status).toBe('closed');
  });
});

describe('records and groups', () => {
  it('withholds stale facts from a record view', () => {
    const r = base();
    r.facts.extra = { value: 'Old', sourceUrl: 'https://example.gov.in/x', publishedOn: null, lastVerifiedOn: '2090-01-01' };
    const v = evaluateRecord(r, NOW);
    expect(v.facts.map((f) => f.field)).toEqual(['duration']);
    expect(v.withheld).toEqual([{ field: 'extra', state: 'stale', notes: ['publication_date_not_shown', 'verification_too_old'] }]);
  });
  it('groups and filters multi-year records', () => {
    const a = base();
    const b = { ...base(), id: 'b', academicYear: '2098-99', application: { ...base().application, opensOn: '2098-09-01', closesOn: '2098-10-10' } };
    const c = { ...base(), id: 'c', academicYear: '2099-00', application: { ...base().application, opensOn: null, closesOn: null } };
    const g = listRecords([a, b, c], NOW);
    expect(g.open.map((x) => x.id)).toEqual(['test-fellowship']);
    expect(g.closed.map((x) => x.id)).toEqual(['b']);
    expect(g.notAnnounced.map((x) => x.id)).toEqual(['c']);
    expect(listRecords([a, b], NOW, { academicYear: '2098-99' }).open).toEqual([]);
    expect(listRecords([a], NOW, { studyLevel: 'postgraduate' }).open).toEqual([]);
  });
});

describe('indicative flow', () => {
  const recs = [base(), { ...base(), id: 'u', studyLevels: [], streams: [] }];
  it('never returns an eligibility decision', () => {
    const r = indicativeMatches(recs, { studyLevel: 'doctoral', stream: 'science' });
    expect(r.map((x) => x.relevance)).toEqual(['may_be_relevant', 'unclear']);
    expect(JSON.stringify(r)).not.toMatch(/\beligible\b(?! )/);
  });
  it('flags non-matching level or stream and treats unsure as open', () => {
    expect(indicativeMatches([base()], { studyLevel: 'postgraduate', stream: 'science' })[0].relevance).toBe('not_matching');
    expect(indicativeMatches([base()], { studyLevel: 'doctoral', stream: 'other' })[0].relevance).toBe('not_matching');
    expect(indicativeMatches([base()], { studyLevel: 'doctoral', stream: 'unsure' })[0].relevance).toBe('may_be_relevant');
  });
  it('rejects extra or identifying input', () => {
    expect(() => indicativeMatches(recs, { studyLevel: 'doctoral', stream: 'science', aadhaar: '123412341234' })).toThrow(/not accepted/);
    expect(() => indicativeMatches(recs, { studyLevel: 'doctoral', stream: 'x' })).toThrow(/stream/);
    expect(() => indicativeMatches(recs, { studyLevel: '123412341234', stream: 'science' })).toThrow();
    expect(() => indicativeMatches(recs, {})).toThrow(/studyLevel/);
  });
});

describe('change detection', () => {
  it('reports window and fact changes and requires a higher version', () => {
    const a = base();
    const b = { ...base(), version: 2, application: { ...base().application, closesOn: '2099-04-15' }, facts: { duration: { ...a.facts.duration, value: 'Changed.' } } };
    const d = diffRecords(a, b);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes.map((c) => c.field)).toEqual(['application', 'facts.duration']);
    expect(() => diffRecords(a, { ...a })).toThrow(/higher version/);
    expect(() => diffRecords(a, { ...b, id: 'z' })).toThrow(/same id/);
    expect(diffRecords(a, { ...a, version: 2 }).requiresHumanReview).toBe(false);
  });
});

describe('real fellowship records (verified 2026-12-05)', () => {
  const today = at('2026-12-05');
  const ids = RESEARCH_FELLOWSHIP_RECORDS.map((r) => r.id);
  it('has unique ids and a source and verification date on every record and fact', () => {
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of RESEARCH_FELLOWSHIP_RECORDS) {
      expect(checkSourceUrl(r.sourceUrl).ok).toBe(true);
      expect(parseDay(r.lastVerifiedOn)).not.toBeNull();
      for (const f of Object.values(r.facts)) {
        expect(checkSourceUrl(f.sourceUrl).ok).toBe(true);
        expect(parseDay(f.lastVerifiedOn)).not.toBeNull();
        expect(f.publishedOn === null || parseDay(f.publishedOn) !== null).toBe(true);
      }
    }
  });
  it('shows no window as open: none is reviewed, and none has a current dated notice', () => {
    const g = listRecords(RESEARCH_FELLOWSHIP_RECORDS, today);
    expect(g.open).toEqual([]);
    expect(g.upcoming).toEqual([]);
    expect(g.closed.map((x) => x.id)).toEqual(['ugc-frg-portal-schemes']);
    expect(g.notAnnounced.map((x) => x.id).sort()).toEqual(['csir-ugc-net-jrf', 'icmr-dhr-hrd-fellowships-pointer', 'icssr-doctoral-fellowship', 'icssr-post-doctoral-fellowship', 'icssr-senior-fellowship', 'ugc-net-phd-notice-watch']);
  });
  it('turns stale after the verification window rather than staying current', () => {
    const later = at('2027-03-10');
    const v = evaluateRecord(RESEARCH_FELLOWSHIP_RECORDS[0], later);
    expect(v.facts).toEqual([]);
    expect(v.withheld.every((x) => x.state === 'stale')).toBe(true);
  });
  it('does not claim the content of the unread UGC notice', () => {
    const r = RESEARCH_FELLOWSHIP_RECORDS.find((x) => x.id === 'ugc-net-phd-notice-watch');
    expect(r.facts.noticeListed.value).toMatch(/Content not read/);
  });
  it('prints a checklist with provenance and a fraud warning', () => {
    const text = printableGuide(RESEARCH_FELLOWSHIP_RECORDS, today).join('\n');
    expect(text).toMatch(/Never pay anyone/);
    expect(text).toMatch(/date not shown on source/);
    expect(text).toMatch(/awaiting maintainer review/);
    expect(text).not.toMatch(/OPEN until/);
  });
  it('keeps benefit kinds distinct', () => {
    for (const k of ['scholarship', 'fellowship', 'fee-concession', 'coaching', 'stipend', 'reimbursement', 'loan']) expect(BENEFIT_KIND_GUIDE[k]).toBeTruthy();
  });
});
