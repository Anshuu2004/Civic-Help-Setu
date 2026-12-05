import { describe, it, expect } from 'vitest';
import {
  ALERT_STATUS,
  MAX_VERIFICATION_AGE_DAYS,
  addStudentProfile,
  assessFraudRisk,
  createConsentState,
  createStore,
  dueNotifications,
  evaluateAlert,
  expiryInstant,
  findSensitiveIdentifiers,
  grantConsent,
  hasConsent,
  istDay,
  listAlerts,
  parseDay,
  printableAlerts,
  proposeChange,
  revokeConsent,
  reviewChange,
  verifyAuditLog,
} from './issue2356ScholarshipAlertService.js';

// TEST DATA ONLY. Nothing below is a real scheme, deadline, amount or contact. The host example.gov.in is a placeholder
// chosen to pass the official-domain rule; it is not a real programme page.
const FIXTURE = Object.freeze({
  title: 'TEST DATA scholarship alert A',
  summary: 'Test data. Not a real scheme.',
  kind: 'scholarship',
  programmeOwner: 'TEST DATA programme owner',
  sourceUrl: 'https://example.gov.in/test-data/alert-a',
  academicYear: '2099-00',
  publishedOn: '2099-01-01',
  lastVerifiedOn: '2099-01-10',
  expiresOn: '2099-02-28',
  eligibilityNote: 'Test data eligibility note.',
});
const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2099-01-15');

const approvedStore = (fields = {}, id = 'a1') => {
  let s = createStore();
  s = proposeChange(s, { type: 'create', alertId: id, fields: { ...FIXTURE, ...fields }, proposer: 'editor-1', reason: 'test create', now: NOW });
  return reviewChange(s, 'change-1', { reviewer: 'reviewer-1', decision: 'approve', note: 'checked against source', now: NOW });
};
const status = (fields, now = NOW) => evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, ...fields }, now).status;

describe('dates', () => {
  it('parses only real calendar days', () => {
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('2099-13-01')).toBeNull();
    expect(parseDay('2099-1-1')).toBeNull();
    expect(parseDay(20990101)).toBeNull();
  });
  it('reads the Indian calendar day, not the UTC day', () => {
    expect(istDay(new Date('2099-01-14T19:00:00Z'))).toBe('2099-01-15');
    expect(istDay(new Date('2099-01-14T18:29:59Z'))).toBe('2099-01-14');
  });
  it('expiry instant is the end of the expiry day in India', () => {
    expect(new Date(expiryInstant(FIXTURE)).toISOString()).toBe('2099-02-28T18:29:59.999Z');
    expect(expiryInstant({ expiresOn: 'bad' })).toBeNull();
  });
});

describe('expiry and date boundaries', () => {
  it('is current on the expiry day until its last millisecond and expired the next day', () => {
    expect(status({ lastVerifiedOn: '2099-02-27' }, at('2099-02-28', '00:00:00'))).toBe(ALERT_STATUS.CLOSING_SOON);
    expect(status({ lastVerifiedOn: '2099-02-27' }, at('2099-02-28', '23:59:59'))).toBe(ALERT_STATUS.CLOSING_SOON);
    expect(status({ lastVerifiedOn: '2099-02-27' }, at('2099-03-01', '00:00:00'))).toBe(ALERT_STATUS.EXPIRED);
  });
  it('marks closing soon at 7 days and current at 8', () => {
    expect(status({ lastVerifiedOn: '2099-02-20' }, at('2099-02-21'))).toBe(ALERT_STATUS.CLOSING_SOON);
    expect(status({ lastVerifiedOn: '2099-02-20' }, at('2099-02-20'))).toBe(ALERT_STATUS.CURRENT);
  });
  it('is stale one day past the verification age limit but not at the limit', () => {
    const verified = '2099-01-10';
    const limit = at('2099-02-09'); // 30 days after
    expect(MAX_VERIFICATION_AGE_DAYS).toBe(30);
    expect(status({ lastVerifiedOn: verified, expiresOn: '2099-06-30' }, limit)).toBe(ALERT_STATUS.CURRENT);
    expect(status({ lastVerifiedOn: verified, expiresOn: '2099-06-30' }, at('2099-02-10'))).toBe(ALERT_STATUS.STALE);
  });
  it('lets the age limit be tightened by the caller', () => {
    const ev = evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, expiresOn: '2099-06-30' }, at('2099-01-20'), { maxVerificationAgeDays: 5 });
    expect(ev.status).toBe(ALERT_STATUS.STALE);
  });
  it('handles a published day equal to today and rejects future dates', () => {
    expect(status({ publishedOn: '2099-01-15', lastVerifiedOn: '2099-01-15' })).toBe(ALERT_STATUS.CURRENT);
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, publishedOn: '2099-01-16', lastVerifiedOn: '2099-01-16' }, NOW).reasons).toContain('published_in_future');
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, lastVerifiedOn: '2099-01-16' }, NOW).reasons).toContain('verified_in_future');
  });
  it('rejects inconsistent date order', () => {
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, lastVerifiedOn: '2098-12-31' }, NOW).reasons).toContain('verified_before_published');
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, expiresOn: '2098-12-31' }, NOW).reasons).toContain('expiry_before_published');
  });
  it('never treats a missing or malformed expiry as open-ended', () => {
    const none = evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, expiresOn: null }, NOW);
    expect(none.status).toBe(ALERT_STATUS.INVALID);
    expect(none.reasons).toContain('missing_expiry');
    expect(none.showAsCurrent).toBe(false);
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, expiresOn: '2099-02-31' }, NOW).reasons).toContain('invalid_expiry_date');
  });
});

