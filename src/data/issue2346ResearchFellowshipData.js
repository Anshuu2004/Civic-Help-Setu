/**
 * @file issue2346ResearchFellowshipData.js
 * @description Versioned, source-grounded records for national research fellowships (#2346).
 *
 * Every fact is a field-level record { value, sourceUrl, publishedOn, lastVerifiedOn }. Facts were read from the official
 * pages named in sourceUrl on 2026-12-05. `publishedOn: null` means the page shows no publication or update date; that is
 * recorded as-is and never guessed. Anything not read from an official page is simply absent (not invented).
 * Records are `pending_review`: a maintainer must approve them before an application window can be shown as open.
 */

export const RESEARCH_FELLOWSHIP_RECORDS = [
  {
    id: 'icssr-doctoral-fellowship',
    name: 'ICSSR Doctoral Fellowship',
    kind: 'fellowship',
    administeringBody: 'Indian Council of Social Science Research (ICSSR)',
    studyLevels: ['doctoral'],
    streams: ['social-science'],
    academicYear: '2025-26',
    sourceUrl: 'https://icssr.org/doctoral-fellowship',
    publishedOn: null,
    lastVerifiedOn: '2026-12-05',
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      status: 'not_announced',
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      note: 'The page states no application dates. The ICSSR fellowships page says it invites applications once a year, around April-June; that is a general statement, not a notice.',
    },
    facts: {
      ageLimit: {
        value: 'Not more than 40 years of age on the last date of application; 5-year relaxation for SC/ST/OBC-(NCL) and PwD candidates.',
        sourceUrl: 'https://icssr.org/doctoral-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      qualification: {
        value: 'Minimum of 55% marks in Post-Graduation in a social science discipline; 5% relaxation for reserved-category and PwD candidates.',
        sourceUrl: 'https://icssr.org/doctoral-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      duration: {
        value: 'Full-Term: two years in total. Short-Term: up to six months, or until PhD thesis submission if earlier.',
        sourceUrl: 'https://icssr.org/doctoral-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      benefit: {
        value: 'Page text: "Rs 20,000 per month plus Rs 20,000 contingency grant per annum". The same page also describes the contingency grant as "a consolidated grant of Rs 62500/". The two statements are not reconciled here; confirm in the current ICSSR guidelines.',
        sourceUrl: 'https://icssr.org/doctoral-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      howToApply: {
        value: 'Online application in the prescribed format on the ICSSR website, with scanned annexures uploaded (including the Post-Graduation mark sheet).',
        sourceUrl: 'https://icssr.org/doctoral-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
    },
    history: [{ version: 1, at: '2026-12-05', summary: 'Initial record from the ICSSR doctoral fellowship page.' }],
  },
  {
    id: 'ugc-frg-portal-schemes',
    name: 'UGC Fellowship and Research Grants portal schemes',
    kind: 'fellowship',
    administeringBody: 'University Grants Commission (UGC)',
    studyLevels: [],
    streams: [],
    academicYear: '2022-23',
    sourceUrl: 'https://frg.ugc.ac.in/',
    publishedOn: null,
    lastVerifiedOn: '2026-12-05',
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      status: 'closed',
      opensOn: '2022-09-05',
      closesOn: '2022-10-10',
      noticeUrl: 'https://frg.ugc.ac.in/',
      noticeDate: null,
      note: 'The portal shows this start and end date for each listed scheme. No newer window was found on the portal, so no current window is shown.',
    },
    facts: {
      schemesListed: {
        value: 'Savitribai Jyotirao Phule Fellowship for Single Girl Child; Dr. S. Radhakrishnan Post-Doctoral Fellowship; Dr. D. S. Kothari Research Grant for Newly Recruited Faculty Members; Research Grant for In-Service Faculty Members; Fellowship for Superannuated Faculty Members.',
        sourceUrl: 'https://frg.ugc.ac.in/', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      portalOwner: {
        value: 'The portal footer reads "Copyright (c) University Grants Commission" and shows UGC and Ministry of Education logos. It does not name an administering body in words.',
        sourceUrl: 'https://frg.ugc.ac.in/', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
    },
    history: [{ version: 1, at: '2026-12-05', summary: 'Initial record from the UGC FRG portal home page.' }],
  },
  {
    id: 'csir-ugc-net-jrf',
    name: 'Joint CSIR-UGC NET (Junior Research Fellowship eligibility)',
    kind: 'fellowship',
    administeringBody: 'National Testing Agency (NTA) conducts the test',
    studyLevels: [],
    streams: [],
    academicYear: null,
    sourceUrl: 'https://csirnet.nta.ac.in/',
    publishedOn: null,
    lastVerifiedOn: '2026-12-05',
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      status: 'not_announced',
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      note: 'The page lists the Joint CSIR-UGC NET June 2025 cycle. Notice titles show no dates, and no later cycle was found. Application dates for any current cycle are not verified.',
    },
    facts: {
      purpose: {
        value: 'The test determines eligibility of Indian nationals for Junior Research Fellowship (JRF), Assistant Professor and admission to Ph.D.',
        sourceUrl: 'https://csirnet.nta.ac.in/', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      latestCycleListed: {
        value: 'Joint CSIR-UGC NET June 2025 Examination in Computer Based Test (CBT) mode. The page shows "Last Updated: August 25, 2023".',
        sourceUrl: 'https://csirnet.nta.ac.in/', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
    },
    history: [{ version: 1, at: '2026-12-05', summary: 'Initial record from the NTA CSIR-UGC NET home page.' }],
  },
  {
    id: 'ugc-net-phd-notice-watch',
    name: 'UGC public notice: NET as an entrance test for Ph.D. admission (notice watch)',
    kind: 'fellowship',
    administeringBody: 'University Grants Commission (UGC)',
    studyLevels: ['doctoral'],
    streams: [],
    academicYear: null,
    sourceUrl: 'https://www.ugc.gov.in/',
    publishedOn: '2026-12-04',
    lastVerifiedOn: '2026-12-05',
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      status: 'not_announced',
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      note: 'Listed on the UGC home page dated 04/12/2026. The linked PDF is a scanned image whose text was not read, so its content is NOT summarised here and nothing is inferred from its title.',
    },
    facts: {
      noticeListed: {
        value: 'The UGC home page lists a "Public Notice on National Eligibility Test (NET) as an entrance test for Ph.D. admission" dated 04/12/2026 (link: https://www.ugc.gov.in/pdfnews/8283982_Public-Notice-NET-Entrance-Test-Admission-to-PhD.pdf). Content not read.',
        sourceUrl: 'https://www.ugc.gov.in/', publishedOn: '2026-12-04', lastVerifiedOn: '2026-12-05',
      },
      helpline: {
        value: 'The UGC home page lists the scholarship/fellowship helpline 011-23604505 and netjrf-ugc@gov.in.',
        sourceUrl: 'https://www.ugc.gov.in/', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
    },
    history: [{ version: 1, at: '2026-12-05', summary: 'Initial notice-watch record from the UGC home page.' }],
  },
  {
    id: 'icssr-post-doctoral-fellowship',
    name: 'ICSSR Post-Doctoral Fellowship',
    kind: 'fellowship',
    administeringBody: 'Indian Council of Social Science Research (ICSSR)',
    studyLevels: ['post-doctoral'],
    streams: ['social-science'],
    academicYear: null,
    sourceUrl: 'https://icssr.org/post-doctoral-fellowship',
    publishedOn: null,
    lastVerifiedOn: '2026-12-05',
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      status: 'not_announced',
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      note: 'The page gives no deadline and does not say whether applications are open. Its call link is labelled 2024 with no date; guidelines link is labelled 2026-27.',
    },
    facts: {
      eligibility: {
        value: 'Indian citizen, not more than 45 years of age on the last date of application (five-year relaxation for SC/ST or Persons with Benchmark Disability); must hold a Ph.D. at the time of application.',
        sourceUrl: 'https://icssr.org/post-doctoral-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      duration: {
        value: 'Two years; the page says no extension will be considered.',
        sourceUrl: 'https://icssr.org/post-doctoral-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      benefit: {
        value: 'Page text: fellowship of Rs.31,000 per month and contingency grant of Rs.25,000 per annum, following Ministry of Education directives issued from time to time.',
        sourceUrl: 'https://icssr.org/post-doctoral-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      howToApply: {
        value: 'Applications are invited through an open advertisement on the ICSSR website and social media; applicants log in at app.icssr.org. Selection is by a multi-phase expert-panel evaluation.',
        sourceUrl: 'https://icssr.org/post-doctoral-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
    },
    history: [{ version: 1, at: '2026-12-05', summary: 'Initial record from the official page.' }],
  },
  {
    id: 'icssr-senior-fellowship',
    name: 'ICSSR Senior Fellowship',
    kind: 'fellowship',
    administeringBody: 'Indian Council of Social Science Research (ICSSR)',
    studyLevels: ['post-doctoral'],
    streams: ['social-science'],
    academicYear: null,
    sourceUrl: 'https://icssr.org/senior-fellowship',
    publishedOn: null,
    lastVerifiedOn: '2026-12-05',
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      status: 'not_announced',
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      note: 'The page gives no deadline and does not say whether applications are open. Its call link is labelled 2024 with no date; guidelines link is labelled 2026-27.',
    },
    facts: {
      eligibility: {
        value: 'Indian citizen aged 45 to 70 on the last application date; holds a Ph.D. with outstanding research publications; affiliated with a UGC-recognised university, deemed-to-be university, Institute of National Importance or ICSSR Research Institute; at least 2 years since the final report of any earlier ICSSR post-doctoral fellowship, project or programme; not a defaulter on a previous ICSSR grant and has not previously held this fellowship.',
        sourceUrl: 'https://icssr.org/senior-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      duration: {
        value: 'Two years of full-time research; no extensions.',
        sourceUrl: 'https://icssr.org/senior-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      benefit: {
        value: 'Page text: fellowship of Rs 45,000 per month and contingency grant of Rs 40,000 per year; salary and allowances under the parent institution rules, with ICSSR covering leave salary and pension/CPF/gratuity contributions as per those rules. Special allowances (children education, medical reimbursement, LTC) are not paid by ICSSR.',
        sourceUrl: 'https://icssr.org/senior-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
      howToApply: {
        value: 'Open advertisement on the ICSSR website and social media; log in at app.icssr.org; multi-phase evaluation with expert-panel interaction; a selected scholar must join within one month of the award letter.',
        sourceUrl: 'https://icssr.org/senior-fellowship', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
    },
    history: [{ version: 1, at: '2026-12-05', summary: 'Initial record from the official page.' }],
  },
  {
    id: 'icmr-dhr-hrd-fellowships-pointer',
    name: 'ICMR / DHR human resource development fellowships (pointer only)',
    kind: 'fellowship',
    administeringBody: 'Indian Council of Medical Research (ICMR) / Department of Health Research',
    studyLevels: [],
    streams: [],
    academicYear: null,
    sourceUrl: 'https://www.icmr.gov.in/dhr-human-resource-development-for-health-research-hrd',
    publishedOn: null,
    lastVerifiedOn: '2026-12-05',
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      status: 'not_announced',
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      note: 'No scheme details, eligibility, amounts or dates were read; follow the official link for the current position.',
    },
    facts: {
      pointer: {
        value: 'The ICMR fellowships menu links to this page, which shows "Page Update on: 14/08/2026" and points to https://schemes.dhr.gov.in/hrdinfo for details. The page itself states no eligibility, amounts or dates, so none are recorded here.',
        sourceUrl: 'https://www.icmr.gov.in/dhr-human-resource-development-for-health-research-hrd', publishedOn: null, lastVerifiedOn: '2026-12-05',
      },
    },
    history: [{ version: 1, at: '2026-12-05', summary: 'Initial record from the official page.' }],
  },
];

/** Plain-language meaning of each assistance type, so they are not confused. These are definitions, not scheme facts. */
export const BENEFIT_KIND_GUIDE = Object.freeze({
  scholarship: 'Money for study, usually at school, college or university level, decided by a scheme.',
  fellowship: 'Support for a person doing research, usually at postgraduate, doctoral or post-doctoral level.',
  'fee-concession': 'A reduction or waiver of fees charged by the institution.',
  coaching: 'Funded or free exam preparation classes.',
  stipend: 'A regular payment during a training or research period.',
  reimbursement: 'Money paid back after you have already spent it, against proof.',
  loan: 'Money you must repay; not a grant.',
});
