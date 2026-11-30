import { describe, it, expect } from 'vitest';
import { localLanguageVoiceNavigationService, INTENT_ACTIONS } from './localLanguageVoiceNavigationService';

describe('LocalLanguageVoiceNavigationService', () => {
  it('correctly parses Hindi voice intent for tracking application status', () => {
    const result = localLanguageVoiceNavigationService.resolveVoiceIntent('कृपया मेरे आवेदन का स्टेटस चेक करें', 'hi');
    expect(result.action).toBe(INTENT_ACTIONS.CHECK_STATUS);
    expect(result.confidence).toBeGreaterThan(0.8);
    expect(result.guidancePrompt).toContain('आवेदन की स्थिति की जांच');
  });

  it('correctly identifies Tamil navigation intent for going back', () => {
    const result = localLanguageVoiceNavigationService.resolveVoiceIntent('பின்னால் செல்லவும்', 'ta');
    expect(result.action).toBe(INTENT_ACTIONS.GO_BACK);
    expect(result.guidancePrompt).toContain('முந்தைய படிக்குத் திரும்புகிறது');
  });

  it('handles unknown speech inputs gracefully with fallback', () => {
    const result = localLanguageVoiceNavigationService.resolveVoiceIntent('कल बारिश होगी क्या');
    expect(result.action).toBe(INTENT_ACTIONS.UNKNOWN);
    expect(result.guidancePrompt).toContain('Sorry, I did not catch that civic action');
  });
});