describe('missing sources and unverified alerts', () => {
  it('is invalid without a source URL, with a non-https source, or without dates, owner or academic year', () => {
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, sourceUrl: '' }, NOW).reasons).toContain('missing_source');
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, sourceUrl: 'http://example.gov.in/a' }, NOW).reasons).toContain('source_not_https');
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, publishedOn: undefined }, NOW).reasons).toContain('missing_or_invalid_published_date');
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, lastVerifiedOn: undefined }, NOW).reasons).toContain('missing_or_invalid_last_verified_date');
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, programmeOwner: '' }, NOW).reasons).toContain('missing_programme_owner');
    expect(evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, academicYear: '' }, NOW).reasons).toContain('missing_academic_year');
  });
  it('treats an alert that no reviewer approved as unverified, never current', () => {
    const ev = evaluateAlert({ id: 'x', reviewStatus: 'draft', ...FIXTURE }, NOW);
    expect(ev.status).toBe(ALERT_STATUS.UNVERIFIED);
    expect(ev.showAsCurrent).toBe(false);
  });
  it('lists expired, stale, unverified and invalid alerts outside the current list', () => {
    let s = approvedStore({}, 'ok');
    s = { ...s, alerts: { ...s.alerts,
      expired: { ...s.alerts.ok, id: 'expired', expiresOn: '2099-01-14' },
      stale: { ...s.alerts.ok, id: 'stale', lastVerifiedOn: '2099-01-01', publishedOn: '2099-01-01' },
      draft: { ...s.alerts.ok, id: 'draft', reviewStatus: 'draft' },
      nosource: { ...s.alerts.ok, id: 'nosource', sourceUrl: '' },
    } };
    const now = at('2099-01-15');
    const out = listAlerts(s, now, {}, { maxVerificationAgeDays: 10 });
    expect(out.current.map((r) => r.alert.id)).toEqual(['ok']);
    expect(out.history.map((r) => r.alert.id).sort()).toEqual(['expired', 'stale']);
    expect(out.withheld.map((r) => r.alert.id).sort()).toEqual(['draft', 'nosource']);
    const stale = listAlerts(s, at('2099-01-25'), {}, { maxVerificationAgeDays: 10 });
    expect(stale.current).toEqual([]);
    expect(stale.history.map((r) => r.alert.id)).toContain('stale');
  });
  it('keeps academic years separate through the filter', () => {
    const s = approvedStore({ academicYear: '2098-99', publishedOn: '2098-06-01', lastVerifiedOn: '2099-01-10', expiresOn: '2099-03-01' });
    expect(listAlerts(s, NOW, { academicYear: '2099-00' }).current).toHaveLength(0);
    expect(listAlerts(s, NOW, { academicYear: '2098-99' }).current).toHaveLength(1);
  });
});

