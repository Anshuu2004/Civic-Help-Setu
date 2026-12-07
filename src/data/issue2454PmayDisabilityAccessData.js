/**
 * @file issue2454PmayDisabilityAccessData.js
 * @description Versioned, source-grounded records for the PMAY housing accessibility and reasonable-accommodation guide for persons with
 * disabilities (#2454).
 *
 * Scope: the PMAY-U 2.0 ramp provision (para 1.5(a)), ground-floor allotment (para 5.2.12) and the preference statement (para 3.4) are
 * already recorded by issue2448PmayPriorityInclusionData.js / issue2441PmayU2OverviewData.js, and PMAY-G's disability provisions by
 * issue2453PmayGAwaasSoftData.js; they are cross-referenced, not repeated. This file adds what those do not: the statutory definitions and
 * duties in the Rights of Persons with Disabilities Act, 2016 that apply to housing (reasonable accommodation, 5% housing reservation
 * duty, accessibility standards, certificate of disability, Commissioner complaint route), the notified Harmonised Guidelines, and the
 * PMAY-U 2.0 provisions not yet recorded (quality assurance, social audit preference, portal accessibility).
 *
 * Sources fetched and read 2026-12-07: the RPwD Act 2016 as published in the Gazette of India Extraordinary of 28 December 2016 (copy on a
 * gov.in host), PIB releases of 14 June 2023 and 11 December 2023, the PMAY-U 2.0 Scheme Guidelines (cover "September 2024"), the PMAY-U 2.0
 * portal home page and FAQ. The Harmonised Guidelines document itself could not be fetched (host refused connections), so NO dimension or
 * design standard is stated. Each fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }. Records are
 * `pending_review`.
 */

const V = '2026-12-07';
const ACT = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2023/10/202310161053958942.pdf';
const ACT_BASIS = 'Gazette of India Extraordinary, 28 December 2016 (Act 49 of 2016; assent 27 December 2016).';
const PIB_HG = 'https://www.pib.gov.in/PressReleaseIframePage.aspx?PRID=1932296';
const PIB_UDID = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1985082';
const G2 = 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf';
const G2_BASIS = 'Cover prints "September 2024"; no day is printed.';
const FAQ = 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html';
const FAQ_BASIS = 'The FAQ page prints no publication or update date.';
const HOME = 'https://pmaymis.gov.in/PMAYMIS2_2024/PmayDefault.aspx';
const HOME_BASIS = 'The portal home page prints no publication or update date.';

const f = (value, sourceUrl, publishedOn, publishedBasis, locator, quote) => ({ value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: V });
const act = (value, locator, quote) => f(value, ACT, '2016-12-28', ACT_BASIS, locator, quote);
const g2 = (value, locator, quote) => f(value, G2, null, G2_BASIS, locator, quote);
const faq = (value, locator, quote) => f(value, FAQ, null, FAQ_BASIS, locator, quote);
const home = (value, locator, quote) => f(value, HOME, null, HOME_BASIS, locator, quote);
const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: V });
const noWindow = { status: 'not_applicable', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'A guide topic, not an application window.' };

const rec = (id, name, kind, implementingBody, sourceUrl, facts, gaps, summary) => ({
  id, name, kind, status: 'current_scheme_document', implementingBody,
  schemeYears: 'RPwD Act 2016 (in force) with PMAY-U 2.0 (guidelines of September 2024)',
  sourceUrl, publishedOn: null, lastVerifiedOn: V, reviewStatus: 'pending_review', version: 1,
  application: noWindow, timelines: {}, facts, gaps, history: [{ version: 1, at: V, summary }],
});

