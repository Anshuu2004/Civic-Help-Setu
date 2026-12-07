import { describe, it, expect } from 'vitest';
import {
  RECORD_STATUS,
  checkMessage,
  evaluateRecord,
  extractLinks,
  listOfficialChannels,
  listScamRecords,
  printableGuide,
  reportWorkflow,
} from './issue2464FakeSchemeScamService.js';
import { OFFICIAL_CHANNELS, SCAM_PATTERN_RECORDS } from '../data/issue2464FakeSchemeScamData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const codes = (r) => r.flags.map((f) => f.code);

// TEST DATA ONLY for the synthetic message texts: every message and host below is invented for the test.
describe('researched records', () => {
  it('holds the researched set with source, date, locator and verification status', () => {
    expect(SCAM_PATTERN_RECORDS.length).toBe(12);
    for (const r of SCAM_PATTERN_RECORDS) {
      expect(r.sourceUrl).toMatch(/^https:\/\//);
      expect(r.lastVerifiedOn).toBe('2026-12-07');
      expect(['verified_from_fetched_text', 'translation_only', 'unverified']).toContain(r.verificationStatus);
      if (r.verificationStatus === 'verified_from_fetched_text') {
        expect(r.quote).toBeTruthy();
        expect(r.locator).toBeTruthy();
        expect(r.publishedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
    expect(new Set(SCAM_PATTERN_RECORDS.map((r) => r.id)).size).toBe(SCAM_PATTERN_RECORDS.length);
  });

  it('shows verified records as current and withholds the unverified ones', () => {
    const { current, withheld } = listScamRecords(TODAY);
    expect(current.length).toBe(9);
    expect(withheld.map((w) => w.record.id).sort()).toEqual([
      'laptop-kerala-sms-link-2023',
      'unverified-karnataka-collegiate-education-no-laptop-scheme',
      'unverified-mizoram-dhte-fake-pm-free-laptop',
    ]);
    for (const w of withheld) {
      expect(w.evaluation.status).toBe(RECORD_STATUS.UNVERIFIED);
      expect(w.evaluation.showAsCurrent).toBe(false);
    }
  });

  it('marks records stale once verification is over 30 days old, never current', () => {
    const { current, withheld } = listScamRecords(at('2027-02-01'));
    expect(current).toEqual([]);
    expect(withheld.filter((w) => w.evaluation.status === RECORD_STATUS.STALE).length).toBe(9);
  });

  it('is current on day 30 and stale on day 31', () => {
    const rec = SCAM_PATTERN_RECORDS[0];
    expect(evaluateRecord(rec, at('2027-01-06')).status).toBe('current');
    expect(evaluateRecord(rec, at('2027-01-07')).status).toBe('stale');
  });

  it('flags old items without hiding them', () => {
    const fee = SCAM_PATTERN_RECORDS.find((r) => r.id === 'registration-fee-pm-kusum-8000');
    const ev = evaluateRecord(fee, TODAY);
    expect(ev.status).toBe('current');
    expect(ev.reasons).toContain('older_item');
  });

  it('rejects malformed records as invalid', () => {
    const base = SCAM_PATTERN_RECORDS[0];
    expect(evaluateRecord({ ...base, sourceUrl: 'http://newsonair.gov.in/x' }, TODAY).reasons).toContain('source_not_https');
    expect(evaluateRecord({ ...base, sourceUrl: 'https://news-onair.example.com/x' }, TODAY).reasons).toContain('source_not_official_domain');
    expect(evaluateRecord({ ...base, quote: null }, TODAY).reasons).toContain('missing_quote');
    expect(evaluateRecord({ ...base, locator: '' }, TODAY).reasons).toContain('missing_locator');
    expect(evaluateRecord({ ...base, lastVerifiedOn: '2026-13-01' }, TODAY).reasons).toContain('missing_or_invalid_last_verified_date');
    expect(evaluateRecord({ ...base, lastVerifiedOn: '2027-01-01' }, TODAY).reasons).toContain('verified_in_future');
    expect(evaluateRecord({ ...base, publishedOn: '2027-01-01' }, TODAY).reasons).toContain('published_in_future');
    expect(evaluateRecord({ ...base, publishedOn: null }, TODAY).reasons).toContain('missing_published_date_and_basis');
    expect(evaluateRecord({ ...base, publishedOn: null, publishedBasis: 'not printed' }, TODAY).status).toBe('current');
    for (const r of [{ ...base, quote: null }, { ...base, locator: '' }]) expect(evaluateRecord(r, TODAY).showAsCurrent).toBe(false);
  });

  it('never marks a record current when the status is not verified', () => {
    const base = SCAM_PATTERN_RECORDS[0];
    expect(evaluateRecord({ ...base, verificationStatus: 'unverified' }, TODAY).showAsCurrent).toBe(false);
    expect(evaluateRecord({ ...base, verificationStatus: undefined }, TODAY).showAsCurrent).toBe(false);
  });

  it('filters by kind', () => {
    const { current } = listScamRecords(TODAY, { kind: 'free_scooty' });
    expect(current.map((c) => c.record.id)).toEqual(['scooty-free-scooties-women-video']);
  });
});

describe('message checker', () => {
  it('flags the PIB-denied scheme name as high risk', () => {
    const r = checkMessage({ text: 'Apply now for the National Student Laptop Scheme 2026, free laptop for all' });
    expect(r.level).toBe('high');
    expect(codes(r)).toContain('matches_officially_denied_scheme_name');
    expect(codes(r)).toContain('free_asset_offer');
    expect(r.matchedRecordIds).toEqual(['laptop-national-student-laptop-scheme-2026-whatsapp']);
  });

  it('does not treat the real PM-KUSUM scheme name alone as a scam', () => {
    const r = checkMessage({ text: 'PM Kusum Yojana information session at the district office' });
    expect(codes(r)).not.toContain('matches_officially_denied_scheme_name');
    expect(r.level).toBe('none');
  });

  it('reuses #2356 rules: fee, OTP and guaranteed award', () => {
    const r = checkMessage({ text: 'Pay registration fee Rs 500 and send your OTP. Guaranteed selection.' });
    expect(r.level).toBe('high');
    expect(codes(r)).toEqual(expect.arrayContaining(['fee_demanded', 'sensitive_info_request', 'guaranteed_award']));
    expect(r.flags.filter((f) => ['fee_demanded', 'sensitive_info_request', 'guaranteed_award'].includes(f.code)).every((f) => f.origin === 'issue2356')).toBe(true);
  });

  it('flags non-official and lookalike links, shortened links and http', () => {
    const a = checkMessage({ text: 'Register for the free scooty at https://pm-free-scooty-yojana.com/apply' });
    expect(codes(a)).toEqual(expect.arrayContaining(['non_official_domain', 'lookalike_government_domain', 'free_asset_offer']));
    expect(a.links[0]).toMatchObject({ host: 'pm-free-scooty-yojana.com', official: false });
    const b = checkMessage({ text: 'details at https://bit.ly/abc123' });
    expect(codes(b)).toContain('shortened_or_ip_link');
    const c = checkMessage({ links: ['http://www.myscheme.gov.in.evil.example'] });
    expect(c.level).toBe('high');
    expect(codes(c)).toContain('insecure_link');
    expect(codes(c)).toContain('lookalike_government_domain');
  });

  it('does not flag an official https host on the link rules', () => {
    const r = checkMessage({ links: ['https://www.myscheme.gov.in/'] });
    expect(r.level).toBe('none');
    expect(r.links[0]).toMatchObject({ official: true, https: true });
  });

  it('flags chat-app channels, pressure, forward chains and approval-letter payments', () => {
    const r = checkMessage({ text: 'Hurry, limited seats! Forward this to 10 friends in groups. Join our WhatsApp group. Your approval letter is ready, pay the processing charge.' });
    expect(codes(r)).toEqual(expect.arrayContaining(['urgency_pressure', 'forward_chain', 'informal_channel', 'fake_approval_letter', 'fee_demanded']));
    expect(r.level).toBe('high');
  });

  it('flags a personal-details request without the high OTP rule', () => {
    const r = checkMessage({ text: 'Share your personal details to get the free laptop' });
    expect(codes(r)).toContain('personal_details_request');
    expect(r.level).toBe('medium');
  });

  it('never reports safe: no rule fired is explicitly not proof', () => {
    const r = checkMessage({ text: 'Class 10 results are on the board website.' });
    expect(r.level).toBe('none');
    expect(r.notice).toMatch(/not proof/i);
    expect(JSON.stringify(r)).not.toMatch(/\bsafe\b|\bgenuine scheme\b/i);
  });

  it('does not return or keep the pasted text, and warns on identifiers', () => {
    const secret = 'my aadhaar 1234 5678 9012 and phone 9876543210';
    const r = checkMessage({ text: `free laptop ${secret}` });
    expect(JSON.stringify(r)).not.toContain('1234');
    expect(JSON.stringify(r)).not.toContain('9876543210');
    expect(r.privacyWarnings.length).toBe(1);
  });

  it('is deterministic and ignores bad input shapes', () => {
    const input = { text: 'Free laptop yojana. Pay fee at https://tinyurl.com/x' };
    expect(checkMessage(input)).toEqual(checkMessage(input));
    expect(checkMessage(null).level).toBe('none');
    expect(checkMessage({ text: 42, links: [1, '', '  '] }).level).toBe('none');
  });

  it('honours an overridden official domain list', () => {
    const r = checkMessage({ links: ['https://portal.example.org/'] }, { officialDomains: ['example.org'] });
    expect(codes(r)).not.toContain('non_official_domain');
  });

  it('extracts links from text', () => {
    expect(extractLinks('go to https://a.example/x, then www.b.example/y.')).toEqual(['https://a.example/x', 'www.b.example/y']);
    expect(extractLinks(5)).toEqual([]);
  });

  it('keeps matched ids sorted and tolerant of spelling/spacing in the scheme name', () => {
    const r = checkMessage({ text: 'STUDENTS-LAPTOP SCHEME  2026 and PM laptop scheme 2026' });
    expect(r.matchedRecordIds).toEqual(['laptop-pm-laptop-scheme-2026-youtube', 'laptop-students-laptop-scheme-2026-message']);
  });

  it('ignores scheme names from unverified records', () => {
    const r = checkMessage({ text: 'Pradhanmantri Free Laptop Scheme' });
    expect(r.matchedRecordIds).toEqual([]);
  });
});

describe('official channels and report workflow', () => {
  it('shows each channel only when verified', () => {
    const { shown, withheld } = listOfficialChannels(TODAY);
    expect(shown.length).toBe(OFFICIAL_CHANNELS.length);
    expect(withheld).toEqual([]);
  });

  it('builds report steps from printed contacts only', () => {
    const { steps } = reportWorkflow(TODAY);
    const joined = steps.map((s) => s.text).join(' ');
    expect(joined).toContain('+91-8799711259');
    expect(joined).toContain('socialmedia@pib.gov.in');
    expect(joined).toContain('1930');
    expect(joined).toContain('cybercrime.gov.in');
    expect(steps.every((s) => s.sourceUrl.startsWith('https://'))).toBe(true);
  });

  it('drops contacts when the channel is stale', () => {
    const { steps, withheld } = reportWorkflow(at('2027-03-01'));
    expect(steps).toEqual([]);
    expect(withheld.length).toBe(OFFICIAL_CHANNELS.length);
    expect(withheld[0].reasons).toContain('verification_too_old');
  });
});

describe('printable guide', () => {
  it('lists current denials with source and date, and separates unconfirmed items', () => {
    const text = printableGuide(TODAY);
    expect(text).toContain('Checked on 2026-12-07');
    expect(text).toContain('https://newsonair.gov.in/government-debunks-fake-whatsapp-message-claiming-free-laptops-under-national-student-laptop-scheme/');
    expect(text).toContain('NOT SHOWN AS FACT');
    expect(text).toContain('unverified-karnataka-collegiate-education-no-laptop-scheme');
    expect(text).not.toContain('Karnataka Department of Collegiate Education notice titled');
    expect(text).toContain('Note: older item');
  });

  it('shows no current facts when everything is stale', () => {
    const text = printableGuide(at('2027-06-01'));
    expect(text).not.toContain('Official position:');
    expect(text).toContain('verification_too_old');
  });
});
