export const BIHAR_PROTSAHAN_PROVENANCE = Object.freeze({
  state: 'Bihar',
  schemeName: 'Mukhyamantri Kanya Utthan Yojana — Mukhyamantri Balika (Madhyamik +2) Protsahan Yojana',
  administeringDepartment: 'Education Department, Government of Bihar',
  officialSourceUrl: 'https://medhasoft.bihar.gov.in',
  academicYear: '2026-27',
  lastVerified: '2026-12-06',
  disclaimer:
    'Informational guidance only. Civic Help Setu does not submit applications, verify board results directly, or collect Aadhaar, bank details, passwords, OTPs, or documents.'
});

export const BIHAR_PROTSAHAN_CYCLES = Object.freeze([
  {
    academicYear: '2026-27',
    status: 'active',
    label: 'Current Cycle (2026-27)',
    officialSourceUrl: 'https://medhasoft.bihar.gov.in',
    lastVerified: '2026-12-06',
    note: 'Check the active +2 passing-year link on medhasoft.bihar.gov.in for current-cycle registration dates.'
  },
  {
    academicYear: '2025-26',
    status: 'historical',
    label: 'Historical / Expired Cycle (2025-26)',
    officialSourceUrl: 'https://medhasoft.bihar.gov.in',
    lastVerified: '2026-12-06',
    note: 'Marked historical; only payment-status tracking or department-notified grievance links apply if previously submitted.'
  },
  {
    academicYear: '2024-25',
    status: 'historical',
    label: 'Historical / Expired Cycle (2024-25)',
    officialSourceUrl: 'https://medhasoft.bihar.gov.in',
    lastVerified: '2026-12-06',
    note: 'Expired application cycle kept for historical reference only.'
  }
]);

export const BIHAR_ELIGIBILITY_AND_VERIFICATION = Object.freeze({
  eligibilitySummary: {
    en: 'Unmarried girl students who are permanent residents of Bihar and have passed the Bihar Intermediate (+2) examination from a recognized board/institution.',
    hi: 'बिहार की स्थायी निवासी अविवाहित छात्राएँ जिन्होंने मान्यता प्राप्त बोर्ड/संस्थान से इंटरमीडिएट (+2) परीक्षा उत्तीर्ण की हो।'
  },
  boardVerificationSteps: [
    'Open the official MedhaSoft portal (https://medhasoft.bihar.gov.in) directly in your browser.',
    'Select the active "Mukhyamantri Kanya Utthan Yojana : Mukhyamantri Balika Protsahan Yojana (Madhyamik +2)" link for your passing year.',
    'Use the official "Student Click Here to Apply" or "Check Application Status" route using your BSEB Registration Number and marksheet details on the government portal itself.',
    'Never enter your Registration Number, Aadhaar, bank account, or OTP on third-party or unofficial websites.'
  ],
  paymentStatusRoute:
    'Track application verification and DBT payment status solely on https://medhasoft.bihar.gov.in under "Reports / Application Status".'
});

export const SEPARATE_BIHAR_SUPPORT_CATEGORIES = Object.freeze([
  {
    id: 'incentives',
    category: 'Incentives',
    example: 'Mukhyamantri Balika (Intermediate +2) Protsahan Yojana',
    officialUrl: 'https://medhasoft.bihar.gov.in',
    note: 'One-time state incentive for passing +2; administered via MedhaSoft.'
  },
  {
    id: 'scholarships',
    category: 'Scholarships',
    example: 'Bihar Post-Matric Scholarship (PMS)',
    officialUrl: 'https://pmsonline.bihar.gov.in',
    note: 'Separate post-matric scholarship for continuing higher education; distinct eligibility and portal.'
  },
  {
    id: 'fee_concessions',
    category: 'Fee Concessions',
    example: 'College / University tuition waivers',
    officialUrl: 'https://state.bihar.gov.in/educationbihar',
    note: 'Institution-level fee waivers; not automatically granted by MedhaSoft.'
  },
  {
    id: 'coaching_programmes',
    category: 'Coaching Programmes',
    example: 'State competitive-exam coaching schemes',
    officialUrl: 'https://state.bihar.gov.in',
    note: 'Separate department-notified coaching programmes.'
  },
  {
    id: 'maintenance_assistance',
    category: 'Maintenance Assistance',
    example: 'Hostel / maintenance allowances',
    officialUrl: 'https://state.bihar.gov.in',
    note: 'Separate welfare/hostel maintenance support; verify current cycle rules.'
  }
]);

