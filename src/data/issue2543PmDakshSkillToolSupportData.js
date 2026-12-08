/**
 * @file issue2543PmDakshSkillToolSupportData.js
 * @description What PM-DAKSH gives to trained beneficiaries, what it does not, and what links to tools or equipment (#2543).
 *
 * Question asked by the issue: do PM-DAKSH or linked programmes give tools, kits or placement-linked equipment? Finding from the
 * official documents read: PM-DAKSH is a skilling scheme. The documents describe free training, a stipend or wage compensation,
 * certification, placement help and guidance for self-employment. None of them describes a tool, kit or equipment entitlement.
 * This is recorded as `toolKitEntitlement: 'not_found_in_sources_read'`, which means "not found", not "confirmed absent". The
 * newest source read (PIB, 17 Dec 2025) says PM-DAKSH is to be merged with PMKVY from 2024-25.
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * PIB documents only (a factsheet of 7 Apr 2022, a backgrounder of 8 Aug 2024 and Parliament replies of 2023, 2025 and 2026).
 * `quote` is a short verbatim phrase (25 words or fewer) machine-checked against the fetched text. All records are `pending_review`.
 *
 * NOT READ, and why: the PM-DAKSH portal pmdaksh.dosje.gov.in (connection refused from the fetching machine on 2026-12-07), the
 * Ministry scheme page and the 2024-25 guidelines PDF on socialjustice.gov.in (HTTP 503 on 2026-12-07), and the NSFDC and NBCFDC
 * pages. Stipend and wage-compensation amounts below come from 2022 and 2023 documents; later guidelines may have changed them and
 * could not be checked, so they are labelled historical and are never shown as current.
 */

export const VERIFIED = '2026-12-07';

export const URLS = Object.freeze({
  factsheet2022: 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2022/apr/doc20224737901.pdf',
  backgrounder2024: 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2024/aug/doc202488369501.pdf',
  pq2023: 'https://pib.gov.in/PressReleasePage.aspx?PRID=1954579',
  pq2025: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2110151&reg=3&lang=1',
  pq2025Dec: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2205283&reg=3&lang=1',
  pq2026Feb: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2223175',
  pq2026Mar: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2238229&reg=3&lang=1',
});

export const BENEFIT_TYPES = Object.freeze({
  service: 'Free training, certification, placement help or guidance rather than money or goods.',
  'stipend-or-wage-compensation': 'A small payment to a trainee for attending training, or for wages lost while training. It is not a grant for starting a business.',
  loan: 'Money you must repay. Corporation loans may be offered after training; they are not part of the training itself.',
  'no-asset-entitlement-found': 'No tool, kit or equipment entitlement was found in the official documents read. It is not confirmed that none exists.',
});

export const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const printed = (posted) => `Printed on the page: "Posted On: ${posted} by PIB Delhi".`;
const pibPage = (url, posted, iso) => (value, locator, quote) => fact(value, url, iso, printed(posted), locator, quote);
const factsheet = (value, locator, quote) => fact(value, URLS.factsheet2022, '2022-04-07', 'Printed under the title: "April 07, 2022" (PIB factsheet, PM-DAKSH Yojana).', locator, quote);
const backgrounder = (value, locator, quote) => fact(value, URLS.backgrounder2024, '2024-08-08', 'Printed under the title: "8th August 2024" (PIB research unit document).', locator, quote);
const pq2023 = pibPage(URLS.pq2023, '04 SEP 2023 2:20PM', '2023-09-04');
const pq2025 = pibPage(URLS.pq2025, '11 MAR 2025 12:58PM', '2025-03-11');
const pq2025Dec = pibPage(URLS.pq2025Dec, '17 DEC 2025 4:40PM', '2025-12-17');
const pq2026Feb = pibPage(URLS.pq2026Feb, '04 FEB 2026 4:42PM', '2026-02-04');
const pq2026Mar = pibPage(URLS.pq2026Mar, '11 MAR 2026 4:13PM', '2026-03-11');