export const DISABILITY_RECORDS = [
  rec('rpwd-reasonable-accommodation', 'Reasonable accommodation and who counts as a person with benchmark disability', 'law',
    'Department of Empowerment of Persons with Disabilities (Ministry of Social Justice and Empowerment); appropriate governments and local authorities', ACT, {
      reasonableAccommodation: act(
        'The Act defines reasonable accommodation as necessary and appropriate modification and adjustments, without a disproportionate or undue burden in a particular case, so persons with disabilities enjoy rights equally with others.',
        'Section 2(y), PDF page 4', 'without imposing a disproportionate or undue burden in a particular case'),
      benchmarkDisability: act(
        'A person with benchmark disability is a person with not less than 40 per cent of a specified disability (or a measurable-defined disability), as certified by the certifying authority.',
        'Section 2(r), PDF page 3', 'means a person with not less than forty'),
      certificate: act(
        'Any person with a specified disability may apply to a certifying authority for a certificate of disability, which is valid across the country once issued.',
        'Section 58(1) and (3), PDF page 18', 'shall be valid across the'),
      commissionerComplaints: act(
        'The Chief Commissioner (for matters where the Central Government is the appropriate Government) and the State Commissioner (for the State Government) inquire into deprivation of rights of persons with disabilities and take the matter up with the authorities for corrective action.',
        'Sections 75(1)(b) and 80(b), PDF pages 24-26', 'inquire, suo motu or otherwise, deprivation of rights of persons with disabilities'),
    }, [
      gap('how to ask a ULB, project developer or lender for a reasonable accommodation under PMAY-U 2.0', 'No PMAY-U 2.0 document read describes a request form or officer for reasonable accommodation. The Act defines the concept; a written request to the ULB or lender, with a copy of the disability certificate, is a sensible step but is not an official PMAY procedure. Do not present it as one.'),
      gap('contact details of the Chief Commissioner or your State Commissioner', 'Not read; look them up on the Department of Empowerment of Persons with Disabilities site or your State social welfare department.'),
    ], 'Initial record: definitions and complaint route from RPwD Act 2016 sections 2(r), 2(y), 58, 75 and 80.'),

  rec('rpwd-housing-reservation-and-standards', 'The Act\'s housing reservation duty and accessibility standards', 'law',
    'Appropriate governments and local authorities under the RPwD Act 2016; Ministry of Housing and Urban Affairs for the Harmonised Guidelines', ACT, {
      housingReservationDuty: act(
        'Section 37 requires the appropriate Government and local authorities, by notification, to make schemes giving five per cent reservation in allotment of agricultural land and housing in relevant schemes, with appropriate priority to women with benchmark disabilities.',
        'Section 37(a), PDF page 14', 'five per cent. reservation in allotment of agricultural land and housing'),
      accessibilityStandardsRule: act(
        'Section 40 requires the Central Government, with the Chief Commissioner, to make rules laying down accessibility standards for the physical environment and other facilities, in urban and rural areas.',
        'Section 40, PDF page 15', 'laying down the standards of accessibility for'),
      harmonisedGuidelinesNotified: f(
        'A PIB release says the Harmonised Guidelines and Space Standards for Universal Accessibility in India-2021, prepared by MoHUA, were included in the RPwD Rules by notification G.S.R. 413(E) of 05.06.2023. The guideline text itself was not read.',
        PIB_HG, '2023-06-14', 'PIB release dated 14 JUN 2023.', 'Release, paragraph on the amendment of the RPwD Rules',
        'prepared by Ministry of Housing and Urban Affairs has been amended in RPwD (Amendment) Rules, 2023'),
    }, [
      gap('whether PMAY-U 2.0 applies a 5% disability reservation to any vertical', 'The PMAY-U 2.0 guidelines, FAQ and user manual read state a preference for persons with disabilities (para 3.4) but no 5% reservation, quota or points. Section 37 is a duty on governments to notify schemes; whether a State or ULB has notified one for PMAY housing was not found. Do not tell anyone that PMAY-U 2.0 reserves 5% of houses.'),
      gap('dimensions and design standards for accessible houses (ramp gradient, door width, toilet space)', 'The Harmonised Guidelines document could not be fetched, so no figure is given. Ask the ULB or project architect for the applicable standard.'),
    ], 'Initial record: Section 37 and 40 duties and the notified Harmonised Guidelines.'),

  rec('pmay-u2-disability-provisions-extra', 'PMAY-U 2.0 provisions for accessibility beyond those already recorded', 'scheme',
    'Ministry of Housing and Urban Affairs, States/UTs and ULBs, under PMAY-U 2.0', G2, {
      qualityIncludesRamps: g2(
        'States/UTs and ULBs are to take preventive and curative measures so that standard-quality houses and infrastructure are constructed, with ramps and other facilities for persons with disability in AHP and ARH projects named in the list.',
        'Clause 11.5.6 (TPQMA, quality assurance), PDF page 54', 'ramps and other facilities for persons with disability in AHP'),
      socialAuditPreference: g2(
        'In the yearly social audit, projects with the maximum number of beneficiaries from SC, ST, minority, transgender and differently abled backgrounds are preferred for inclusion.',
        'Clause 11.5.4(iv) (social audit sampling), PDF page 53', 'transgender and differently abled person backgrounds should be'),
      portalFaqAccessibility: faq(
        'The FAQ says the portal has a mobile-friendly interface with offline functionality, multi-lingual support and enhanced accessibility and inclusivity.',
        'FAQ, question on user-friendliness for those with limited digital literacy', 'multi-lingual support with enhanced accessibility and inclusivity'),
      portalAccessibilityTools: home(
        'The PMAY-U 2.0 portal home page offers accessibility tools: contrast settings, highlight links, text size, text spacing, hide images and a big cursor.',
        'Portal home page, "Accessibility Tools"', 'Highlight Links'),
    }, [
      gap('which of the portal\'s forms accept assisted or offline submission for a person who cannot use the portal', 'Not stated. The CSC and ULB routes are in the offline and CSC locator on main (issue 2467); the portal FAQ mentions an offline-capable mobile interface only.'),
      gap('a disability certificate or UDID requirement for the preference', 'None of the PMAY-U 2.0 documents read names a required disability proof. The existing checklist treats proof as locally set.'),
    ], 'Initial record: quality-assurance, social audit and portal accessibility facts not yet on main.'),

  rec('udid-disability-identity', 'Disability identity card (UDID) as the Government describes it', 'identity',
    'Department of Empowerment of Persons with Disabilities', PIB_UDID, {
      udidPurpose: f(
        'A PIB release says the UDID project, launched in 2017, aims to give each person with disability a unique identity and a database for welfare planning.',
        PIB_UDID, '2023-12-11', 'PIB release dated 11 DEC 2023.', 'Release, paragraph beginning "Launched in 2017"',
        'Launched in 2017, the UDID project by the Government of India aims to provide a Unique Identity'),
      udidLinks: f(
        'The same release lists schemes the UDID card is linked to (skill training, scholarship verification, Niramaya, DDRS, RCI institutions, free clinical services, National Institutes). PMAY housing is not in that list.',
        PIB_UDID, '2023-12-11', 'PIB release dated 11 DEC 2023.', 'Release, paragraph on schemes linked to the UDID card',
        'the UDID card has been linked to various schemes'),
    }, [
      gap('whether a UDID card or any specific certificate is accepted or required as proof for PMAY housing preference', 'No PMAY source read says so. The UDID application was not opened; confirm with the ULB which proof it accepts. This guide never collects the UDID number or certificate.'),
    ], 'Initial record: UDID purpose and linked schemes from the PIB release of 11 Dec 2023.'),
];

