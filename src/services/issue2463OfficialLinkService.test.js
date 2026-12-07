import { describe, it, expect, vi } from 'vitest';
import {
  BROKEN_AFTER_FAILURES,
  LINK_STATE,
  MAX_REDIRECTS,
  URL_VERDICT,
  checkLink,
  classifyUrl,
  createLinkStore,
  evaluateLinkRecord,
  evaluateRedirectChain,
  monitorAll,
  printableLinks,
  recordObservation,
  reviewLink,
  reviewQueue,
  verifyLinkAudit,
} from './issue2463OfficialLinkService.js';
import { OFFICIAL_LINK_RECORDS } from '../data/issue2463OfficialLinkData.js';

// TEST DATA ONLY. example.gov.in and the other hosts are placeholders for the rules; none is a real form or programme page.
const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2099-03-10');
const REC = Object.freeze({
  id: 'test-form',
  url: 'https://apply.example.gov.in/test-data/form',
  title: 'TEST DATA registration form',
  department: 'TEST DATA department',
  purpose: 'registration_form',
  state: 'ok',
  lastCheckedOn: '2099-03-08',
  reviewStatus: 'approved',
  formExpiresOn: '2099-03-31',
});
const rec = (o = {}) => ({ ...REC, ...o });
const verdict = (u, o) => classifyUrl(u, o).verdict;
const codes = (u, o) => classifyUrl(u, o).flags.map((f) => f.code);

describe('classifyUrl allowlist', () => {
  it('accepts gov.in and nic.in hosts and subdomains over https', () => {
    for (const u of ['https://scholarships.gov.in/', 'https://www.myscheme.gov.in/x?y=1', 'https://state.nic.in/a', 'https://gov.in', 'https://a.b.c.nic.in/']) {
      const c = classifyUrl(u);
      expect(c.verdict).toBe(URL_VERDICT.OFFICIAL);
      expect(c.official).toBe(true);
    }
  });
  it('is case-insensitive and ignores a trailing dot', () => {
    expect(verdict('https://SCHOLARSHIPS.GOV.IN./')).toBe(URL_VERDICT.OFFICIAL);
  });
  it('treats ordinary other domains as not official, not blocked', () => {
    expect(verdict('https://icssr.org/x')).toBe(URL_VERDICT.NOT_OFFICIAL);
    expect(codes('https://icssr.org/x')).toContain('non_official_domain');
    expect(verdict('https://university.ac.in/')).toBe(URL_VERDICT.NOT_OFFICIAL);
  });
  it('puts a maintainer-listed authorised agency in authorised_pending, never official', () => {
    const c = classifyUrl('https://icssr.org/x', { authorisedHosts: ['icssr.org'] });
    expect(c.verdict).toBe(URL_VERDICT.AUTHORISED_PENDING);
    expect(c.official).toBe(false);
    expect(verdict('https://www.icssr.org/x', { authorisedHosts: ['icssr.org'] })).toBe(URL_VERDICT.AUTHORISED_PENDING);
    expect(verdict('https://noticssr.org/x', { authorisedHosts: ['icssr.org'] })).toBe(URL_VERDICT.NOT_OFFICIAL);
  });
  it('flags http as medium and keeps the verdict official', () => {
    const c = classifyUrl('http://scholarships.gov.in/');
    expect(c.verdict).toBe(URL_VERDICT.OFFICIAL);
    expect(c.flags.map((f) => f.code)).toContain('not_https');
  });
});

