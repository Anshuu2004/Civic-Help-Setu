export const FEEDBACK_CATEGORIES = Object.freeze([
  { id: 'outdated_link', label: 'Outdated or broken official link' },
  { id: 'incorrect_hours', label: 'Incorrect office hours or availability' },
  { id: 'unclear_instructions', label: 'Unclear or incomplete instructions' },
  { id: 'incorrect_fee_or_timeline', label: 'Incorrect fee or processing timeline' },
  { id: 'office_address_changed', label: 'Office address or jurisdiction changed' }
]);

export const ALLOWED_CATEGORY_IDS = Object.freeze(
  FEEDBACK_CATEGORIES.map((c) => c.id)
);

export const MAX_RECORD_REF_LENGTH = 120;
export const MAX_NOTE_LENGTH = 300;

export const PRIVACY_NOTICE =
  'Privacy notice: Do not enter identity numbers (Aadhaar, PAN, Voter ID, Passport), phone numbers, email addresses, uploaded documents, or personal case details. Submit only public directory feedback.';

const DISALLOWED_PAYLOAD_KEYS = new Set([
  'name',
  'fullName',
  'email',
  'phone',
  'mobile',
  'userId',
  'actorId',
  'caseId',
  'caseNumber',
  'applicationNumber',
  'aadhaar',
  'pan',
  'documents',
  'attachments'
]);

const SENSITIVE_PATTERNS = [
  {
    id: 'aadhaar_like',
    regex: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/,
    warning: 'Possible 12-digit identity/Aadhaar number detected. Remove personal ID numbers before submitting.'
  },
  {
    id: 'pan_like',
    regex: /\b[A-Z]{5}\d{4}[A-Z]\b/i,
    warning: 'Possible PAN number detected. Remove personal tax/identity numbers.'
  },
  {
    id: 'email_like',
    regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
    warning: 'Email address detected. Do not include personal contact details.'
  },
  {
    id: 'phone_like',
    regex: /\b(?:\+91[\s-]?)?[6-9]\d{9}\b/,
    warning: 'Possible 10-digit phone number detected. Do not include personal contact numbers.'
  },
  {
    id: 'case_or_doc_keyword',
    regex: /\b(?:aadhaar|pan\s*card|passport|voter\s*id|ration\s*card\s*no|case\s*(?:id|no|number)|application\s*(?:id|no|number)|otp)\b/i,
    warning: 'Possible reference to a personal identity document or case number detected. Keep feedback strictly about public directory info.'
  }
];

export function detectAccidentalSensitiveData(text) {
  const value = typeof text === 'string' ? text : '';
  if (!value.trim()) {
    return { hasSensitiveData: false, warnings: [] };
  }
  const warnings = [];
  for (const rule of SENSITIVE_PATTERNS) {
    if (rule.regex.test(value)) {
      warnings.push(rule.warning);
    }
  }
  return {
    hasSensitiveData: warnings.length > 0,
    warnings
  };
}

export function validateServiceFeedbackPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      errorCode: 'invalid_payload',
      message: 'Feedback payload must be a JSON object.'
    };
  }

  for (const key of Object.keys(payload)) {
    if (DISALLOWED_PAYLOAD_KEYS.has(key)) {
      return {
        ok: false,
        errorCode: 'personal_field_rejected',
        message: `Personal or case-specific field "${key}" is not accepted.`
      };
    }
  }

  const category = typeof payload.category === 'string' ? payload.category.trim() : '';
  if (!ALLOWED_CATEGORY_IDS.includes(category)) {
    return {
      ok: false,
      errorCode: 'invalid_category',
      message: 'Select a valid feedback category.'
    };
  }

  const publicRecordRef =
    typeof payload.publicRecordRef === 'string' ? payload.publicRecordRef.trim() : '';
  if (!publicRecordRef) {
    return {
      ok: false,
      errorCode: 'missing_record_ref',
      message: 'Public record reference (service ID or title) is required.'
    };
  }
  if (publicRecordRef.length > MAX_RECORD_REF_LENGTH) {
    return {
      ok: false,
      errorCode: 'record_ref_too_long',
      message: `Public record reference must be ${MAX_RECORD_REF_LENGTH} characters or fewer.`
    };
  }

  const note = typeof payload.note === 'string' ? payload.note.trim() : '';
  if (note.length > MAX_NOTE_LENGTH) {
    return {
      ok: false,
      errorCode: 'note_too_long',
      message: `Optional note must be ${MAX_NOTE_LENGTH} characters or fewer.`
    };
  }

  const refCheck = detectAccidentalSensitiveData(publicRecordRef);
  const noteCheck = detectAccidentalSensitiveData(note);
  const warnings = [...new Set([...refCheck.warnings, ...noteCheck.warnings])];

  if (warnings.length > 0) {
    return {
      ok: false,
      errorCode: 'sensitive_data_detected',
      warnings,
      message: warnings[0]
    };
  }

  return {
    ok: true,
    sanitizedPayload: {
      category,
      publicRecordRef,
      note
    }
  };
}
