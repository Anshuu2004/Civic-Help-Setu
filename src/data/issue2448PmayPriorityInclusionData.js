/**
 * @file issue2448PmayPriorityInclusionData.js
 * @description Versioned, source-grounded records on how PMAY-U 2.0 preference ("priority") for vulnerable urban households works in
 * practice (#2448): who the preference and special-focus groups are, how they are identified, what the portal asks, house-title
 * rules for women, widowers, single and transgender applicants, and the accessibility/allotment provisions.
 *
 * Scope: the one-line statement of the preference (para 3.4) and the generic "proof of a priority category" checklist item are already
 * on main (issue2441PmayU2OverviewData.js `priorityGroups`, issue2446PmayU2DocumentsData.js). This file adds only the operating rules
 * around them and does not restate the overview or the checklists. Core eligibility is cross-referenced, not repeated.
 *
 * Sources fetched and read 2026-12-07: PMAY-U 2.0 Scheme Guidelines (cover "September 2024"), portal FAQ page, and the portal beneficiary
 * application user manual. Each fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }; `quote` is a short
 * verbatim excerpt and, for PDFs, `locator` carries the PDF page counted from the first page. Records are `pending_review`.
 */

const V = '2026-12-07';
const G2 = 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf';
const G2_BASIS = 'Cover prints "September 2024"; no day is printed.';
const FAQ = 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html';
const FAQ_BASIS = 'The FAQ page prints no publication or update date.';
const UM = 'https://pmaymis.gov.in/PMAYMIS2_2024/PDF/UserManual/BeneficairyApplication_for_SoP_27_12_24.pdf';
const UM_BASIS = 'No date is printed in the text; the file name ends "27_12_24".';

const f = (value, sourceUrl, publishedBasis, locator, quote) => ({ value, sourceUrl, publishedOn: null, publishedBasis, locator, quote, lastVerifiedOn: V });
const g2 = (value, locator, quote) => f(value, G2, G2_BASIS, locator, quote);
const faq = (value, locator, quote) => f(value, FAQ, FAQ_BASIS, locator, quote);
const um = (value, locator, quote) => f(value, UM, UM_BASIS, locator, quote);
const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: V });
const noWindow = { status: 'not_applicable', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'A guide topic, not an application window.' };

const rec = (id, name, kind, facts, gaps, summary) => ({
  id, name, kind, status: 'current_scheme_document',
  implementingBody: 'Ministry of Housing and Urban Affairs, with States/UTs and ULBs, under PMAY-U 2.0',
  schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
  sourceUrl: G2, publishedOn: null, lastVerifiedOn: V, reviewStatus: 'pending_review', version: 1,
  application: noWindow, timelines: {}, facts, gaps, history: [{ version: 1, at: V, summary }],
});