export const BIHAR_COMMON_MISMATCH_ISSUES = Object.freeze([
  {
    id: 'name_mismatch',
    issue: 'Student name or father’s name mismatch with BSEB +2 marksheet',
    guidance: 'Ensure your bank account and portal entry match your BSEB Intermediate marksheet spelling before final submission.'
  },
  {
    id: 'dbt_seeding',
    issue: 'Bank account not seeded for DBT / NPCI',
    guidance: 'Confirm with your bank branch that your own (single-holder) bank account is active and DBT-enabled. Never share OTPs or PINs.'
  },
  {
    id: 'payment_pending',
    issue: 'Status shows "Verified" or "In Process" for payment',
    guidance: 'Check the official MedhaSoft status page for district/department remarks or use the official portal grievance/helpdesk link.'
  }
]);

const PROHIBITED_PII_RE = [
  /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/,
  /\b[A-Z]{5}\d{4}[A-Z]\b/i,
  /\b(?:aadhaar|otp|password|ifsc|bank\s*account)\b/i
];

export function hasProhibitedStudentPii(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  return PROHIBITED_PII_RE.some((re) => re.test(text));
}

export function evaluateCycleFreshness(cycle, { now = new Date(), maxFreshDays = 90 } = {}) {
  if (!cycle || typeof cycle.lastVerified !== 'string') {
    return { fresh: false, status: 'missing_date', ageDays: null };
  }
  if (cycle.status === 'historical') {
    return { fresh: false, status: 'expired_cycle', ageDays: null };
  }
  const verifiedMs = Date.parse(cycle.lastVerified);
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  if (Number.isNaN(verifiedMs) || Number.isNaN(nowMs)) {
    return { fresh: false, status: 'invalid_date', ageDays: null };
  }
  const ageDays = Math.floor((nowMs - verifiedMs) / 86_400_000);
  return {
    fresh: ageDays <= maxFreshDays,
    status: ageDays <= maxFreshDays ? 'fresh' : 'stale',
    ageDays
  };
}

export function buildPrintableHindiChecklist(language = 'hi') {
  const isHi = language === 'hi';
  return {
    title: isHi
      ? 'मुख्यमंत्री बालिका (इंटरमीडिएट +2) प्रोत्साहन — तैयारी चेकलिस्ट'
      : 'Mukhyamantri Balika (+2) Protsahan — Preparation Checklist',
    officialSourceUrl: BIHAR_PROTSAHAN_PROVENANCE.officialSourceUrl,
    lastVerified: BIHAR_PROTSAHAN_PROVENANCE.lastVerified,
    items: isHi
      ? [
          'सुनिश्चित करें कि आप बिहार की स्थायी निवासी और अविवाहित छात्रा हैं।',
          'BSEB इंटरमीडिएट (+2) अंकपत्र के अनुसार अपना नाम और पंजीकरण विवरण मिलाएँ।',
          'केवल आधिकारिक पोर्टल https://medhasoft.bihar.gov.in पर ही आवेदन और भुगतान स्थिति देखें।',
          'किसी को भी अपना OTP, पासवर्ड, आधार या बैंक पिन साझा न करें।'
        ]
      : [
          'Confirm permanent residency in Bihar and unmarried status as notified.',
          'Match your name and registration details against your BSEB +2 marksheet.',
          'Apply and track payment status only on https://medhasoft.bihar.gov.in.',
          'Never share OTPs, passwords, Aadhaar, or bank PINs.'
        ],
    disclaimer: BIHAR_PROTSAHAN_PROVENANCE.disclaimer
  };
}
