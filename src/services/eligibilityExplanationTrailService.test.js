import { describe, it, expect } from 'vitest';
import { ELIGIBILITY_RULE_VERSIONS } from '../data/eligibilityRuleVersions.js';
import { SCHEME_EVALUATION_RULES, evaluateAllSchemes } from './assessmentStorage.js';
import { SCHEME_CRITERIA, applyCriteria } from './eligibilityCriteria.js';
import { createApplicantProfile, deleteApplicantProfile } from './applicantProfileService.js';
import {
  MAX_RECORDS_PER_APPLICANT,
  TRAIL_STORAGE_KEY,
  buildExplanationRecord,
  clearExplanationRecords,
  deleteExplanationRecord,
  describeResult,
  exportExplanationRecords,
  formatInput,
  listExplanationRecords,
  saveExplanationRecord,
} from './eligibilityExplanationTrailService.js';

const memoryStorage = (seed = {}) => {
  const data = { ...seed };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = String(value);
    },
    removeItem: (key) => delete data[key],
  };
};

const PROFILE = {
  age: 19,
  annualIncome: 180000,
  employment: 'farmer',
  category: 'SC',
  state: 'Bihar',
  isStudent: true,
  ownsAgriculturalLand: true,
  hasAadhaar: true,
  hasPan: false,
  hasLearnerLicense: false,
  hasIncomeCertificate: true,
};
const NOW = new Date('2026-12-01T10:00:00.000Z');
const run = (profile) => evaluateAllSchemes(profile).map((item) => applyCriteria(item, profile));
const build = (overrides = {}) =>
  buildExplanationRecord({ evaluations: run(PROFILE), profile: PROFILE, applicantId: 'prof_self', now: NOW, ...overrides });
const resultFor = (record, id) => record.results.find((result) => result.schemeId === id);

describe('rule version manifest', () => {
  it('covers every scheme the wizard runs and matches its criteria, so a rule change needs a version bump', () => {
    SCHEME_EVALUATION_RULES.forEach(({ id }) => {
      const rules = ELIGIBILITY_RULE_VERSIONS[id];
      expect(rules, id).toBeDefined();
      expect(rules.criteria, id).toEqual(SCHEME_CRITERIA[id].map((c) => c.id));
      SCHEME_CRITERIA[id].forEach((c) => {
        if (c.field) expect(rules.inputs, `${id}.${c.id}`).toContain(c.field);
      });
      expect(rules.history.at(-1).version, id).toBe(rules.current);
    });
  });
});