export const PRIORITY_RECORDS = [
  rec('pmay-u2-priority-groups-and-focus', 'Preference groups and special-focus groups', 'priority', {
    specialFocusList: g2(
      'Beyond the preference groups, special focus is given to Safai Karmi, street vendors under PM SVANidhi, PM-Vishwakarma artisans, Anganwadi workers, building and construction workers, slum/chawl residents and other groups identified during operation.',
      'Clause 3.4, PDF page 17', 'Special focus will be given to Safai Karmi, Street Vendors identified under PMSVANidhi'),
    faqSpecialGroups: faq(
      'The FAQ confirms the scheme focuses on special groups and lists the same categories, including building and other construction workers (BoCW).',
      'FAQ, question "Is PMAY-U 2.0 focussing on any special group of beneficiaries?"', 'Yes, the scheme also focusses on special groups such as Safai Karmi'),
    faqPreferenceGroups: faq(
      'The FAQ answer on social-group preference names widows, persons with disabilities, transgenders, SC/ST and minorities; the guideline paragraph also names single women and senior citizens.',
      'FAQ, question "Whether scheme will provide preferences to any social group?"', 'preference under the scheme will also be given to Widows, Persons with Disabilities'),
    preferenceSitsOnTopOfEligibility: faq(
      'The FAQ says the scheme provides housing for all eligible beneficiaries and preference is given further; so preference applies to people who already meet the eligibility conditions and does not replace them.',
      'FAQ, question "Is it mandatory to submit caste certificate in SC and ST Category?"', 'PMAY-U 2.0 is providing housing for all eligible beneficiaries.'),
    proofForRecords: faq(
      'The FAQ says proof that a person belongs to a preference group is required for records. It does not name the certificate, so the accepted proof is confirmed with the ULB.',
      'FAQ, question "Is it mandatory to submit caste certificate in SC and ST Category?"', 'the proof of persons belonging to the preference group is required for records'),
  }, [
    gap('a reserved quota, percentage or points score for any preference group', 'None is stated in the guidelines, FAQ or manual read. Do not describe preference as a quota or a guaranteed sanction.'),
    gap('the exact certificates accepted for widow, single woman, senior citizen or transgender status', 'Not named in the sources read; ask the ULB. Only the caste certificate for Minority-SC/ST/OBC is named in the user manual (see the portal record).'),
  ], 'Initial record: special-focus groups and the preference/eligibility relationship from clause 3.4 and the FAQ.'),

  rec('pmay-u2-priority-identification-and-order', 'How preference groups are identified and ordered', 'selection', {
    identifyAndPrioritise: g2(
      'States/UTs/ULBs are to identify beneficiaries from the Special Focused Group (para 3.4) for inclusion and provide benefits to these groups on priority.',
      'Clause 4.5, PDF page 18', 'should also identify the beneficiaries from the Special Focused Group'),
    validationByUlb: g2(
      'Beneficiaries register demand on the Unified Web Portal and are validated by States/UTs/ULBs against the eligibility criteria; families with a pucca house in a rural area who migrated to claim PMAY-U 2.0 are excluded.',
      'Clause 4.4, PDF page 18', 'The beneficiaries will be validated by States/UTs/ULBs as per the'),
    selectionCommittee: g2(
      'A District/ULB-level committee headed by the District Magistrate, Municipal Commissioner or Executive Officer is responsible for selecting beneficiaries.',
      'Clause 3.9, PDF page 18', 'A District/ULB level Committee headed by the District Magistrate'),
    parentsBenefitOrder: g2(
      'If a pucca house was given to the parents of an eligible beneficiary under earlier schemes, that person is considered only after eligible families whose parents have not benefited; this is an ordering rule, not an exclusion.',
      'Clause 3.5, PDF page 17', 'he/she will be considered only after other eligible families'),
  }, [
    gap('how the committee ranks preference groups against each other or against other eligible families', 'No ranking method or score is given in the sources read.'),
  ], 'Initial record: identification, validation, committee and ordering rules (clauses 3.5, 3.9, 4.4, 4.5).'),

  rec('pmay-u2-priority-portal-entries', 'What the portal asks about category and special groups', 'portal', {
    formFields: g2(
      'The application format has fields for marital status (including Single Woman/Widow), a Special Focus Group (Safai Karmi, PM SVANidhi beneficiary, building and construction workers, slum/chawl residents, PM-Vishwakarma artisans, Anganwadi workers, others) and a category (General, SC, ST, OBC).',
      'Application format, items 17-19, PDF page 72', 'Single Woman/Widow-03'),
    casteCertificate: um(
      'In the user manual, a Minority-SC/ST/OBC applicant is told to upload a caste certificate; the applicant chooses the category from a dropdown. No disability or widow certificate upload is described in the pages read.',
      'User Manual, applicant category step, PDF page 22', 'the applicant needs to upload their caste certificate'),
    widowEntry: um(
      'For a widow the manual says to select "Late" for the deceased spouse in the dropdown; for a married female the husband\'s Aadhaar details are mandatory.',
      'User Manual, Personal Details, PDF page 26', 'Please select Late from dropdown menu'),
    minorityPreference: um(
      'The manual repeats that preference is given to minority classes and that special groups such as Safai Karmi, PM SVANidhi beneficiaries, artisans, Anganwadi workers and construction workers are a focus.',
      'User Manual, applicant category step, PDF page 22', 'Preference will also be given to minority classes'),
  }, [
    gap('how the portal uses the special-focus or category selection in ranking', 'Not stated in the sources read.'),
  ], 'Initial record: portal fields and manual entries relevant to preference groups.'),

  rec('pmay-u2-priority-title-and-name', 'House ownership in the name of women, widowers, single and transgender applicants', 'ownership', {
    femaleHead: g2(
      'Houses are to be in the name of the female head of the household or jointly with the male head and his wife; in the male member\'s name only if there is no adult female member.',
      'Clause 1.8, PDF page 16', 'should be in the name of the female head of the household'),
    individualName: g2(
      'Where the applicant is a widower, unmarried, separated person or transgender, the house is made in the individual\'s own name.',
      'Clause 1.8, PDF page 16', 'house will be made in the individual\'s name'),
    legalHeir: g2(
      'If a beneficiary dies, the legal heir gets the benefit under the scheme.',
      'Clause 1.8, PDF page 16', 'the legal heir of the beneficiary will get the benefit under the scheme'),
    laterFemaleName: g2(
      'A female family member\'s name may be added to the registered title or sale deed later, and States/UTs should exempt additional stamp duty or registration charges for such cases.',
      'Clause 1.9, PDF page 16', 'should also be allowed at a later stage'),
    faqLandInMaleName: faq(
      'The FAQ applies the same title rule to cases where land was bought in a male member\'s name before PMAY-U 2.0 (woman ownership question); the answer repeats clause 1.8 and does not describe an exemption for such cases.',
      'FAQ, question "Whether woman ownership is mandatory in case of construction cases"', 'only in cases when there is no adult female'),
  }, [
    gap('treatment of a widow whose land stands in a deceased husband\'s name, including mutation steps', 'Not addressed in the sources read beyond the legal-heir rule; confirm with the ULB. Land-title steps are covered in the existing land-title explainer (issue 2459).'),
  ], 'Initial record: house-title provisions of clauses 1.8-1.9 and the FAQ.'),

  rec('pmay-u2-priority-accessibility-allotment', 'Accessibility and allotment provisions for persons with disabilities and senior citizens', 'accessibility', {
    rampsInDpr: g2(
      'States/UTs shall endeavour to provide in project reports (AHP and ARH) a ramp and other barrier-free access for persons with disabilities as under the Rights of Persons with Disabilities Act, 2016.',
      'Clause 1.5(a), PDF page 15', 'ramp and other facilities for barrier free access'),
    groundFloorAllotment: g2(
      'In Affordable Housing in Partnership (AHP) projects, families with a person with disability and senior citizens may be allotted a house preferably on the ground or lower floors.',
      'Clause 5.2.12, PDF page 25', 'families with person with disability and senior citizens may be allotted'),
  }, [
    gap('whether BLC or ISS houses must include accessibility features', 'The clause on barrier-free access refers to DPRs of AHP and ARH projects; no feature rule for individual BLC or ISS houses was read.'),
    gap('a disability-percentage threshold or disability certificate rule for preference', 'Not stated in the sources read.'),
  ], 'Initial record: ramp and ground-floor provisions (clauses 1.5(a), 5.2.12); detail belongs to the accessibility guide (issue 2454).'),
];