describe('fraud flags', () => {
  const codes = (fields) => assessFraudRisk({ ...FIXTURE, ...fields }).flags.map((f) => f.code);
  it('has no flags for a plain alert on an official host', () => {
    expect(assessFraudRisk(FIXTURE)).toEqual({ level: 'none', flags: [] });
  });
  it('flags fee demands', () => {
    expect(codes({ summary: 'Pay a registration fee of 500 to confirm your seat.' })).toContain('fee_demanded');
    expect(assessFraudRisk({ ...FIXTURE, summary: 'Send money to release the award' }).level).toBe('high');
  });
  it('flags non-official, shortened and IP links', () => {
    expect(codes({ sourceUrl: 'https://scholarship-help.example.com/a' })).toContain('non_official_domain');
    expect(codes({ applyUrl: 'https://bit.ly/abc' })).toContain('shortened_or_ip_link');
    expect(codes({ sourceUrl: 'https://192.168.1.10/a' })).toContain('shortened_or_ip_link');
    expect(codes({ sourceUrl: 'not a url' })).toContain('invalid_link');
  });
  it('does not accept a look-alike host as official', () => {
    expect(codes({ sourceUrl: 'https://fakegov.in/a' })).toContain('non_official_domain');
    expect(codes({ sourceUrl: 'https://gov.in.evil.com/a' })).toContain('non_official_domain');
    expect(codes({ sourceUrl: 'https://gov.in/a' })).not.toContain('non_official_domain');
  });
  it('flags guaranteed awards, sensitive-info requests, urgency and chat or UPI channels', () => {
    expect(codes({ summary: 'Guaranteed scholarship for everyone' })).toContain('guaranteed_award');
    expect(codes({ summary: 'Share your OTP and Aadhaar to apply' })).toContain('sensitive_info_request');
    expect(codes({ summary: 'Last chance, act now' })).toContain('urgency_pressure');
    expect(codes({ summary: 'Message us on WhatsApp' })).toContain('informal_channel');
  });
  it('flags too-good-to-be-true offers as medium', () => {
    const r = assessFraudRisk({ ...FIXTURE, summary: 'Win a free laptop and cash prize instantly' });
    expect(r.flags.map((f) => f.code)).toContain('too_good_to_be_true');
    expect(r.level).toBe('medium');
  });
  it('blocks high-risk alerts from the current list even when approved and verified', () => {
    const ev = evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, summary: 'Pay a processing fee to get the scholarship' }, NOW);
    expect(ev.status).toBe(ALERT_STATUS.BLOCKED);
    expect(ev.showAsCurrent).toBe(false);
    expect(ev.reasons).toContain('fee_demanded');
  });
  it('still shows a medium-risk alert but keeps the flags attached', () => {
    const ev = evaluateAlert({ id: 'x', reviewStatus: 'approved', ...FIXTURE, summary: 'Hurry, act now' }, NOW);
    expect(ev.showAsCurrent).toBe(true);
    expect(ev.fraud.level).toBe('medium');
  });
  it('lets a caller supply its own official domain list', () => {
    const ev = assessFraudRisk(FIXTURE, { officialDomains: ['example.org'] });
    expect(ev.flags.map((f) => f.code)).toContain('non_official_domain');
  });
});