describe('buildExplanationRecord', () => {
  it('links each result to its rule version, source and only the answers its rules read', () => {
    const { ok, record } = build();
    expect(ok).toBe(true);
    expect(record).toMatchObject({ schema: 1, applicantId: 'prof_self', recordedAt: NOW.toISOString() });
    expect(record.results).toHaveLength(SCHEME_EVALUATION_RULES.length);

    const kisan = resultFor(record, 'pm-kisan');
    expect(kisan.ruleVersion).toBe('1');
    expect(kisan.source).toEqual({ name: 'PM Kisan Portal', url: 'https://pmkisan.gov.in', lastVerified: '2024-01-20' });
    expect(kisan.inputs.map((input) => input.key)).toEqual(['employment', 'ownsAgriculturalLand', 'annualIncome', 'hasAadhaar']);
    expect(kisan.criteria[0]).toEqual({ id: 'landholding', label: 'Cultivator or holder of agricultural land', state: 'satisfied' });
  });

  it('never stores names, exact age, exact income, category or criterion details', () => {
    const { record } = build();
    const stored = JSON.stringify(record);
    expect(stored).not.toContain('180000');
    expect(stored).not.toContain('1,80,000');
    expect(stored).not.toContain('"SC"');
    expect(stored).not.toContain('Bihar');
    expect(stored).not.toContain('detail');
    const scholarship = resultFor(record, 'scholarship-post-matric');
    expect(scholarship.inputs.find((input) => input.key === 'category')).toEqual({ key: 'category', answered: true });
    expect(formatInput(resultFor(record, 'driving-license').inputs[0])).toBe('Answered (value not stored)');
    expect(formatInput(resultFor(record, 'pm-kisan').inputs[0])).toBe('Farmer');
  });

  it('records missing inputs and flags results that need a person to check them', () => {
    const profile = { ...PROFILE, annualIncome: '', category: 'General' };
    const { record } = build({ evaluations: run(profile), profile });
    const scholarship = describeResult(resultFor(record, 'scholarship-post-matric'));
    expect(scholarship.blankInputs).toEqual(['Annual family income']);
    expect(scholarship.unknown).toContain('Marks in the previous examination (General category)');
    expect(scholarship.needsReview).toBe(true);
    expect(resultFor(record, 'scholarship-post-matric').source).toBeNull();
    expect(describeResult(resultFor(record, 'passport')).confirm).toContain('Indian citizenship');
  });

  it('fails closed on bad input and cleans what it keeps', () => {
    expect(build({ applicantId: '../other' }).ok).toBe(false);
    expect(build({ evaluations: [] }).ok).toBe(false);
    expect(build({ evaluations: [...run(PROFILE), { schemeId: 'Bad Id' }] }).ok).toBe(false);

    const odd = [{ schemeId: 'pm-kisan', schemeName: 'x'.repeat(500), status: 'approved', criteria: [{ id: 'a', state: 'maybe' }] }];
    const { record } = build({ evaluations: odd, profile: { employment: 'Something <b>typed</b>' } });
    const [result] = record.results;
    expect(result.schemeName).toHaveLength(200);
    expect(result.status).toBe('unknown');
    expect(result.criteria[0]).toEqual({ id: 'a', label: 'Unnamed requirement', state: 'unknown' });
    expect(result.inputs[0]).toEqual({ key: 'employment', answered: true });
  });
});

describe('describeResult after a rule update', () => {
  const v2 = {
    ...ELIGIBILITY_RULE_VERSIONS,
    'pm-kisan': {
      ...ELIGIBILITY_RULE_VERSIONS['pm-kisan'],
      current: '2',
      history: [...ELIGIBILITY_RULE_VERSIONS['pm-kisan'].history, { version: '2', date: '2027-01-15', note: 'Income limit changed.' }],
    },
  };

  it('marks older records as made under earlier rules and lists what changed', () => {
    const kisan = resultFor(build().record, 'pm-kisan');
    expect(describeResult(kisan).ruleState).toBe('current');
    const about = describeResult(kisan, v2);
    expect(about).toMatchObject({ ruleState: 'updated', currentVersion: '2', needsReview: true });
    expect(about.changesSince).toEqual([{ version: '2', date: '2027-01-15', note: 'Income limit changed.' }]);
  });

  it('treats a scheme without a versioned rule set as unversioned', () => {
    const { record } = build({ evaluations: [{ schemeId: 'new-scheme', status: 'eligible', criteria: [] }] });
    expect(record.results[0]).toMatchObject({ ruleVersion: null, source: null, inputs: [] });
    expect(describeResult(record.results[0])).toMatchObject({ ruleState: 'unversioned', needsReview: true });
  });
});

