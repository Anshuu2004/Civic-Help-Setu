import { describe, it, expect } from 'vitest';
import {
  CITATION_STATUS,
  isOfficialCivicDomain,
  validateChatbotAnswerCitations,
} from './civicChatbotCitationValidatorService';

describe('Civic Chatbot Answer Citation Validator (#1895)', () => {
  it('recognizes official .gov.in and .nic.in HTTPS URLs', () => {
    expect(isOfficialCivicDomain('https://nfsa.gov.in/portal')).toBe(true);
    expect(isOfficialCivicDomain('https://parivahan.nic.in')).toBe(true);
    expect(isOfficialCivicDomain('http://nfsa.gov.in')).toBe(false);
    expect(isOfficialCivicDomain('https://random-blog.com')).toBe(false);
  });

  it('validates answers with official citations', () => {
    const res = validateChatbotAnswerCitations({
      text: 'Apply for ration card online.',
      citations: [{ title: 'NFSA Portal', url: 'https://nfsa.gov.in' }],
    });
    expect(res.isValid).toBe(true);
    expect(res.status).toBe(CITATION_STATUS.VERIFIED);
    expect(res.disclaimerRequired).toBe(false);
  });

  it('flags missing or unverified citations', () => {
    const missing = validateChatbotAnswerCitations({ text: 'Apply online.', citations: [] });
    expect(missing.status).toBe(CITATION_STATUS.MISSING_CITATION);
    expect(missing.disclaimerRequired).toBe(true);

    const unverified = validateChatbotAnswerCitations({
      text: 'Apply online.',
      citations: [{ title: 'Blog', url: 'https://example.com' }],
    });
    expect(unverified.status).toBe(CITATION_STATUS.UNVERIFIED_SOURCE);
    expect(unverified.unverifiedUrls).toEqual(['https://example.com']);
  });
});