describe('consent', () => {
  it('starts with no consent and no data', () => {
    const c = createConsentState();
    expect(hasConsent(c)).toBe(false);
    expect(c.topics).toEqual([]);
    expect(c.profiles).toEqual([]);
  });
  it('needs explicit true, at least one known topic', () => {
    expect(() => grantConsent(createConsentState(), { explicit: 'yes', topics: ['scholarship'], now: NOW })).toThrow(/explicit/);
    expect(() => grantConsent(createConsentState(), { topics: ['scholarship'], now: NOW })).toThrow(/explicit/);
    expect(() => grantConsent(createConsentState(), { explicit: true, topics: [], now: NOW })).toThrow(/topic/);
    expect(() => grantConsent(createConsentState(), { explicit: true, topics: ['lottery'], now: NOW })).toThrow(/Unknown/);
  });
  it('grants, de-duplicates topics and does not mutate the input', () => {
    const before = createConsentState();
    const c = grantConsent(before, { explicit: true, topics: ['scholarship', 'scholarship', 'internship'], now: NOW });
    expect(hasConsent(c)).toBe(true);
    expect(c.topics).toEqual(['scholarship', 'internship']);
    expect(before.optedIn).toBe(false);
  });
  it('revocation clears topics and every profile and stops notifications', () => {
    let c = grantConsent(createConsentState(), { explicit: true, topics: ['scholarship'], now: NOW });
    c = addStudentProfile(c, { label: 'Child one', studyLevel: 'class 9' });
    expect(c.profiles).toHaveLength(1);
    const r = revokeConsent(c, { now: at('2099-01-16') });
    expect(hasConsent(r)).toBe(false);
    expect(r.topics).toEqual([]);
    expect(r.profiles).toEqual([]);
    expect(r.revokedAt).toBe(at('2099-01-16').toISOString());
    expect(() => addStudentProfile(r, { label: 'Child two' })).toThrow(/Consent is required/);
  });
  it('can be granted again after revocation, starting clean', () => {
    const r = revokeConsent(grantConsent(createConsentState(), { explicit: true, topics: ['scholarship'], now: NOW }), { now: NOW });
    const g = grantConsent(r, { explicit: true, topics: ['fellowship'], now: at('2099-01-20') });
    expect(g.revokedAt).toBeNull();
    expect(g.topics).toEqual(['fellowship']);
    expect(g.profiles).toEqual([]);
  });
});

describe('student profiles and sensitive identifiers', () => {
  const consented = () => grantConsent(createConsentState(), { explicit: true, topics: ['scholarship'], now: NOW });
  it('keeps separate profiles for different students', () => {
    let c = addStudentProfile(consented(), { label: 'Elder child', studyLevel: 'undergraduate' });
    c = addStudentProfile(c, { label: 'Younger child', studyLevel: 'class 8' });
    expect(c.profiles.map((p) => p.id)).toEqual(['profile-1', 'profile-2']);
    expect(c.profiles[0].studyLevel).toBe('undergraduate');
  });
  it('refuses duplicate family members after trimming and case folding', () => {
    const c = addStudentProfile(consented(), { label: 'Elder Child' });
    expect(() => addStudentProfile(c, { label: '  elder   child ' })).toThrow(/already exists/);
  });
  it('refuses fields outside the allowed list such as identifiers or documents', () => {
    expect(() => addStudentProfile(consented(), { label: 'A', aadhaar: '1' })).toThrow(/not allowed/);
    expect(() => addStudentProfile(consented(), { label: 'A', bankAccount: '1' })).toThrow(/not allowed/);
    expect(() => addStudentProfile(consented(), { label: 'A', certificateScan: 'x' })).toThrow(/not allowed/);
    expect(() => addStudentProfile(consented(), { label: '  ' })).toThrow(/label/);
  });
  it('refuses values that look like sensitive identifiers', () => {
    expect(() => addStudentProfile(consented(), { label: '1234 5678 9012' })).toThrow(/sensitive/);
    expect(() => addStudentProfile(consented(), { label: 'A', language: 'a@b.co' })).toThrow(/sensitive/);
    expect(() => addStudentProfile(consented(), { label: '9876543210' })).toThrow(/sensitive/);
  });
  it('detects identifier patterns', () => {
    expect(findSensitiveIdentifiers('1234-5678-9012')).toContain('aadhaar_like');
    expect(findSensitiveIdentifiers('OTP: 482910')).toContain('otp_or_password');
    expect(findSensitiveIdentifiers('SBIN0001234')).toContain('ifsc_like');
    expect(findSensitiveIdentifiers('123456789012345')).toContain('account_number_like');
    expect(findSensitiveIdentifiers('Class 10, Rajasthan')).toEqual([]);
    expect(findSensitiveIdentifiers(undefined)).toEqual([]);
  });
});