export const SAFETY_WARNINGS = Object.freeze([
  'PM-DAKSH is a skill-training scheme. No official document read says it gives tools, kits or equipment. Do not pay anyone who promises a PM-DAKSH tool kit.',
  'Training under the scheme is free of cost to the trainee. Do not pay an agent or institute to "get you selected".',
  'Stipend and wage-compensation amounts here are from 2022 and 2023 documents and may have changed. Do not rely on them as today\'s rates.',
  'The newest source read says PM-DAKSH is to be merged with PMKVY from 2024-25. Do not treat it as a separate open scheme; ask the NSFDC, NBCFDC or NSKFDC office or a PMKVY centre.',
  'Do not share OTPs, passwords or bank PINs. This service does not collect Aadhaar, bank details, OTPs or original documents.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: URLS.factsheet2022, purpose: 'PIB factsheet of 7 Apr 2022: objective, features, eligibility, training types, portal.', readOn20261207: true },
  { url: URLS.pq2025Dec, purpose: 'PIB Parliament reply of 17 Dec 2025: implementation through corporations and the merger with PMKVY.', readOn20261207: true },
  { url: 'https://pmdaksh.dosje.gov.in/', purpose: 'PM-DAKSH portal named in PIB documents. Connection was refused from the fetching machine on 2026-12-07, so it was NOT read and is not given as an application link.', readOn20261207: false },
  { url: 'https://socialjustice.gov.in/schemes/100', purpose: 'Ministry scheme page. Returned HTTP 503 on 2026-12-07, so it was NOT read.', readOn20261207: false },
]);

const related = [
  { directory: '#2546', id: 'nskfdc', note: 'NSKFDC loan and support guide for safai karamcharis is in the #2546 records; not repeated.' },
  { directory: '#2490', note: 'PM Vishwakarma toolkit e-voucher is a different scheme with a confirmed Rs 15,000 in-kind toolkit; it is not part of PM-DAKSH.' },
];

const programme = {
  period: '2021-22 to 2025-26 per the PIB factsheet of 7 Apr 2022; PIB of 17 Dec 2025 says merge with PMKVY from 2024-25',
  periodEndsOn: '2026-03-31',
  continuation: null,
};

const periodFact = () => factsheet(
  'The factsheet gives the target period as 2021-22 to 2025-26 with an outlay of Rs 450.25 crore. No source read extends the scheme beyond 2025-26.',
  'Section "Target and Budget Allocation"',
  'during the next five years (2021-22 to 2025-26)',
);

const common = {
  scheme: 'PM-DAKSH (Pradhan Mantri Dakshta Aur Kushalta Sampann Hitgrahi) Yojana',
  regions: ['central'],
  administeringBody: 'Ministry of Social Justice and Empowerment, through NSFDC, NBCFDC and NSKFDC and empanelled training institutes',
  geographicCoverage: 'Nationwide; a Central Sector Scheme with no State role in implementation',
  programme,
  reviewStatus: 'pending_review',
  version: 1,
  related,
};

