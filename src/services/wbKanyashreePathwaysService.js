export const KANYASHREE_PROVENANCE = Object.freeze({
  state: 'West Bengal',
  academicYear: '2026-27',
  lastVerified: '2026-12-06',
  disclaimer:
    'Informational guidance only. Meeting gender or class criteria alone does not guarantee automatic qualification. Civic Help Setu does not submit applications or collect Aadhaar, bank details, passwords, OTPs, or documents.'
});

export const KANYASHREE_TIERS = Object.freeze([
  {
    id: 'k1',
    code: 'K1',
    programType: 'incentive',
    title: 'Kanyashree K1 — Annual Incentive',
    administeringDepartment: 'Department of Women Development and Social Welfare, Government of West Bengal',
    officialSourceUrl: 'https://www.wbkanyashree.gov.in',
    academicYear: '2026-27',
    lastVerified: '2026-12-06',
    ageRule: '13 to 18 years (after turning 13 and before turning 18)',
    educationRule: 'Enrolled in Classes VIII to XII (or equivalent recognized open school, vocational, or sports course)',
    maritalAndIncomeRule: 'Unmarried; permanent resident of West Bengal; annual family income <= ₹1,20,000 (exemptions apply for specially-abled or orphaned students)',
    benefitSummary: '₹1,000 per year (annual incentive)',
    bilingualSummary: {
      en: 'K1 supports unmarried girl students aged 13–18 in Classes VIII–XII to continue schooling.',
      bn: 'K1 ১৩–১৮ বছর বয়সী অবিবাহিত ছাত্রীদের (অষ্টম থেকে দ্বাদশ শ্রেণি) পড়াশোনা চালিয়ে যাওয়ার বার্ষিক সহায়তা।'
    }
  },
  {
    id: 'k2',
    code: 'K2',
    programType: 'one_time_grant',
    title: 'Kanyashree K2 — One-Time Grant',
    administeringDepartment: 'Department of Women Development and Social Welfare, Government of West Bengal',
    officialSourceUrl: 'https://www.wbkanyashree.gov.in',
    academicYear: '2026-27',
    lastVerified: '2026-12-06',
    ageRule: '18 to 19 years (apply after turning 18 and before turning 19)',
    educationRule: 'Continuing regular/recognized education, vocational, or technical training at age 18',
    maritalAndIncomeRule: 'Unmarried at the time of application; permanent resident of West Bengal; annual family income <= ₹1,20,000 (with statutory exemptions)',
    benefitSummary: '₹25,000 one-time grant',
    bilingualSummary: {
      en: 'K2 is a one-time grant for unmarried students aged 18–19 who remain in education or training.',
      bn: 'K2 ১৮–১৯ বছর বয়সী অবিবাহিত ছাত্রীদের জন্য এককালীন ₹২৫,০০০ অনুদান, যারা পড়াশোনা বা প্রশিক্ষণ চালিয়ে যাচ্ছেন।'
    }
  },
  {
    id: 'k3',
    code: 'K3',
    programType: 'higher_education_scholarship',
    title: 'Kanyashree K3 — Postgraduate Continuity (SVMCM Framework)',
    administeringDepartment: 'Department of Higher Education, Government of West Bengal',
    officialSourceUrl: 'https://svmcm.wbhed.gov.in',
    academicYear: '2026-27',
    lastVerified: '2026-12-06',
    ageRule: 'No fixed numeric upper-age cap notified; continuous progression into regular PG study',
    educationRule: 'Completed graduation (with notified minimum marks, e.g., 45% in UG) and enrolled in regular Postgraduate (PG) course in West Bengal',
    maritalAndIncomeRule: 'Permanent resident of West Bengal; subject to Higher Education / SVMCM income and academic norms',
    benefitSummary: '₹2,000/month (Arts/Commerce) or ₹2,500/month (Science)',
    bilingualSummary: {
      en: 'K3 supports regular Postgraduate (PG) continuity through the Higher Education / SVMCM portal.',
      bn: 'K3 পশ্চিমবঙ্গের নিয়মিত স্নাতকোত্তর (PG) পড়াশোনার জন্য উচ্চশিক্ষা / SVMCM পোর্টালের মাধ্যমে মাসিক সহায়তা।'
    }
  }
]);