describe('human-reviewed change workflow and audit log', () => {
  it('does not publish a proposed alert until a different person approves it', () => {
    let s = proposeChange(createStore(), { type: 'create', alertId: 'a1', fields: FIXTURE, proposer: 'editor-1', reason: 'new alert', now: NOW });
    expect(s.alerts.a1).toBeUndefined();
    expect(s.changes['change-1'].status).toBe('pending');
    expect(() => reviewChange(s, 'change-1', { reviewer: 'editor-1', decision: 'approve', note: 'self', now: NOW })).toThrow(/different person/);
    s = reviewChange(s, 'change-1', { reviewer: 'reviewer-1', decision: 'approve', note: 'ok', now: NOW });
    expect(s.alerts.a1.version).toBe(1);
    expect(s.alerts.a1.reviewStatus).toBe('approved');
  });
  it('requires a reason, a note and a known decision, and decides a change only once', () => {
    expect(() => proposeChange(createStore(), { type: 'create', alertId: 'a1', fields: FIXTURE, proposer: 'e', reason: ' ', now: NOW })).toThrow(/reason/);
    const s = proposeChange(createStore(), { type: 'create', alertId: 'a1', fields: FIXTURE, proposer: 'e', reason: 'r', now: NOW });
    expect(() => reviewChange(s, 'change-1', { reviewer: 'r', decision: 'approve', note: '', now: NOW })).toThrow(/note/);
    expect(() => reviewChange(s, 'change-1', { reviewer: 'r', decision: 'maybe', note: 'n', now: NOW })).toThrow(/decision/);
    const done = reviewChange(s, 'change-1', { reviewer: 'r', decision: 'reject', note: 'no source', now: NOW });
    expect(() => reviewChange(done, 'change-1', { reviewer: 'r2', decision: 'approve', note: 'n', now: NOW })).toThrow(/already decided/);
    expect(() => reviewChange(done, 'change-9', { reviewer: 'r', decision: 'approve', note: 'n', now: NOW })).toThrow(/Unknown/);
  });
  it('leaves the alert untouched when a change is rejected', () => {
    let s = approvedStore();
    s = proposeChange(s, { type: 'update', alertId: 'a1', fields: { expiresOn: '2099-04-30' }, proposer: 'e', reason: 'extension?', now: NOW });
    s = reviewChange(s, 'change-2', { reviewer: 'r', decision: 'reject', note: 'not on source', now: NOW });
    expect(s.alerts.a1.expiresOn).toBe('2099-02-28');
    expect(s.alerts.a1.version).toBe(1);
    expect(s.notifications).toEqual([]);
  });
  it('refuses fields outside the allowed list, unknown kinds, duplicate creates and missing updates', () => {
    const s = approvedStore();
    expect(() => proposeChange(s, { type: 'update', alertId: 'a1', fields: { reviewStatus: 'approved' }, proposer: 'e', reason: 'r', now: NOW })).toThrow(/not allowed/);
    expect(() => proposeChange(s, { type: 'update', alertId: 'a1', fields: { version: '9' }, proposer: 'e', reason: 'r', now: NOW })).toThrow(/not allowed/);
    expect(() => proposeChange(s, { type: 'update', alertId: 'a1', fields: { kind: 'lottery' }, proposer: 'e', reason: 'r', now: NOW })).toThrow(/kind/);
    expect(() => proposeChange(s, { type: 'create', alertId: 'a1', fields: FIXTURE, proposer: 'e', reason: 'r', now: NOW })).toThrow(/already exists/);
    expect(() => proposeChange(s, { type: 'update', alertId: 'zz', fields: { title: 'x' }, proposer: 'e', reason: 'r', now: NOW })).toThrow(/does not exist/);
  });
  it('refuses editorial text that carries a sensitive identifier', () => {
    expect(() => proposeChange(createStore(), { type: 'create', alertId: 'a1', fields: { ...FIXTURE, summary: 'Call 9876543210' }, proposer: 'e', reason: 'r', now: NOW })).toThrow(/sensitive/);
  });
  it('records before and after of each change in the alert history and the audit log', () => {
    let s = approvedStore();
    s = proposeChange(s, { type: 'update', alertId: 'a1', fields: { expiresOn: '2099-03-15', lastVerifiedOn: '2099-01-14' }, proposer: 'editor-2', reason: 'official notice changed the last date', now: NOW });
    s = reviewChange(s, 'change-2', { reviewer: 'reviewer-2', decision: 'approve', note: 'matches notice', now: NOW });
    const alert = s.alerts.a1;
    expect(alert.version).toBe(2);
    expect(alert.history).toHaveLength(2);
    expect(alert.history[1].diffs).toEqual([
      { field: 'expiresOn', from: '2099-02-28', to: '2099-03-15' },
      { field: 'lastVerifiedOn', from: '2099-01-10', to: '2099-01-14' },
    ]);
    expect(s.auditLog.map((e) => e.action)).toEqual(['proposed', 'approved', 'proposed', 'approved']);
    expect(s.auditLog[3]).toMatchObject({ actor: 'reviewer-2', changeId: 'change-2', alertId: 'a1' });
    expect(verifyAuditLog(s)).toEqual({ ok: true, brokenAt: null });
  });
  it('detects a tampered audit log', () => {
    const s = approvedStore();
    const tampered = { ...s, auditLog: s.auditLog.map((e, i) => (i === 0 ? { ...e, actor: 'someone-else' } : e)) };
    expect(verifyAuditLog(tampered)).toEqual({ ok: false, brokenAt: 1 });
    const dropped = { ...s, auditLog: s.auditLog.slice(1) };
    expect(verifyAuditLog(dropped).ok).toBe(false);
  });
});