export const SITUATIONS = Object.freeze({
  who_gets_preference: { label: 'Which groups get preference and what does it mean?', records: ['pmay-u2-priority-groups-and-focus'] },
  how_identified: { label: 'How are preference groups identified and ordered?', records: ['pmay-u2-priority-identification-and-order', 'pmay-u2-priority-portal-entries'] },
  widow_or_single_woman: { label: 'I am a widow or single woman', records: ['pmay-u2-priority-groups-and-focus', 'pmay-u2-priority-portal-entries', 'pmay-u2-priority-title-and-name'] },
  disability_or_senior: { label: 'Someone in my household has a disability or is a senior citizen', records: ['pmay-u2-priority-accessibility-allotment', 'pmay-u2-priority-groups-and-focus'] },
  transgender_or_widower: { label: 'I am transgender, a widower, unmarried or separated', records: ['pmay-u2-priority-title-and-name', 'pmay-u2-priority-groups-and-focus'] },
  scst_minority: { label: 'I belong to an SC, ST or minority community', records: ['pmay-u2-priority-portal-entries', 'pmay-u2-priority-groups-and-focus'] },
});

/** Core eligibility and checklists live elsewhere on main; these ids are cross-references, not copies. */
export const CROSS_REFERENCES = Object.freeze({
  coreEligibility: { service: 'issue2441PmayU2OverviewService.js', recordIds: ['pmay-u2-scheme', 'pmay-u2-blc', 'pmay-u2-ahp', 'pmay-u2-arh', 'pmay-u2-iss'] },
  documents: { service: 'issue2446PmayU2DocumentsService.js', itemId: 'priority-group-proof' },
  landTitle: { service: 'issue2459PmayLandTitleService.js' },
  grievance: { service: 'issue2460PmayGrievanceService.js' },
});

export const SAFETY_NOTES_2448 = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of documents. Do not type them here.',
  'Preference is not a guarantee of sanction and not a separate way in: the household must still meet the eligibility conditions.',
  'No agent can buy a "priority slot". Do not pay anyone; apply only on the official portal or through your ULB.',
  'The accepted proof for a preference group is set locally. Ask your ULB before gathering certificates.',
]);