export const SEPARATE_SUPPORT_CATEGORIES = Object.freeze([
  {
    id: 'scholarships',
    category: 'Scholarships',
    example: 'Swami Vivekananda Merit-cum-Means (SVMCM) / K3',
    officialUrl: 'https://svmcm.wbhed.gov.in',
    note: 'Merit-and-means based higher-education scholarship; separate from K1/K2 school incentives.'
  },
  {
    id: 'incentives',
    category: 'Incentives',
    example: 'Kanyashree K1 (annual) & K2 (one-time grant)',
    officialUrl: 'https://www.wbkanyashree.gov.in',
    note: 'Conditional retention incentives linked to age, unmarried status, and continued enrolment.'
  },
  {
    id: 'fee_concessions',
    category: 'Fee Concessions',
    example: 'Institutional tuition / examination fee waivers',
    officialUrl: 'https://wbhed.gov.in',
    note: 'Administered by respective schools, colleges, or universities; not automatic with Kanyashree.'
  },
  {
    id: 'coaching_programmes',
    category: 'Coaching Programmes',
    example: 'State-notified competitive exam coaching schemes',
    officialUrl: 'https://wb.gov.in',
    note: 'Separate application and eligibility rules; check the administering department notice.'
  },
  {
    id: 'maintenance_assistance',
    category: 'Maintenance Assistance',
    example: 'Hostel / maintenance grants (department-specific)',
    officialUrl: 'https://wb.gov.in',
    note: 'Separate hostel/maintenance support; verify current cycle norms locally.'
  }
]);

export const KANYASHREE_COMMON_ISSUES = Object.freeze([
  {
    id: 'institution_pending',
    issue: 'Application stuck at Institution / Head of Institution verification',
    guidance: 'Contact your school or college nodal teacher/head with your application acknowledgement ID to confirm online forwarding.'
  },
  {
    id: 'age_window_missed',
    issue: 'Transitioning from K1 to K2 near age 18–19',
    guidance: 'K2 applications must be submitted after turning 18 and before turning 19. Check your institution’s academic-year submission window early.'
  },
  {
    id: 'bank_mismatch',
    issue: 'Bank account or name mismatch',
    guidance: 'Ensure your bank account is active and matches your school/institution record. Never share OTPs, PINs, or passwords with anyone.'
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

export function evaluateSourceFreshness(record, { now = new Date(), maxFreshDays = 90 } = {}) {
  if (!record || typeof record.lastVerified !== 'string') {
    return { fresh: false, status: 'missing_date', ageDays: null };
  }
  const verifiedMs = Date.parse(record.lastVerified);
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  if (Number.isNaN(verifiedMs) || Number.isNaN(nowMs)) {
    return { fresh: false, status: 'invalid_date', ageDays: null };
  }
  const ageDays = Math.floor((nowMs - verifiedMs) / 86_400_000);
  const isCycleExpired =
    typeof record.academicYear === 'string' &&
    /^\d{4}-\d{2}$/.test(record.academicYear) &&
    Number(record.academicYear.slice(0, 4)) + 1 < new Date(nowMs).getUTCFullYear();

  if (isCycleExpired) {
    return { fresh: false, status: 'expired_cycle', ageDays };
  }
  return {
    fresh: ageDays <= maxFreshDays,
    status: ageDays <= maxFreshDays ? 'fresh' : 'stale',
    ageDays
  };
}

export function buildPrintableKanyashreeChecklist(tierId = 'k1') {
  const tier = KANYASHREE_TIERS.find((t) => t.id === tierId) || KANYASHREE_TIERS[0];
  return {
    title: `${tier.title} — Preparation Checklist`,
    academicYear: tier.academicYear,
    officialSourceUrl: tier.officialSourceUrl,
    lastVerified: tier.lastVerified,
    items: [
      `Confirm age eligibility: ${tier.ageRule}`,
      `Confirm education enrolment: ${tier.educationRule}`,
      `Confirm residency/marital/income criteria: ${tier.maritalAndIncomeRule}`,
      'Keep your institution acknowledgement/reference number safe (do not share OTPs or passwords).'
    ],
    disclaimer: KANYASHREE_PROVENANCE.disclaimer
  };
}