describe('notifications for changed deadlines and eligibility', () => {
  const consented = (topics = ['scholarship']) => grantConsent(createConsentState(), { explicit: true, topics, now: NOW });
  const changed = (fields) => {
    let s = approvedStore();
    s = proposeChange(s, { type: 'update', alertId: 'a1', fields, proposer: 'e', reason: 'notice', now: NOW });
    return reviewChange(s, 'change-2', { reviewer: 'r', decision: 'approve', note: 'ok', now: NOW });
  };
  it('queues a notice only after approval of a changed deadline or eligibility, and not for a new alert', () => {
    expect(approvedStore().notifications).toEqual([]);
    expect(changed({ expiresOn: '2099-03-15' }).notifications).toHaveLength(1);
    expect(changed({ eligibilityNote: 'Test data changed rule.' }).notifications[0].fieldsChanged).toEqual(['eligibilityNote']);
    expect(changed({ title: 'TEST DATA renamed' }).notifications).toEqual([]);
  });
  it('is not queued when the approved value did not actually change', () => {
    expect(changed({ expiresOn: '2099-02-28' }).notifications).toEqual([]);
  });
  it('delivers nothing without consent, after revocation or for a topic not chosen', () => {
    const s = changed({ expiresOn: '2099-03-15' });
    expect(dueNotifications(s, createConsentState(), NOW)).toEqual([]);
    expect(dueNotifications(s, revokeConsent(consented(), { now: NOW }), NOW)).toEqual([]);
    expect(dueNotifications(s, consented(['internship']), NOW)).toEqual([]);
    const due = dueNotifications(s, consented(), NOW);
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ alertId: 'a1', sourceUrl: FIXTURE.sourceUrl, expiresOn: '2099-03-15' });
  });
  it('drops a notice once the alert expires, goes stale or is superseded', () => {
    const s = changed({ expiresOn: '2099-03-15' });
    expect(dueNotifications(s, consented(), at('2099-03-16'))).toEqual([]);
    expect(dueNotifications(s, consented(), at('2099-03-15', '20:00:00'), { maxVerificationAgeDays: 1000 })).toHaveLength(1);
    expect(dueNotifications(s, consented(), at('2099-02-20'))).toEqual([]);
    let later = proposeChange(s, { type: 'update', alertId: 'a1', fields: { title: 'TEST DATA again' }, proposer: 'e', reason: 'r', now: NOW });
    later = reviewChange(later, 'change-3', { reviewer: 'r', decision: 'approve', note: 'ok', now: NOW });
    expect(dueNotifications(later, consented(), NOW)).toEqual([]);
  });
  it('drops a notice when the changed alert is blocked by a fraud flag', () => {
    const s = changed({ eligibilityNote: 'Pay a registration fee first' });
    expect(dueNotifications(s, consented(), NOW)).toEqual([]);
  });
});

describe('printable output', () => {
  it('lists current alerts with source, dates and academic year, and says so when none are current', () => {
    const lines = printableAlerts(approvedStore(), NOW);
    expect(lines[0]).toContain('2099-01-15');
    expect(lines[1]).toContain(FIXTURE.sourceUrl);
    expect(lines[1]).toContain('verified 2099-01-10');
    expect(lines[1]).toContain('academic year 2099-00');
    const none = printableAlerts(approvedStore(), at('2099-03-05'));
    expect(none[1]).toBe('No alert is currently verified and open.');
  });
});