export const PM_DAKSH_RECORDS = [
  {
    ...common,
    id: 'pmdaksh-status-and-merger',
    name: 'PM-DAKSH: scheme period and the merger with PMKVY',
    focus: 'status',
    benefitType: 'service',
    audiences: ['sc', 'obc', 'ebc', 'dnt', 'safai-karamchari', 'waste-picker'],
    application: {
      route: 'empanelled_training_institute_unconfirmed',
      selfRegistration: 'portal_not_read',
      note: 'The 2022 factsheet says the PM-DAKSH portal offered online registration for free training programmes. The portal could not be opened on 2026-12-07 and the newest source says the scheme is to merge with PMKVY, so no current application route is confirmed. Application status: not announced.',
    },
    toolKitEntitlement: 'not_found_in_sources_read',
    facts: {
      period: periodFact(),
      centralSector: pq2025(
        'It is a Central Sector Scheme and States have no role in its implementation. Funds are not allocated or paid State-wise.',
        'Reply text before the state-wise table',
        'Since PM-DAKSH Scheme is a Central Sector Scheme, States have no role in its implementation.',
      ),
      mergerWithPmkvy: pq2025Dec(
        'The Ministry told Parliament on 17 Dec 2025 that, for 2024-25 and onwards, it has been decided to merge PM-DAKSH with the Pradhan Mantri Kaushal Vikas Yojana of the Skill Ministry. The terms of the merger and what it means for trainees were not read.',
        'Reply paragraph on training slots',
        'For 2024-25 and onwards, it has been decided to merge the PM-DAKSH Scheme with',
      ),
      empanelledInstitutes: pq2025Dec(
        'Training is delivered through the empanelled training institutes of PMKVY. NSFDC, NBCFDC and NSKFDC implement it. Slots were sanctioned from institute proposals against yearly targets.',
        'Reply opening paragraphs',
        'The training slots were sanctioned based on the allocated targets for the specific year and the proposals received',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB documents of 2022 to 2025.' }],
  },
  {
    ...common,
    id: 'pmdaksh-target-groups-and-eligibility',
    name: 'PM-DAKSH: who the training was for (as printed in 2022 to 2024 documents)',
    focus: 'eligibility',
    benefitType: 'service',
    audiences: ['sc', 'obc', 'ebc', 'dnt', 'transgender', 'safai-karamchari', 'waste-picker'],
    application: {
      route: 'empanelled_training_institute_unconfirmed',
      selfRegistration: 'portal_not_read',
      note: 'Eligibility below is from 2022 and 2024 documents. The current guidelines could not be read, so it is historical and unconfirmed for any present batch. Application status: not announced.',
    },
    toolKitEntitlement: 'not_found_in_sources_read',
    facts: {
      period: periodFact(),
      ageAndCategories: factsheet(
        'Candidates aged 18 to 45 years from these categories could apply: Scheduled Castes; OBCs with annual family income below Rs 3 lakh; EBCs with income below Rs 1 lakh; De-notified, Nomadic and Semi-Nomadic Tribes; the transgender community; and safai karamcharis including waste pickers and their dependents.',
        'Section "Eligibility"',
        'Candidates of age group 18-45 years belonging to any of the following categories can apply for the training programme',
      ),
      incomeLimit: backgrounder(
        'No income limit applies to SC, DNT and safai mitra candidates including waste pickers; OBC candidates need family income below Rs 3 lakh and EBC below Rs 1 lakh. The age range is 18 to 45.',
        'Paragraph on eligibility',
        'there is no income limit for the candidates belonging to SC/DNT/Safai Mitras including Waste Pickers',
      ),
      targetPersons: factsheet(
        'The 2022 factsheet targeted about 2.71 lakh persons over 2021-22 to 2025-26 from three groups: artisans, women and youth from the target groups.',
        'Section "Objective of PM-DAKSH"',
        'around 2.71 lakh persons',
      ),
      artisansUpskilling: factsheet(
        'Up-skilling and re-skilling is largely meant for rural artisans, domestic workers and sanitation workers in vocations such as pottery, weaving and carpentry.',
        'Section "Types of Skilling Programmes", item A',
        'largely intended for rural artisans, domestic workers, sanitation workers',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PIB factsheet of 2022 and the PIB document of 2024.' }],
  },
  {
    ...common,
    id: 'pmdaksh-training-stipend-and-placement',
    name: 'PM-DAKSH: what trainees received (free training, stipend, wage compensation, placement), historical amounts',
    focus: 'benefits',
    benefitType: 'stipend-or-wage-compensation',
    audiences: ['sc', 'obc', 'ebc', 'dnt', 'safai-karamchari', 'waste-picker'],
    application: {
      route: 'empanelled_training_institute_unconfirmed',
      selfRegistration: 'portal_not_read',
      note: 'These benefits go to trainees who attend an approved course; there is no separate application for them in the sources read. Amounts are from 2022 and 2023 documents and are historical. Application status: not announced.',
    },
    toolKitEntitlement: 'not_found_in_sources_read',
    facts: {
      period: periodFact(),
      freeTraining: factsheet(
        'Training is free of cost to the trainee through 100% government grants.',
        'Section "Key Features of the Scheme"',
        'Free of cost training for the trainees through 100% grants by the Government.',
      ),
      stipend2023: pq2023(
        'In 2023 the reply gave a stipend of Rs 1,500 a month to SC and safai karamchari trainees and Rs 1,000 a month to OBC, EBC and DNT trainees for non-residential short-term and long-term courses. Historical; not confirmed as current.',
        'Reply paragraph on cost of training',
        'The stipend under this scheme of Rs.1,500/- per month to SCs and Safai Karamcharis',
      ),
      attendance2022: factsheet(
        'The 2022 factsheet ties the stipend of Rs 1,000 to Rs 1,500 a month to 80% or more attendance. Historical.',
        'Section "Key Features of the Scheme"',
        'for trainees having 80% and above attendance in short term and long-term training',
      ),
      wageCompensation2023: pq2023(
        'In 2023 the reply gave wage compensation of Rs 2,500 per candidate for SC, OBC, EBC and DNT up-skilling or re-skilling, and Rs 500 for safai karamcharis in up-skilling. Historical.',
        'Reply paragraph on cost of training',
        'Wage compensation Rs.500/- per candidate is given to Safai Karamcharis candidates for Upskilling programme.',
      ),
      certificationPlacement: factsheet(
        'Trained candidates were to be given certification after assessment and placement after certification.',
        'Section "Key Features of the Scheme"',
        'Trained candidates to be provided placement after assessment and certification.',
      ),
      placementAndGuidance: pq2026Mar(
        'The Skill Ministry told Parliament on 11 Mar 2026 that trainees are helped with placement in wage employment and those opting for self-employment get guidance to set up their own ventures. Guidance is not money or equipment.',
        'Reply paragraph on NSQF-compliant programmes',
        'necessary guidance is provided for setting up their own ventures',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB documents of 2022, 2023 and 2026.' }],
  },
  {
    ...common,
    id: 'pmdaksh-tools-kits-boundary',
    name: 'PM-DAKSH: tools, kits and equipment (none found) and what links to livelihood finance',
    focus: 'tools_boundary',
    benefitType: 'no-asset-entitlement-found',
    audiences: ['sc', 'obc', 'ebc', 'dnt', 'safai-karamchari', 'waste-picker'],
    application: {
      route: 'not_applicable',
      selfRegistration: 'not_applicable',
      note: 'There is no tool or kit to apply for under PM-DAKSH in the sources read. For business finance after training, see the corporation loan route; for a confirmed in-kind toolkit see PM Vishwakarma (different scheme and trades). Application status: not announced.',
    },
    toolKitEntitlement: 'not_found_in_sources_read',
    facts: {
      period: periodFact(),
      trainingOnlyScope: pq2026Feb(
        'The Ministry describes PM-DAKSH as a Central Sector Scheme to provide skill development training with a focus on employability, entrepreneurship and sustainable livelihoods. The description lists training, not tools or equipment.',
        'Opening paragraph of the Rajya Sabha reply',
        'to provide skill development training to Scheduled Castes',
      ),
      corporationLoans: pq2026Feb(
        'The three corporations (NSFDC, NBCFDC, NSKFDC) further extend loan facilities and assistance to eligible youth of the target groups, through project preparation, training and financial assistance after vocational courses. This is a repayable loan route, not a tool grant. Loan terms were not read.',
        'Reply paragraph on the three Corporations',
        'further extend loan facilities and assistance to eligible youth of target groups',
      ),
      edpTopics: factsheet(
        'The Entrepreneurship Development Programme (80 to 90 hours) covers business opportunity guidance, market survey, working capital and business plan preparation. It is training content, not a grant for equipment.',
        'Section "Types of Skilling Programmes", item C',
        'Business Opportunity Guidance, Market Survey, Working Capital and its Management, Business Plan Preparation',
      ),
      employmentOutcome: pq2026Feb(
        'Training institutes must ensure wage or self-employment for at least 70% of trained candidates after short-term courses, or the third instalment of 30% of the training cost is forfeited. This binds the institute, not a trainee entitlement.',
        'Reply paragraph on mandatory employment-linked outcomes',
        'at least 70 per cent of trained candidates after completion of Short Term Training Courses',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB documents of 2022 and 2026.' }],
  },
];
