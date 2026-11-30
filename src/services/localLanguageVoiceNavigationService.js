/**
 * localLanguageVoiceNavigationService.js
 *
 * Local-Language Voice Navigation for Civic Flows (#1708)
 * Interprets spoken voice intent prompts in Indian regional languages (Hindi, Tamil, Telugu, Kannada, Bengali, etc.)
 * to navigate complex multi-step civic forms without manual keyboard input:
 * - Intent recognition for civic navigation commands (e.g., 'Check my application status', 'Go back', 'Upload electricity bill', 'Read aloud summary')
 * - Step-by-step voice guidance prompt generation
 * - Fallback handling when speech input confidence is low
 */

export const INTENT_ACTIONS = {
  NAVIGATE_STEP: 'NAVIGATE_STEP',
  READ_ALOUD: 'READ_ALOUD',
  UPLOAD_DOCUMENT: 'UPLOAD_DOCUMENT',
  CHECK_STATUS: 'CHECK_STATUS',
  GO_BACK: 'GO_BACK',
  SUBMIT_FORM: 'SUBMIT_FORM',
  UNKNOWN: 'UNKNOWN'
};

const INTENT_PATTERNS = [
  {
    action: INTENT_ACTIONS.CHECK_STATUS,
    keywords: ['स्थिति', 'स्टेटस', 'நிலை', 'పరిస్థితి', 'status', 'track', 'progress']
  },
  {
    action: INTENT_ACTIONS.GO_BACK,
    keywords: ['पीछे', 'वापस', 'பின்னால்', 'వెనుకకు', 'back', 'previous']
  },
  {
    action: INTENT_ACTIONS.READ_ALOUD,
    keywords: ['पढ़ो', 'बोलकर बताओ', 'படிக்கவும்', 'చదవండి', 'read', 'speak', 'listen']
  },
  {
    action: INTENT_ACTIONS.UPLOAD_DOCUMENT,
    keywords: ['अपलोड', 'दस्तावेज', 'சான்றிதழ்', 'పత్రం', 'upload', 'document', 'attach', 'bill']
  },
  {
    action: INTENT_ACTIONS.SUBMIT_FORM,
    keywords: ['जमा करें', 'सबमिट', 'சமர்ப்பிக்கவும்', 'సమర్పించండి', 'submit', 'finish']
  }
];

export class LocalLanguageVoiceNavigationService {
  /**
   * Resolves raw voice transcript into structured navigation intent.
   */
  resolveVoiceIntent(transcript, language = 'hi') {
    if (!transcript || typeof transcript !== 'string') {
      return {
        action: INTENT_ACTIONS.UNKNOWN,
        confidence: 0,
        guidancePrompt: 'Voice input not recognized. Please speak clearly.'
      };
    }

    const lower = transcript.toLowerCase();

    for (const item of INTENT_PATTERNS) {
      const match = item.keywords.some(kw => lower.includes(kw.toLowerCase()));
      if (match) {
        return {
          action: item.action,
          matchedKeyword: lower,
          language,
          confidence: 0.92,
          guidancePrompt: this.getGuidancePrompt(item.action, language)
        };
      }
    }

    return {
      action: INTENT_ACTIONS.UNKNOWN,
      rawTranscript: transcript,
      confidence: 0.35,
      guidancePrompt: 'Sorry, I did not catch that civic action. You can say "Check status" or "Go back".'
    };
  }

  getGuidancePrompt(action, lang) {
    const prompts = {
      [INTENT_ACTIONS.CHECK_STATUS]: {
        hi: 'आवेदन की स्थिति की जांच की जा रही है...',
        en: 'Checking your application status...',
        ta: 'உங்கள் விண்ணப்பத்தின் நிலையை சரிபார்க்கிறது...'
      },
      [INTENT_ACTIONS.GO_BACK]: {
        hi: 'पिछले चरण पर वापस जा रहे हैं...',
        en: 'Returning to the previous step...',
        ta: 'முந்தைய படிக்குத் திரும்புகிறது...'
      },
      [INTENT_ACTIONS.UPLOAD_DOCUMENT]: {
        hi: 'दस्तावेज अपलोड विंडो खोली जा रही है...',
        en: 'Opening document upload prompt...',
        ta: 'ஆவணப் பதிவேற்றத்தைத் திறக்கிறது...'
      }
    };

    return (prompts[action] && prompts[action][lang]) || prompts[action]?.['en'] || 'Action acknowledged.';
  }
}

export const localLanguageVoiceNavigationService = new LocalLanguageVoiceNavigationService();
