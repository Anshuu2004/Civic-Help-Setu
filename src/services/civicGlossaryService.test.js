import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  getGlossaryEntries,
  getGlossaryEntryById,
  searchCivicGlossary,
  filterGlossaryEntries,
  getGlossaryVerificationStatus,
  resolveRelatedServiceGuides,
  saveMaintainerGlossaryEntry,
  approveGlossarySuggestion,
  dismissGlossarySuggestion,
  explainFormField,
  submitGlossarySuggestion,
  getGlossarySuggestions,
  clearGlossarySuggestions,
  GLOSSARY_DISCLAIMER,
} from './civicGlossaryService.js';
import { CIVIC_GLOSSARY, GLOSSARY_CATEGORIES } from '../data/civicGlossary.js';
import { setCurrentActor } from './accessControl.js';

const createMockStorage = (initial = {}) => {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
};

describe('civicGlossaryService (#142, #1939)', () => {
  let mockStorage;

  beforeEach(() => {
    mockStorage = createMockStorage();
    setCurrentActor(null);
  });

  afterEach(() => {
    setCurrentActor(null);
  });

  describe('Retrieval & Abbreviations Search', () => {
    it('returns published glossary entries', () => {
      const entries = getGlossaryEntries();
      expect(entries.length).toBeGreaterThanOrEqual(10);
      expect(entries[0]).toHaveProperty('term');
      expect(entries[0]).toHaveProperty('simpleMeaning');
    });

    it('resolves an entry by exact ID, term, or abbreviation', () => {
      const byId = getGlossaryEntryById('affidavit');
      expect(byId).not.toBeNull();
      expect(byId.term).toBe('Affidavit');

      const byTerm = getGlossaryEntryById('Encumbrance Certificate (EC)');
      expect(byTerm).not.toBeNull();
      expect(byTerm.id).toBe('encumbrance');

      const byAbbr = getGlossaryEntryById('NOC');
      expect(byAbbr).not.toBeNull();
      expect(byAbbr.id).toBe('noc');

      const byIfsc = getGlossaryEntryById('IFSC');
      expect(byIfsc).not.toBeNull();
      expect(byIfsc.id).toBe('ifsc');
    });

    it('searches by common abbreviations and administrative acronyms', () => {
      const resultsEws = searchCivicGlossary('EWS');
      expect(resultsEws.length).toBeGreaterThan(0);
      expect(resultsEws[0].id).toBe('ews');

      const resultsEc = searchCivicGlossary('EC');
      expect(resultsEc.some((i) => i.id === 'encumbrance')).toBe(true);

      const resultsMicr = searchCivicGlossary('MICR');
      expect(resultsMicr.length).toBeGreaterThan(0);
      expect(resultsMicr[0].id).toBe('micr');
    });

    it('includes reviewed official source citations in entries', () => {
      const entries = getGlossaryEntries();
      for (const entry of entries) {
        expect(entry).toHaveProperty('reviewedSource');
        expect(entry.reviewedSource).toHaveProperty('name');
        expect(entry.reviewedSource).toHaveProperty('url');
        expect(entry.reviewedSource.url).toMatch(/^https?:\/\//);
      }
    });

    it('filters entries by category and verification status and exposes disclaimer', () => {
      expect(GLOSSARY_DISCLAIMER.toLowerCase()).toContain('not legal advice');

      const propertyEntries = filterGlossaryEntries({ category: GLOSSARY_CATEGORIES.PROPERTY }).results;
      expect(propertyEntries.length).toBeGreaterThan(0);
      expect(propertyEntries.every((e) => e.category === GLOSSARY_CATEGORIES.PROPERTY)).toBe(true);

      const needsVerification = filterGlossaryEntries({ verificationFilter: 'needs-verification' }).results;
      expect(needsVerification.some((e) => e.id === 'parivar_register')).toBe(true);

      const links = resolveRelatedServiceGuides(CIVIC_GLOSSARY.find((e) => e.id === 'affidavit'));
      expect(links.some((l) => l.id === 'birth-certificate')).toBe(true);
    });
  });

  describe('Verification Status Flagging', () => {
    it('flags entries missing HTTPS source, missing review date, stale review date, or marked needs-verification', () => {
      const missingSource = getGlossaryVerificationStatus({ id: 'x', term: 'X', simpleMeaning: 'Test meaning' });
      expect(missingSource.needsVerification).toBe(true);

      const httpOnly = getGlossaryVerificationStatus({
        reviewedSource: { name: 'Legacy', url: 'http://example.gov.in', reviewDate: '2026-02-01' },
      });
      expect(httpOnly.needsVerification).toBe(true);

      const stale = getGlossaryVerificationStatus(
        {
          reviewedSource: { name: 'Old Source', url: 'https://services.india.gov.in', reviewDate: '2024-01-01' },
        },
        Date.parse('2026-12-02T00:00:00Z')
      );
      expect(stale.needsVerification).toBe(true);

      const ok = getGlossaryVerificationStatus(
        {
          verificationStatus: 'verified',
          reviewedSource: { name: 'UIDAI', url: 'https://uidai.gov.in', reviewDate: '2026-02-20' },
        },
        Date.parse('2026-12-02T00:00:00Z')
      );
      expect(ok.needsVerification).toBe(false);
    });
  });

  describe('Maintainer Content Workflow (RBAC + Suggestion Approval)', () => {
    it('denies non-admin users from publishing glossary entries', () => {
      setCurrentActor({ id: 'u1', role: 'citizen', username: 'Citizen' });
      expect(() =>
        saveMaintainerGlossaryEntry(
          {
            term: 'New Term',
            simpleMeaning: 'A plain language explanation long enough.',
            sourceName: 'India.gov',
            sourceUrl: 'https://services.india.gov.in',
          },
          'Citizen',
          mockStorage
        )
      ).toThrow(/Not allowed: glossary\.write/);
    });

    it('lets admins publish new entries and merge them into glossary lookups without mutating built-ins', () => {
      setCurrentActor({ id: 'a1', role: 'admin', username: 'PriyaAdmin' });
      const badUrl = saveMaintainerGlossaryEntry(
        {
          term: 'Khatauni',
          category: GLOSSARY_CATEGORIES.PROPERTY,
          simpleMeaning: 'Land record ledger maintained by the tehsil revenue office.',
          sourceName: 'Bad',
          sourceUrl: 'javascript:alert(1)',
        },
        'PriyaAdmin',
        mockStorage
      );
      expect(badUrl.ok).toBe(false);

      const saved = saveMaintainerGlossaryEntry(
        {
          term: 'Khatauni Extract',
          category: GLOSSARY_CATEGORIES.PROPERTY,
          abbreviationsText: 'ROR',
          acronymFullForms: [{ acronym: 'ROR', fullForm: 'Record of Rights' }],
          simpleMeaning: 'An official village land record showing agricultural parcel ownership and share.',
          exampleEn: 'The farmer downloaded the Khatauni extract before applying for crop insurance.',
          relatedServiceIds: ['pm-kisan'],
          sourceName: 'State Revenue Portal',
          sourceUrl: 'https://services.india.gov.in',
          reviewDate: '2026-11-28',
          verificationStatus: 'verified',
        },
        'PriyaAdmin',
        mockStorage
      );
      expect(saved.ok).toBe(true);

      const merged = getGlossaryEntries(mockStorage);
      expect(merged.length).toBe(CIVIC_GLOSSARY.length + 1);
      expect(searchCivicGlossary('Record of Rights', { storage: mockStorage }).some((e) => e.id === 'khatauni_extract')).toBe(true);
    });

    it('lets admins approve or dismiss pending citizen suggestions', () => {
      const sub = submitGlossarySuggestion(
        {
          term: 'SRO Token',
          suggestedDefinition: 'Appointment slip issued by the Sub-Registrar Office for deed execution.',
          rationale: 'Observed at district registration desk.',
        },
        mockStorage
      );
      expect(sub.ok).toBe(true);

      setCurrentActor({ id: 'a1', role: 'admin', username: 'PriyaAdmin' });
      const approved = approveGlossarySuggestion(sub.suggestionId, {}, 'PriyaAdmin', mockStorage);
      expect(approved.ok).toBe(true);
      expect(approved.entry.verificationStatus).toBe('needs-verification');

      const merged = getGlossaryEntries(mockStorage);
      expect(merged.some((e) => e.term === 'SRO Token')).toBe(true);

      const sub2 = submitGlossarySuggestion(
        {
          term: 'Duplicate Term',
          suggestedDefinition: 'Another suggested definition long enough for queue.',
          rationale: 'Duplicate check.',
        },
        mockStorage
      );
      const dismissed = dismissGlossarySuggestion(sub2.suggestionId, 'PriyaAdmin', mockStorage);
      expect(dismissed.ok).toBe(true);
      const queue = getGlossarySuggestions(mockStorage);
      expect(queue.find((q) => q.id === sub2.suggestionId).status).toBe('dismissed');
    });
  });

  describe('explainFormField - Acceptance Criteria & Safe Fallback', () => {
    it('returns plain-language explanation and context for known field terms', () => {
      const result = explainFormField('Affidavit');
      expect(result.found).toBe(true);
      expect(result.entry.term).toBe('Affidavit');
      expect(result.entry.simpleMeaning).toBeDefined();
      expect(result.entry.context).toBeDefined();
    });

    it('produces a safe fallback rather than an AI-invented legal definition for unknown terms', () => {
      const unknownTerm = 'XYZ_Arbitrary_Nonexistent_Municipal_Tax_Form_99';
      const result = explainFormField(unknownTerm);

      expect(result.found).toBe(false);
      expect(result.safeFallback).toBeDefined();
      expect(result.safeFallback.definition).toContain('No verified official definition found');
      expect(result.safeFallback.disclaimer).toContain('strictly refuses to generate unverified');
      expect(result.safeFallback.disclaimer).toContain('AI-invented legal definitions');
      expect(result.safeFallback.canSuggest).toBe(true);
    });

    it('safely handles null or blank input', () => {
      const emptyResult = explainFormField('');
      expect(emptyResult.found).toBe(false);
      expect(emptyResult.safeFallback.title).toBe('Unknown Field');
    });
  });

  describe('User Suggestion Submission - Separation of Concerns', () => {
    it('validates required fields on suggestions', () => {
      const noTerm = submitGlossarySuggestion({}, mockStorage);
      expect(noTerm.ok).toBe(false);
      expect(noTerm.error).toContain('Term or field name is required');

      const shortDef = submitGlossarySuggestion({ term: 'Test Term', suggestedDefinition: 'too short' }, mockStorage);
      expect(shortDef.ok).toBe(false);
      expect(shortDef.error).toContain('at least 10 characters');

      const noRationale = submitGlossarySuggestion(
        {
          term: 'Test Term',
          suggestedDefinition: 'A comprehensive valid explanation that is long enough.',
          rationale: 'abc',
        },
        mockStorage
      );
      expect(noRationale.ok).toBe(false);
      expect(noRationale.error).toContain('reason or source reference');
    });

    it('successfully records suggestion in storage queue and does NOT mutate published definitions', () => {
      const originalAffidavitMeaning = CIVIC_GLOSSARY.find((g) => g.id === 'affidavit').simpleMeaning;

      const submission = submitGlossarySuggestion(
        {
          term: 'Affidavit',
          termId: 'affidavit',
          suggestedDefinition: 'Proposed user definition that should be reviewed by moderators.',
          rationale: 'Official government circular dated 2026.',
          userContact: 'citizen@example.gov',
        },
        mockStorage
      );

      expect(submission.ok).toBe(true);
      expect(submission.suggestionId).toBeDefined();

      const saved = getGlossarySuggestions(mockStorage);
      expect(saved.length).toBe(1);
      expect(saved[0].term).toBe('Affidavit');
      expect(saved[0].status).toBe('pending_editorial_review');

      const currentAffidavit = CIVIC_GLOSSARY.find((g) => g.id === 'affidavit');
      expect(currentAffidavit.simpleMeaning).toBe(originalAffidavitMeaning);
    });

    it('clears suggestions correctly', () => {
      submitGlossarySuggestion(
        {
          term: 'Test Term',
          suggestedDefinition: 'Valid explanation meeting length requirements.',
          rationale: 'Valid official source reference.',
        },
        mockStorage
      );

      expect(getGlossarySuggestions(mockStorage).length).toBe(1);
      clearGlossarySuggestions(mockStorage);
      expect(getGlossarySuggestions(mockStorage).length).toBe(0);
    });
  });
});
