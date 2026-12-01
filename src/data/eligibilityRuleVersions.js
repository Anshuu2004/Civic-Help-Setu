/**
 * Rule versions for the schemes the eligibility wizard checks (#1912).
 *
 * The rules themselves live in SCHEME_EVALUATION_RULES (services/assessmentStorage.js)
 * and SCHEME_CRITERIA (services/eligibilityCriteria.js). When either changes for a
 * scheme, bump `current`, add a history line and update `criteria`, so explanation
 * records kept earlier show they were made under older rules.
 * eligibilityExplanationTrailService.test.js fails if `criteria` drifts from SCHEME_CRITERIA.
 *
 * `inputs` is every wizard answer the scheme's rules read. Only those answers go into an
 * explanation record for that scheme. `catalogueId` points at the services.js entry whose
 * officialSources are shown next to the result (null when the catalogue has no entry).
 */
export const ELIGIBILITY_RULE_VERSIONS = {
  'pm-kisan': {
    current: '1',
    catalogueId: 'pm-kisan',
    inputs: ['employment', 'ownsAgriculturalLand', 'annualIncome', 'hasAadhaar'],
    criteria: ['landholding', 'income', 'aadhaar-ekyc', 'land-records'],
    history: [{ version: '1', date: '2026-12-01', note: 'Rules as listed in the checker when versioning started.' }],
  },
  'ration-card': {
    current: '1',
    catalogueId: 'ration-card',
    inputs: ['annualIncome', 'hasIncomeCertificate'],
    criteria: ['income', 'income-certificate', 'household-bracket'],
    history: [{ version: '1', date: '2026-12-01', note: 'Rules as listed in the checker when versioning started.' }],
  },
  'scholarship-post-matric': {
    current: '1',
    catalogueId: null,
    inputs: ['isStudent', 'annualIncome', 'category'],
    criteria: ['enrolled', 'income', 'category', 'marks', 'enrolment-records'],
    history: [{ version: '1', date: '2026-12-01', note: 'Rules as listed in the checker when versioning started.' }],
  },
  'driving-license': {
    current: '1',
    catalogueId: 'driving-license',
    inputs: ['age', 'hasLearnerLicense'],
    criteria: ['age', 'learner-licence', 'documents'],
    history: [{ version: '1', date: '2026-12-01', note: 'Rules as listed in the checker when versioning started.' }],
  },
  'udyam-registration': {
    current: '1',
    catalogueId: 'udyam-registration',
    inputs: ['hasAadhaar', 'hasPan', 'employment'],
    criteria: ['aadhaar', 'pan', 'enterprise'],
    history: [{ version: '1', date: '2026-12-01', note: 'Rules as listed in the checker when versioning started.' }],
  },
  passport: {
    current: '1',
    catalogueId: 'passport',
    inputs: ['hasAadhaar', 'age'],
    criteria: ['address-proof', 'citizenship', 'dob-proof'],
    history: [{ version: '1', date: '2026-12-01', note: 'Rules as listed in the checker when versioning started.' }],
  },
};

/**
 * How each wizard answer is kept in a record. `value` keeps the choice (a yes/no or an
 * occupation from a fixed list). `answered` keeps only whether it was filled in: exact age,
 * exact income and social category are never stored, the criterion outcome already says
 * whether the limit was met.
 */
export const TRAIL_INPUTS = {
  age: { label: 'Age', keep: 'answered' },
  annualIncome: { label: 'Annual family income', keep: 'answered' },
  category: { label: 'Social category', keep: 'answered' },
  employment: { label: 'Occupation', keep: 'value' },
  isStudent: { label: 'Currently enrolled student', keep: 'value' },
  ownsAgriculturalLand: { label: 'Owns agricultural land', keep: 'value' },
  hasAadhaar: { label: 'Has Aadhaar with mobile linked', keep: 'value' },
  hasPan: { label: 'Has PAN card', keep: 'value' },
  hasLearnerLicense: { label: 'Learner licence held 30+ days', keep: 'value' },
  hasIncomeCertificate: { label: 'Has income certificate', keep: 'value' },
};
