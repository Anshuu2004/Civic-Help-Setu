/**
 * @file issue2455PmayWidowsSingleWomenData.js
 * @description Versioned, source-grounded records for the PMAY-U 2.0 housing support guide for widows and single women (#2455).
 *
 * Scope: the preference for widows and single women (para 3.4), the house-in-name rules (paras 1.8, 1.9) and the portal widow entry are
 * recorded by issue2441PmayU2OverviewData.js / issue2446PmayU2DocumentsData.js (merged) and by the priority guide of #2448; the status and
 * correction path is #2447. They are cross-referenced through `JOURNEY`, not repeated. This file adds only what those do not record:
 * how the PMAY-U 2.0 FAQ treats the beneficiary family, dependants, plots owned by relatives, household income and a single (unmarried)
 * applicant, and what the FAQ says about a deceased family member's records and subsidy.
 *
 * Source read on 2026-12-07: the PMAY-U 2.0 portal FAQ page (https://pmaymis.gov.in/PMAYMIS2_2024/faq.html), which prints no publication
 * or update date. Most of the cited answers sit in the portal's Interest Subsidy Scheme (ISS) FAQ section and are worded for lenders (PLIs);
 * each fact says so. Each fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }; `quote` is a short verbatim
 * excerpt. Records are `pending_review`.
 */

const V = '2026-12-07';
const FAQ = 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html';
const FAQ_BASIS = 'The FAQ page prints no publication or update date.';
export const PORTAL_URL = 'https://pmaymis.gov.in/PMAYMIS2_2024/PmayDefault.aspx';

const faq = (value, locator, quote) => ({ value, sourceUrl: FAQ, publishedOn: null, publishedBasis: FAQ_BASIS, locator, quote, lastVerifiedOn: V });
const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: V });
const noWindow = { status: 'not_applicable', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'A guide topic, not an application window.' };

const rec = (id, name, kind, facts, gaps, summary) => ({
  id, name, kind, status: 'current_scheme_document',
  implementingBody: 'Ministry of Housing and Urban Affairs, with ULBs and Primary Lending Institutions (PLIs), under PMAY-U 2.0',
  schemeYears: 'PMAY-U 2.0 (portal FAQ, undated)',
  sourceUrl: FAQ, publishedOn: null, lastVerifiedOn: V, reviewStatus: 'pending_review', version: 1,
  application: noWindow, timelines: {}, facts, gaps, history: [{ version: 1, at: V, summary }],
});

export const WIDOW_SINGLE_WOMEN_RECORDS = [
  rec('pmay-u2-faq-household-and-income', 'How the FAQ treats the family, dependants, relatives\' plots and household income', 'eligibility', {
    familyDefinition: faq(
      'The FAQ defines a beneficiary as a family of husband, wife and unmarried children. A widow\'s household is therefore read through this definition; the FAQ does not say how a widow with married children is treated.',
      'FAQ, question "What is the definition of beneficiary family under the scheme?"', 'A beneficiary is defined as a family comprising of husband, wife and unmarried children.'),
    dependentParents: faq(
      'In the ISS section the FAQ answers "Yes" to whether dependent parents of the borrower or spouse are included in the definition of beneficiary family.',
      'FAQ, ISS section, question on dependent parents', 'Are dependent parents of the borrower or spouse included in the definition of "beneficiary family"?'),
    relativesVacantPlot: faq(
      'In the ISS section the FAQ answers "No" to whether a family member owning a vacant plot disqualifies the applicant; the disqualifier stated elsewhere is owning a pucca house.',
      'FAQ, ISS section, question on a vacant plot owned by a family member', 'If a family member owns a vacant plot, does this disqualify them from availing of the scheme?'),
    grossIncome: faq(
      'Annual household income is taken as the gross income of the household, without deductions.',
      'FAQ, ISS section, question on gross or net income', 'Gross income of the household will be considered as annual household income.'),
    incomeSelfDeclaration: faq(
      'For ISS the applicant may self-declare income, but the lender\'s credit appraisal of the family\'s income is final for deciding income eligibility.',
      'FAQ, ISS section, question on notarised declarations', 'the credit appraisal on income of beneficiary family done by PLIs shall be considered as final'),
  }, [
    gap('how a widow\'s own income, pension or income of adult married children living with her is counted in the household income', 'Not addressed in the FAQ. The family definition names husband, wife and unmarried children only. Ask the ULB or the lender before assuming either way.'),
    gap('whether a widow living with a married son\'s family is a separate family', 'Not stated in the sources read.'),
  ], 'Initial record: family, dependants, relatives\' plots and income answers from the PMAY-U 2.0 FAQ.'),

  rec('pmay-u2-faq-single-applicant', 'A single (unmarried) woman applicant under the Interest Subsidy Scheme', 'eligibility', {
    singleUnmarried: faq(
      'For subsidy, a single unmarried woman or man is eligible only if the beneficiary is the sole owner of the house and took the loan alone; an unmarried earning borrower may take the loan together with parents or siblings.',
      'FAQ, ISS section, question "Will any single unmarried (woman/man) be eligible for subsidy?"', 'Yes, only if the beneficiary is sole owner of the house and he/she should have taken loan alone.'),
    jointWithWoman: faq(
      'Asked whether joint ownership with a woman satisfies the eligibility criteria or ownership must be solely hers, the FAQ says it should be as per the scheme guidelines. The title rules themselves (female head, joint with wife, individual name for a widower, unmarried, separated or transgender person) are in the existing records.',
      'FAQ, ISS section, question on joint ownership with a woman', 'It should be as per the scheme guidelines.'),
  }, [
    gap('whether a divorced, deserted or never-married woman without children counts as a one-person family for BLC and AHP', 'Not stated: the guidelines name "separated person" and "unmarried" only in the house-title rule. "Single woman" is not defined in the PMAY-U 2.0 documents read, so no definition is given here.'),
    gap('any certificate or proof for single-woman status', 'None named in the sources read; ask the ULB. Proof of preference is "required for records" per the existing checklist but the document is set locally.'),
  ], 'Initial record: single unmarried applicant and joint ownership answers from the PMAY-U 2.0 FAQ.'),

  rec('pmay-u2-faq-bereavement', 'If the husband or another family member has died', 'bereavement', {
    deceasedAadhaar: faq(
      'The FAQ says there is no requirement of Aadhaar for a deceased individual, so a late spouse\'s Aadhaar is not needed in the record.',
      'FAQ, question on Aadhaar details for deceased individuals', 'There is no requirement of Aadhaar in case of a diseased individual.'),
    demiseSubsidyNotRecovered: faq(
      'Under ISS, if the borrower dies, the subsidy may not be recovered from the family members; the lender closes the case with the documents and informs the Central Nodal Agencies.',
      'FAQ, ISS section, question on demise of the customer', 'the subsidy may not be recovered from the family members of the deceased'),
  }, [
    gap('documents a widow needs to prove the death or her status (for example a death certificate)', 'The FAQ and guidelines read do not list a death certificate for PMAY-U 2.0 applications. The portal manual only says to select "Late" for the deceased spouse (recorded in the priority guide). Ask the ULB which paper it wants.'),
    gap('how the guidelines treat a house sanctioned to a husband who dies before completion in the BLC vertical beyond the legal-heir rule', 'Only the legal-heir sentence of para 1.8 was read (recorded in the priority guide); no procedure for the ULB was found.'),
  ], 'Initial record: deceased-individual Aadhaar and demise-of-borrower answers from the PMAY-U 2.0 FAQ.'),
];