describe('classifyUrl look-alikes and tricks', () => {
  it.each([
    'https://gov.in.evil.com/login',
    'https://scholarships.gov.in.evil.com/',
    'https://nic.in.attacker.org/',
    'https://scholarships-gov.in/',
    'https://myscheme-gov-in.com/',
    'https://g0v.in/',
    'https://govin-scholarships.com/',
  ])('blocks and names %s as a look-alike', (u) => {
    expect(codes(u)).toContain('lookalike_domain');
    expect(verdict(u)).toBe(URL_VERDICT.BLOCKED);
    expect(classifyUrl(u).official).toBe(false);
  });
  it.each(['https://scholarshipsgov.in/', 'https://nsp-gov.in/', 'https://evil.com/path/scholarships.gov.in'])('never lets %s pass as official', (u) => {
    expect(classifyUrl(u).official).toBe(false);
  });
  it('does not call a genuine subdomain a look-alike', () => {
    expect(codes('https://scholarships.gov.in/')).not.toContain('lookalike_domain');
  });
  it('blocks the user-info trick', () => {
    const c = classifyUrl('https://scholarships.gov.in@evil.com/');
    expect(c.flags.map((f) => f.code)).toContain('credentials_in_url');
    expect(c.verdict).toBe(URL_VERDICT.BLOCKED);
    expect(c.host).toBe('evil.com');
  });
  it('blocks shorteners, including subdomain forms', () => {
    for (const u of ['https://bit.ly/abc', 'https://tinyurl.com/x', 'https://www.bit.ly/abc', 'https://t.co/q']) {
      expect(codes(u)).toContain('url_shortener');
      expect(verdict(u)).toBe(URL_VERDICT.BLOCKED);
    }
  });
  it('blocks IP hosts and IPv6 hosts', () => {
    expect(codes('https://203.0.113.9/form')).toContain('ip_address_host');
    expect(codes('https://[2001:db8::1]/form')).toContain('ip_address_host');
  });
  it('blocks punycode / IDN hosts', () => {
    expect(codes('https://xn--scholarshps-4gf.gov.in.example.com/')).toContain('punycode_host');
    expect(verdict('https://xn--nsp-9ra.gov.in/')).toBe(URL_VERDICT.BLOCKED);
  });
  it('blocks non-web schemes and garbage', () => {
    for (const u of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://scholarships.gov.in/', 'file:///etc/passwd']) expect(verdict(u)).toBe(URL_VERDICT.BLOCKED);
    for (const u of ['', '   ', 'not a url', 'scholarships.gov.in', null, undefined, 42, 'https://a b.gov.in/']) {
      expect(verdict(u)).toBe(URL_VERDICT.BLOCKED);
      expect(codes(u)).toContain('invalid_url');
    }
  });
  it('flags an unusual port as medium and accepts 443', () => {
    expect(codes('https://scholarships.gov.in:8443/')).toContain('unusual_port');
    expect(codes('https://scholarships.gov.in:443/')).not.toContain('unusual_port');
  });
  it('blocks links whose query asks for secrets', () => {
    for (const q of ['otp=123456', 'password=x', 'aadhaar=1', 'x=1&pin=22']) {
      expect(codes(`https://scholarships.gov.in/f?${q}`)).toContain('sensitive_query');
    }
    expect(codes('https://scholarships.gov.in/f?pinned=1')).not.toContain('sensitive_query');
  });
});

describe('evaluateRedirectChain', () => {
  const U = 'https://a.example.gov.in/';
  it('accepts a direct 200', () => {
    expect(evaluateRedirectChain([{ url: U, status: 200 }])).toMatchObject({ outcome: 'ok', hops: 0, reasons: [] });
  });
  it('marks a permanent redirect within official hosts as moved with the final URL', () => {
    const r = evaluateRedirectChain([{ url: U, status: 301 }, { url: 'https://b.example.gov.in/new', status: 200 }]);
    expect(r).toMatchObject({ outcome: 'moved', finalUrl: 'https://b.example.gov.in/new', permanent: true });
  });
  it('treats a temporary redirect as ok but notes it', () => {
    const r = evaluateRedirectChain([{ url: U, status: 302 }, { url: 'https://b.example.gov.in/', status: 200 }]);
    expect(r.outcome).toBe('ok');
    expect(r.reasons).toContain('temporary_redirect');
  });
  it('detects a loop, including trailing-slash and host-case variants', () => {
    const r = evaluateRedirectChain([{ url: U, status: 302 }, { url: 'https://b.example.gov.in/x', status: 302 }, { url: 'https://B.example.gov.in/x/', status: 302 }]);
    expect(r.reasons).toContain('redirect_loop');
    expect(r.outcome).toBe('unverified');
    expect(evaluateRedirectChain([{ url: U, status: 302 }, { url: U, status: 302 }]).reasons).toContain('redirect_loop');
  });
  it('rejects too many hops and accepts exactly the limit', () => {
    const make = (n) => Array.from({ length: n + 1 }, (_, i) => ({ url: `https://h${i}.example.gov.in/`, status: i === n ? 200 : 302 }));
    expect(evaluateRedirectChain(make(MAX_REDIRECTS + 1)).reasons).toContain('too_many_redirects');
    expect(evaluateRedirectChain(make(MAX_REDIRECTS)).reasons).not.toContain('too_many_redirects');
  });
  it('rejects a redirect that leaves the official domains', () => {
    const r = evaluateRedirectChain([{ url: U, status: 302 }, { url: 'https://evil.com/apply', status: 200 }]);
    expect(r.reasons).toContain('redirect_leaves_official_domain');
    expect(r.needsReview).toBe(true);
  });
  it('rejects an https to http downgrade and a shortener hop', () => {
    expect(evaluateRedirectChain([{ url: U, status: 302 }, { url: 'http://b.example.gov.in/', status: 200 }]).reasons).toContain('https_downgrade');
    expect(evaluateRedirectChain([{ url: U, status: 302 }, { url: 'https://bit.ly/q', status: 302 }, { url: 'https://c.example.gov.in/', status: 200 }]).reasons).toContain('shortener_in_chain');
  });
  it('maps final statuses', () => {
    expect(evaluateRedirectChain([{ url: U, status: 404 }]).outcome).toBe('broken');
    expect(evaluateRedirectChain([{ url: U, status: 410 }]).outcome).toBe('broken');
    expect(evaluateRedirectChain([{ url: U, status: 500 }])).toMatchObject({ outcome: 'unverified', reasons: ['http_500'] });
    expect(evaluateRedirectChain([{ url: U, status: 403 }])).toMatchObject({ outcome: 'unverified', reasons: ['http_403'] });
    expect(evaluateRedirectChain([{ url: U, status: 302 }]).reasons).toContain('chain_did_not_end');
  });
  it('treats an empty chain as unverified', () => {
    expect(evaluateRedirectChain([]).outcome).toBe('unverified');
    expect(evaluateRedirectChain(null).reasons).toContain('empty_chain');
  });
  it('rejects sensitive queries mid-chain', () => {
    expect(evaluateRedirectChain([{ url: U, status: 302 }, { url: 'https://b.example.gov.in/?otp=1', status: 200 }]).reasons).toContain('sensitive_query_in_chain');
  });
});

describe('checkLink with an injected fetcher (no network)', () => {
  const script = (map) =>
    vi.fn(async (u) => {
      const v = map[u];
      if (v instanceof Error) throw v;
      if (!v) throw new Error(`unexpected ${u}`);
      return v;
    });
  it('requires a fetcher and never uses the global fetch', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    await expect(checkLink('https://a.example.gov.in/', { now: NOW })).rejects.toThrow(/fetcher/);
    await checkLink('https://a.example.gov.in/', { fetcher: script({ 'https://a.example.gov.in/': { status: 200 } }), now: NOW });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it('reports ok for a 200', async () => {
    const r = await checkLink('https://a.example.gov.in/', { fetcher: script({ 'https://a.example.gov.in/': { status: 200 } }), now: NOW });
    expect(r).toMatchObject({ outcome: 'ok', checkedOn: '2099-03-10', hops: 0 });
  });
  it('follows a relative permanent redirect and reports moved', async () => {
    const f = script({ 'https://a.example.gov.in/old': { status: 301, location: '/new' }, 'https://a.example.gov.in/new': { status: 200 } });
    const r = await checkLink('https://a.example.gov.in/old', { fetcher: f, now: NOW });
    expect(r).toMatchObject({ outcome: 'moved', finalUrl: 'https://a.example.gov.in/new' });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('stops on a redirect loop instead of spinning', async () => {
    const f = script({ 'https://a.example.gov.in/a': { status: 302, location: '/b' }, 'https://a.example.gov.in/b': { status: 302, location: '/a' } });
    const r = await checkLink('https://a.example.gov.in/a', { fetcher: f, now: NOW });
    expect(r.reasons).toContain('redirect_loop');
    expect(f.mock.calls.length).toBeLessThanOrEqual(3);
  });
  it('stops after the redirect limit', async () => {
    const f = vi.fn(async (u) => ({ status: 302, location: `${u}x` }));
    const r = await checkLink('https://a.example.gov.in/', { fetcher: f, now: NOW });
    expect(f.mock.calls.length).toBeLessThanOrEqual(MAX_REDIRECTS + 2);
    expect(r.outcome).toBe('unverified');
  });
  it('does not fetch a blocked redirect target', async () => {
    const f = script({ 'https://a.example.gov.in/': { status: 302, location: 'https://bit.ly/zzz' } });
    const r = await checkLink('https://a.example.gov.in/', { fetcher: f, now: NOW });
    expect(f).toHaveBeenCalledTimes(1);
    expect(r.reasons).toContain('shortener_in_chain');
  });
  it('turns a thrown error into unverified check_failed', async () => {
    const r = await checkLink('https://a.example.gov.in/', { fetcher: script({ 'https://a.example.gov.in/': new Error('timeout') }), now: NOW });
    expect(r).toMatchObject({ outcome: 'unverified', reasons: ['check_failed'] });
  });
  it('maps 404 to broken and survives a malformed location', async () => {
    expect((await checkLink('https://a.example.gov.in/', { fetcher: script({ 'https://a.example.gov.in/': { status: 404 } }), now: NOW })).outcome).toBe('broken');
    const r = await checkLink('https://a.example.gov.in/', { fetcher: script({ 'https://a.example.gov.in/': { status: 302, location: 'http://[bad' } }), now: NOW });
    expect(r.outcome).toBe('unverified');
  });
});

describe('evaluateLinkRecord', () => {
  it('shows an apply link only when every rule passes', () => {
    const r = evaluateLinkRecord(rec(), NOW);
    expect(r).toMatchObject({ state: 'ok', showAsApplyLink: true, needsHumanReview: false, fallback: null });
  });
  it.each([
    ['unreviewed', { reviewStatus: 'pending_review' }],
    ['broken', { state: 'broken' }],
    ['moved', { state: 'moved' }],
    ['unverified', { state: 'unverified' }],
    ['look-alike host', { url: 'https://scholarships-gov.in/form' }],
    ['non-official host', { url: 'https://example.org/form' }],
    ['http', { url: 'http://apply.example.gov.in/form' }],
    ['shortened', { url: 'https://bit.ly/abc' }],
    ['never checked', { lastCheckedOn: null }],
    ['future check date', { lastCheckedOn: '2099-04-01' }],
    ['bad check date', { lastCheckedOn: '2099-13-01' }],
    ['expired form', { formExpiresOn: '2099-03-09' }],
    ['bad expiry', { formExpiresOn: '31-03-2099' }],
    ['unknown purpose', { purpose: 'bogus' }],
  ])('withholds the apply link when %s', (_n, over) => {
    const r = evaluateLinkRecord(rec(over), NOW);
    expect(r.showAsApplyLink).toBe(false);
    if (over.purpose !== 'bogus') expect(r.fallback).toMatch(/office\/institution-mediated or not open/);
  });
  it('never offers an apply link for non-form purposes and gives them no fallback', () => {
    const r = evaluateLinkRecord(rec({ purpose: 'notice' }), NOW);
    expect(r.showAsApplyLink).toBe(false);
    expect(r.fallback).toBeNull();
  });
  it('form expiry day is valid through that day and expired the next', () => {
    expect(evaluateLinkRecord(rec({ formExpiresOn: '2099-03-10' }), at('2099-03-10', '23:59:59')).showAsApplyLink).toBe(true);
    const r = evaluateLinkRecord(rec({ formExpiresOn: '2099-03-10' }), at('2099-03-11', '00:00:01'));
    expect(r.showAsApplyLink).toBe(false);
    expect(r.displayState).toBe('expired_form');
    expect(r.reasons).toContain('form_expired');
  });
  it('degrades ok to unverified when the last check is too old', () => {
    expect(evaluateLinkRecord(rec({ lastCheckedOn: '2099-02-08' }), NOW).state).toBe('ok'); // exactly 30 days
    const r = evaluateLinkRecord(rec({ lastCheckedOn: '2099-02-07' }), NOW);
    expect(r.state).toBe('unverified');
    expect(r.reasons).toContain('check_too_old');
    expect(r.showAsApplyLink).toBe(false);
  });
  it('treats an unknown state as unverified', () => {
    expect(evaluateLinkRecord(rec({ state: 'fine' }), NOW)).toMatchObject({ state: 'unverified', showAsApplyLink: false });
  });
  it('flags an authorised agency as pending confirmation', () => {
    const r = evaluateLinkRecord(rec({ url: 'https://icssr.org/x', purpose: 'guidelines' }), NOW, { authorisedHosts: ['icssr.org'] });
    expect(r.reasons).toContain('authorised_agency_needs_confirmation');
    expect(r.needsHumanReview).toBe(true);
  });
  it('lists only the records needing a person in the queue', () => {
    const q = reviewQueue([rec({ id: 'good' }), rec({ id: 'bad', state: 'broken' }), rec({ id: 'old', formExpiresOn: '2099-01-01' })], NOW);
    expect(q.map((x) => x.record.id)).toEqual(['bad', 'old']);
  });
  it('prints links only for passing records and a withheld note otherwise', () => {
    const text = printableLinks([rec({ id: 'g', purpose: 'notice' }), rec({ id: 'b', title: 'Broken one', state: 'broken' }), rec({ id: 'e', title: 'Expired one', formExpiresOn: '2099-01-01' })], NOW).join('\n');
    expect(text).toMatch(/https:\/\/apply\.example\.gov\.in\/test-data\/form \(checked 2099-03-08\)/);
    expect(text).toMatch(/Broken one.*link withheld: broken/);
    expect(text).toMatch(/Expired one.*link withheld: expired_form/);
    expect(text).toMatch(/Never pay an agent/);
  });
});

describe('observations, human review and audit log', () => {
  const store = () => createLinkStore([rec()], { now: NOW });
  const obs = (o) => ({ outcome: 'ok', finalUrl: REC.url, hops: 0, reasons: [], ...o });

  it('seeds with a valid audit chain and rejects duplicates', () => {
    expect(verifyLinkAudit(store())).toEqual({ ok: true, brokenAt: null });
    expect(() => createLinkStore([rec(), rec()], { now: NOW })).toThrow(/Duplicate/);
  });
  it('one 404 is unverified, consecutive failures become broken, a success resets the count', () => {
    let s = recordObservation(store(), 'test-form', obs({ outcome: 'broken', reasons: ['http_404'] }), { now: NOW });
    expect(s.links['test-form']).toMatchObject({ state: LINK_STATE.UNVERIFIED, consecutiveFailures: 1 });
    s = recordObservation(s, 'test-form', obs({ outcome: 'broken', reasons: ['http_404'] }), { now: NOW });
    expect(s.links['test-form']).toMatchObject({ state: LINK_STATE.BROKEN, consecutiveFailures: BROKEN_AFTER_FAILURES });
    s = recordObservation(s, 'test-form', obs(), { now: NOW });
    expect(s.links['test-form']).toMatchObject({ state: LINK_STATE.OK, consecutiveFailures: 0 });
    expect(verifyLinkAudit(s).ok).toBe(true);
  });
  it('repeated thrown errors also reach broken', () => {
    let s = store();
    for (let i = 0; i < BROKEN_AFTER_FAILURES; i += 1) s = recordObservation(s, 'test-form', obs({ outcome: 'unverified', reasons: ['check_failed'] }), { now: NOW });
    expect(s.links['test-form'].state).toBe(LINK_STATE.BROKEN);
  });
  it('a moved link only proposes the new URL, never switches by itself and never approves', () => {
    const s = recordObservation(store(), 'test-form', obs({ outcome: 'moved', finalUrl: 'https://new.example.gov.in/form', permanent: true }), { now: NOW });
    expect(s.links['test-form'].url).toBe(REC.url);
    expect(s.links['test-form'].pendingReview.url).toBe('https://new.example.gov.in/form');
    expect(s.queue).toHaveLength(1);
    expect(evaluateLinkRecord(s.links['test-form'], NOW).showAsApplyLink).toBe(false);
  });
  it('does not stack duplicate open review items', () => {
    let s = recordObservation(store(), 'test-form', obs({ outcome: 'broken', reasons: ['http_404'] }), { now: NOW });
    s = recordObservation(s, 'test-form', obs({ outcome: 'broken', reasons: ['http_404'] }), { now: NOW });
    expect(s.queue.filter((q) => q.status === 'open')).toHaveLength(1);
  });
  it('queues a review when a redirect leaves the official domain', () => {
    const s = recordObservation(store(), 'test-form', obs({ outcome: 'unverified', reasons: ['redirect_leaves_official_domain'], needsReview: true }), { now: NOW });
    expect(s.queue[0].kind).toBe('state_changed');
  });
  it('approves a moved link only to an official URL, with a note, by a named person', () => {
    let s = recordObservation(store(), 'test-form', obs({ outcome: 'moved', finalUrl: 'https://new.example.gov.in/form' }), { now: NOW });
    s = reviewLink(s, 'test-form', { reviewer: 'maintainer', decision: 'approve', note: 'Confirmed on the ministry site', now: NOW });
    expect(s.links['test-form']).toMatchObject({ url: 'https://new.example.gov.in/form', reviewStatus: 'approved', pendingReview: null, state: 'unverified', reviewedBy: 'maintainer' });
    expect(s.queue[0].status).toBe('resolved');
    expect(s.links['test-form'].history[0]).toMatchObject({ from: REC.url, to: 'https://new.example.gov.in/form' });
    expect(evaluateLinkRecord(s.links['test-form'], NOW).showAsApplyLink).toBe(false); // must be re-checked first
  });
  it('refuses to approve a moved link whose new URL is not official', () => {
    for (const finalUrl of ['https://evil.com/form', 'https://gov.in.evil.com/form', 'https://bit.ly/q']) {
      const s = recordObservation(store(), 'test-form', obs({ outcome: 'moved', finalUrl }), { now: NOW });
      expect(() => reviewLink(s, 'test-form', { reviewer: 'm', decision: 'approve', note: 'ok', now: NOW })).toThrow(/not an official URL/);
    }
  });
  it('refuses to approve a blocked current URL', () => {
    const s = createLinkStore([rec({ url: 'https://bit.ly/x', reviewStatus: 'pending_review' })], { now: NOW });
    expect(() => reviewLink(s, 'test-form', { reviewer: 'm', decision: 'approve', note: 'ok', now: NOW })).toThrow(/blocked/);
  });
  it('retire and reject update status and history', () => {
    let s = reviewLink(store(), 'test-form', { reviewer: 'm', decision: 'retire', note: 'Form withdrawn', now: NOW });
    expect(s.links['test-form']).toMatchObject({ state: 'broken', reviewStatus: 'rejected' });
    s = reviewLink(store(), 'test-form', { reviewer: 'm', decision: 'reject', note: 'Not the right form', now: NOW });
    expect(s.links['test-form'].reviewStatus).toBe('rejected');
  });
  it('validates review input and refuses sensitive text', () => {
    const s = store();
    expect(() => reviewLink(s, 'nope', { reviewer: 'm', decision: 'approve', note: 'n', now: NOW })).toThrow(/Unknown link/);
    expect(() => reviewLink(s, 'test-form', { reviewer: '', decision: 'approve', note: 'n', now: NOW })).toThrow(/reviewer is required/);
    expect(() => reviewLink(s, 'test-form', { reviewer: 'm', decision: 'approve', note: '', now: NOW })).toThrow(/note is required/);
    expect(() => reviewLink(s, 'test-form', { reviewer: 'm', decision: 'maybe', note: 'n', now: NOW })).toThrow(/approve, reject or retire/);
    for (const note of ['OTP: 123456', 'Aadhaar 1234 5678 9012', 'a@b.in', 'call 9876543210']) {
      expect(() => reviewLink(s, 'test-form', { reviewer: 'm', decision: 'approve', note, now: NOW })).toThrow(/sensitive identifier/);
    }
    expect(() => recordObservation(s, 'nope', obs(), { now: NOW })).toThrow(/Unknown link/);
  });

  it('monitorAll records every link through the injected fetcher', async () => {
    const s = createLinkStore([rec({ id: 'a', url: 'https://a.example.gov.in/' }), rec({ id: 'b', url: 'https://b.example.gov.in/' })], { now: NOW });
    const f = vi.fn(async (u) => (u.includes('//a.') ? { status: 200 } : { status: 404 }));
    const next = await monitorAll(s, { fetcher: f, now: at('2099-03-11') });
    expect(next.links.a).toMatchObject({ state: 'ok', lastCheckedOn: '2099-03-11' });
    expect(next.links.b).toMatchObject({ state: 'unverified', consecutiveFailures: 1 });
    expect(f).toHaveBeenCalledTimes(2);
    expect(verifyLinkAudit(next).ok).toBe(true);
  });

  describe('audit tamper detection', () => {
    const built = () => {
      let s = recordObservation(store(), 'test-form', obs({ outcome: 'moved', finalUrl: 'https://new.example.gov.in/form' }), { now: NOW });
      s = reviewLink(s, 'test-form', { reviewer: 'm', decision: 'approve', note: 'ok', now: NOW });
      return s;
    };
    it('detects an edited, deleted, reordered or relinked entry', () => {
      const s = built();
      const edited = s.auditLog.map((e) => ({ ...e }));
      edited[1].actor = 'someone-else';
      expect(verifyLinkAudit({ ...s, auditLog: edited })).toEqual({ ok: false, brokenAt: 2 });
      expect(verifyLinkAudit({ ...s, auditLog: s.auditLog.filter((_, i) => i !== 1) }).ok).toBe(false);
      const swapped = [...s.auditLog];
      [swapped[1], swapped[2]] = [swapped[2], swapped[1]];
      expect(verifyLinkAudit({ ...s, auditLog: swapped }).ok).toBe(false);
      const relinked = s.auditLog.map((e) => ({ ...e }));
      relinked[2].prevHash = 'deadbeef';
      expect(verifyLinkAudit({ ...s, auditLog: relinked }).ok).toBe(false);
    });
    it('detects a rewritten approval note', () => {
      const s = built();
      const log = s.auditLog.map((e) => ({ ...e }));
      log[log.length - 1].detail = 'forged';
      expect(verifyLinkAudit({ ...s, auditLog: log }).ok).toBe(false);
    });
  });
});

describe('seed link records (observed 2026-12-07)', () => {
  const T = at('2026-12-07');
  it('has unique ids and only pending_review https records checked on the observation day', () => {
    const ids = OFFICIAL_LINK_RECORDS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of OFFICIAL_LINK_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.lastCheckedOn).toBe('2026-12-07');
      expect(r.url.startsWith('https://')).toBe(true);
    }
  });
  it('seeds no registration form, so no apply link can be shown', () => {
    expect(OFFICIAL_LINK_RECORDS.some((r) => r.purpose === 'registration_form')).toBe(false);
    for (const r of OFFICIAL_LINK_RECORDS) expect(evaluateLinkRecord(r, T).showAsApplyLink).toBe(false);
  });
  it('sends every seed record to human review, and icssr.org is off the gov.in allowlist', () => {
    expect(reviewQueue(OFFICIAL_LINK_RECORDS, T)).toHaveLength(OFFICIAL_LINK_RECORDS.length);
    expect(classifyUrl('https://icssr.org/doctoral-fellowship').verdict).toBe(URL_VERDICT.NOT_OFFICIAL);
    for (const r of OFFICIAL_LINK_RECORDS.filter((x) => x.id !== 'icssr-doctoral-fellowship')) expect(classifyUrl(r.url).verdict).toBe(URL_VERDICT.OFFICIAL);
  });
  it('does not call a single 404 broken', () => {
    for (const id of ['nsp-view-more-announcements', 'nsp-student-announcements']) expect(OFFICIAL_LINK_RECORDS.find((r) => r.id === id).state).toBe('unverified');
  });
});