export const SITUATIONS = Object.freeze({
  what_is_reasonable_accommodation: { label: 'What is reasonable accommodation and can I ask for it?', records: ['rpwd-reasonable-accommodation', 'rpwd-housing-reservation-and-standards'] },
  is_there_a_quota: { label: 'Is there a disability quota or reservation in PMAY housing?', records: ['rpwd-housing-reservation-and-standards', 'pmay-u2-disability-provisions-extra'] },
  proof_needed: { label: 'What proof of disability may be needed?', records: ['rpwd-reasonable-accommodation', 'udid-disability-identity'] },
  accessible_design: { label: 'Will my house or flat be accessible?', records: ['rpwd-housing-reservation-and-standards', 'pmay-u2-disability-provisions-extra'] },
  denied_or_ignored: { label: 'My request was ignored or my rights were denied', records: ['rpwd-reasonable-accommodation'] },
  using_the_portal: { label: 'I find the portal hard to use', records: ['pmay-u2-disability-provisions-extra'] },
});

/** Facts already on main or in sibling guides; referenced, not copied. */
export const CROSS_REFERENCES = Object.freeze({
  priorityAndAllotment: { data: 'issue2448PmayPriorityInclusionData.js', recordIds: ['pmay-u2-priority-accessibility-allotment', 'pmay-u2-priority-groups-and-focus'] },
  coreEligibility: { data: 'issue2441PmayU2OverviewData.js' },
  documents: { data: 'issue2446PmayU2DocumentsData.js' },
  grievance: { data: 'issue2460PmayGrievanceData.js' },
  ruralDisabilityProvisions: { data: 'issue2453PmayGAwaasSoftData.js', note: 'PMAY-G: ground-level allotment preference with a ramp (clause 5.2.3) and allotment in the person\'s own name under the disability quota (clause 5.3.2).' },
});

export const SAFETY_NOTES_2454 = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, UDID numbers, bank details, OTPs, passwords or scans of disability certificates. Do not type or upload them here.',
  'Preference or accessibility features are not a guarantee of sanction or allotment; the household must still meet the eligibility conditions.',
  'No agent can arrange a disability certificate, a "quota seat" or a faster allotment. Do not pay anyone; certificates come from the designated certifying authority.',
  'A request for a reasonable accommodation described here is a general step, not an official PMAY form.',
]);