/**
 * A step-by-step route for a widow or single woman. Each step points at records that already exist on main (by file and id), so
 * nothing is repeated here. `sibling` entries are open guides from the same series, named for readers of the docs, not imported.
 */
export const JOURNEY = Object.freeze([
  { step: 1, title: 'Check the mandatory conditions first', note: 'Preference does not replace them. The key tests are no pucca house anywhere in India for the family, income within the band for the vertical, and no housing benefit in the last 20 years.', mainRecords: { file: 'issue2441PmayU2OverviewData.js', ids: ['pmay-u2-scheme', 'pmay-u2-blc', 'pmay-u2-ahp', 'pmay-u2-iss'] }, own: ['pmay-u2-faq-household-and-income', 'pmay-u2-faq-single-applicant'] },
  { step: 2, title: 'Understand the preference', note: 'Widows and single women are named in the preference paragraph (para 3.4). It is a preference, not a quota or a guarantee.', mainRecords: { file: 'issue2441PmayU2OverviewData.js', ids: ['pmay-u2-scheme'] }, sibling: 'issue2448PmayPriorityInclusionData.js' },
  { step: 3, title: 'Gather household and family papers', note: 'Use the vertical-wise checklist; the proof of a preference category is only needed if you claim one.', mainRecords: { file: 'issue2446PmayU2DocumentsData.js', ids: ['pmay-u2-docs-blc', 'pmay-u2-docs-ahp', 'pmay-u2-docs-iss'] }, own: ['pmay-u2-faq-bereavement'] },
  { step: 4, title: 'Apply through the official route', note: `Register the demand on the official portal (${PORTAL_URL}) or approach your ULB or implementing agency. For the Interest Subsidy vertical the application goes to the lender after registration.`, officialUrl: PORTAL_URL },
  { step: 5, title: 'Verification by the ULB or lender', note: 'The ULB or lender verifies documents and eligibility; no outcome is promised.', sibling: 'issue2447PmayStatusCorrectionData.js' },
  { step: 6, title: 'Track status and correct errors', note: 'Use the portal Track Application page; the status and correction path is in the sibling guide.', sibling: 'issue2447PmayStatusCorrectionData.js' },
  { step: 7, title: 'If something goes wrong', note: 'Escalate from the ULB to the State and then CPGRAMS using the merged grievance directory.', mainRecords: { file: 'issue2460PmayGrievanceData.js', ids: ['pmay-u2-ulb-implementing-agency', 'pmay-u2-state-mission', 'pmay-u2-portal-grievance'] } },
]);

export const SITUATIONS = Object.freeze({
  widow_household: { label: 'I am a widow: how is my household treated?', records: ['pmay-u2-faq-household-and-income', 'pmay-u2-faq-bereavement'] },
  single_woman_applicant: { label: 'I am a single (unmarried) woman', records: ['pmay-u2-faq-single-applicant', 'pmay-u2-faq-household-and-income'] },
  husband_died: { label: 'My husband died during the application', records: ['pmay-u2-faq-bereavement'] },
  income_question: { label: 'How is my household income counted?', records: ['pmay-u2-faq-household-and-income'] },
  relative_owns_land: { label: 'A relative owns a plot or house', records: ['pmay-u2-faq-household-and-income'] },
});

export const SAFETY_NOTES_2455 = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of documents (including death or marriage certificates). Do not type or upload them here.',
  'Preference for widows and single women is not a guarantee of sanction; the household must still meet the eligibility conditions.',
  'Do not pay any agent or "housing officer" for a place on a list or to hurry a sanction. The FAQ says lenders take no processing charge on eligible Interest Subsidy loans.',
  'Several answers cited here are written for lenders in the Interest Subsidy Scheme; your ULB or lender decides how they apply to your case.',
]);