describe('trail storage', () => {
  it('saves, lists newest first per applicant and keeps only the newest records', () => {
    const storage = memoryStorage();
    for (let i = 0; i < MAX_RECORDS_PER_APPLICANT + 2; i += 1) {
      const now = new Date(NOW.getTime() + i * 60000);
      expect(saveExplanationRecord(build({ now }).record, { storage, now }).ok).toBe(true);
    }
    saveExplanationRecord(build({ applicantId: 'prof_parent' }).record, { storage, now: NOW });
    const mine = listExplanationRecords('prof_self', { storage, now: NOW });
    expect(mine).toHaveLength(MAX_RECORDS_PER_APPLICANT);
    expect(Date.parse(mine[0].recordedAt)).toBeGreaterThan(Date.parse(mine[1].recordedAt));
    expect(listExplanationRecords('prof_parent', { storage, now: NOW })).toHaveLength(1);
  });

  it('drops records older than the retention period', () => {
    const storage = memoryStorage();
    saveExplanationRecord(build().record, { storage, now: NOW });
    const later = new Date(NOW.getTime() + 181 * 24 * 60 * 60 * 1000);
    expect(listExplanationRecords('prof_self', { storage, now: later })).toEqual([]);
    expect(JSON.parse(storage.getItem(TRAIL_STORAGE_KEY))).toEqual([]);
  });

  it('only lets an applicant delete their own records', () => {
    const storage = memoryStorage();
    const { record } = build();
    saveExplanationRecord(record, { storage, now: NOW });
    saveExplanationRecord(build({ applicantId: 'prof_parent' }).record, { storage, now: NOW });

    expect(deleteExplanationRecord(record.id, 'prof_parent', { storage, now: NOW })).toMatchObject({ ok: false });
    expect(listExplanationRecords('prof_self', { storage, now: NOW })).toHaveLength(1);
    expect(deleteExplanationRecord(record.id, 'prof_self', { storage, now: NOW }).ok).toBe(true);
    expect(deleteExplanationRecord(record.id, 'prof_self', { storage, now: NOW }).ok).toBe(false);

    expect(clearExplanationRecords('prof_self', { storage, now: NOW })).toEqual({ ok: true, removed: 0 });
    expect(listExplanationRecords('prof_parent', { storage, now: NOW })).toHaveLength(1);
  });

  it('exports only the chosen applicant with a guidance note', () => {
    const storage = memoryStorage();
    saveExplanationRecord(build().record, { storage, now: NOW });
    saveExplanationRecord(build({ applicantId: 'prof_parent' }).record, { storage, now: NOW });
    const exported = JSON.parse(exportExplanationRecords('prof_self', { storage, now: NOW }));
    expect(exported.format).toBe('civic-help-setu/eligibility-explanation-trail');
    expect(exported.note).toContain('Not an official eligibility decision');
    expect(exported.records.map((record) => record.applicantId)).toEqual(['prof_self']);
  });

  it('recovers from corrupt or unavailable storage without throwing', () => {
    const storage = memoryStorage({ [TRAIL_STORAGE_KEY]: '{not json' });
    expect(listExplanationRecords('prof_self', { storage, now: NOW })).toEqual([]);
    expect(saveExplanationRecord(build().record, { storage, now: NOW }).ok).toBe(true);
    expect(listExplanationRecords('prof_self', { storage, now: NOW })).toHaveLength(1);

    storage.setItem(TRAIL_STORAGE_KEY, JSON.stringify([{ id: 'junk' }, ...JSON.parse(storage.getItem(TRAIL_STORAGE_KEY))]));
    expect(listExplanationRecords('prof_self', { storage, now: NOW })).toHaveLength(1);

    const full = { ...memoryStorage(), setItem: () => { throw new Error('QuotaExceededError'); } };
    expect(saveExplanationRecord(build().record, { storage: full, now: NOW })).toMatchObject({ ok: false });
    expect(saveExplanationRecord(build().record, { storage: null, now: NOW })).toMatchObject({ ok: false });
    expect(saveExplanationRecord({ id: 'x' }, { storage, now: NOW })).toMatchObject({ ok: false });
  });

  it('is removed along with a deleted applicant profile', () => {
    const storage = memoryStorage();
    const child = createApplicantProfile({ name: 'Child', relationship: 'child' }, storage);
    saveExplanationRecord(build({ applicantId: child.id }).record, { storage, now: NOW });
    saveExplanationRecord(build().record, { storage, now: NOW });
    storage.setItem('civicbridge_eligibility_assessments', '{broken');

    deleteApplicantProfile(child.id, storage);
    expect(listExplanationRecords(child.id, { storage, now: NOW })).toEqual([]);
    expect(listExplanationRecords('prof_self', { storage, now: NOW })).toHaveLength(1);
  });
});
