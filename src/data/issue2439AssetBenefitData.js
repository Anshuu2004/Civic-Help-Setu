/**
 * @file issue2439AssetBenefitData.js
 * @description Versioned, source-grounded records for government asset benefits (#2439): solar systems, houses, farm
 * machinery, artisan tool kits and disability aids, plus a record that explains the viral "free laptop" claim.
 *
 * Every fact is a field-level record { value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn }.
 * - `quote` is a short verbatim fragment of the source text, so a reviewer can find it; `locator` says where.
 * - `publishedOn: null` means the page prints no publication date; `publishedNote` says what it does print. Nothing is guessed.
 * - All sources were read on 2026-12-07. Anything that was not read from an official page is absent, not invented.
 * Records are `pending_review`, so no application route can be shown as ongoing until a maintainer approves them.
 */

export const LAST_VERIFIED = '2026-12-07';

const fact = (value, quote, locator, sourceUrl, publishedOn = null, publishedNote = null) => ({
  value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn: LAST_VERIFIED,
});

const PIB_SG_2024 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2010674&reg=48&lang=2';
const PIB_SG_2025 = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/mar/doc2025313520001.pdf';
const ADIP_PAGE = 'https://depwd.gov.in/en/adip-scheme/';
const VISH_HOME = 'https://pmvishwakarma.gov.in/';
const VISH_CONTACT = 'https://pmvishwakarma.gov.in/Home/ContactUs';
const SMAM_PDF = 'https://agrimachinery.nic.in/Files/Guidelines/SMAM_2026.pdf';
const PMAYG_PIB = 'https://www.pib.gov.in/PressReleaseIframePage.aspx?PRID=2043921&reg=48&lang=2';
const FAKE_LAPTOP = 'https://www.newsonair.gov.in/govt-warns-public-against-fake-students-laptop-scheme-2026-messages';
const PIB_FC = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2206735&reg=3&lang=1';

export const ASSET_BENEFIT_RECORDS = [
  {
    id: 'pm-surya-ghar-rooftop-solar',
    name: 'PM Surya Ghar: Muft Bijli Yojana (rooftop solar subsidy)',
    kind: 'scheme',
    assetTypes: ['solar-system'],
    implementingBody: 'Ministry of New and Renewable Energy (MNRE), through the national portal and the electricity distribution company (DISCOM)',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'subsidy',
    financialYear: null,
    sourceUrl: PIB_SG_2024,
    publishedOn: '2024-03-01',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      mode: 'rolling',
      cycle: null,
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      applyUrl: 'https://pmsuryaghar.gov.in/',
      note: 'Applications go through the national portal. No dated notice stating that the portal is accepting applications today was read, so the route is shown as unverified rather than ongoing.',
    },
    links: [
      { url: 'https://pmsuryaghar.gov.in/', role: 'official portal', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200 for a browser request; an automated fetch got HTTP 403. The portal page is a script-driven shell, so its live status text was not read.' },
    ],
    facts: {
      benefit: fact(
        'Subsidy (central financial assistance) of 60% of the solar unit cost up to 2 kW and 40% of the additional cost for 2 to 3 kW; capped at 3 kW. At the benchmark prices of that release this meant Rs 30,000 for 1 kW, Rs 60,000 for 2 kW and Rs 78,000 for 3 kW or higher. The release says "at current benchmark prices", so the rupee amounts can change and are not confirmed as current.',
        'Rs 30,000 subsidy for 1 kW system, Rs 60,000 for 2 kW systems and Rs 78,000 for 3 kW systems or higher',
        'PIB feature page, section "How does PM Surya Ghar Muft Bijlee Yojana work?"', PIB_SG_2024, '2024-03-01',
      ),
      mandatoryEligibility: fact(
        'Four conditions are listed: the applicant must be an Indian citizen; must own a house with a roof suitable for solar panels; must have a valid electricity connection; and must not have availed of any other subsidy for solar panels.',
        'Must own a house with a roof that is suitable for installing solar panels.',
        'PIB feature page, section "Who are eligible to apply for the Scheme?", items 1 to 4', PIB_SG_2024, '2024-03-01',
      ),
      howToApply: fact(
        'Register on the national portal, select State and DISCOM, enter the electricity consumer number, mobile number and email; log in and apply; after feasibility approval get the plant installed by a registered vendor; submit plant details and apply for a net meter; a commissioning certificate is generated after net-meter installation and DISCOM inspection; then submit bank details and a cancelled cheque through the portal.',
        'First, the interested consumer has to register on the national portal',
        'PIB feature page, section "How to apply" and "What is the procedure for availing subsidy?" (Steps 1 to 6)', PIB_SG_2024, '2024-03-01',
      ),
      payoutTime: fact(
        'The 2024 page says the subsidy arrives within 30 days of submitting bank details; a 2025 PIB release says the average processing of the subsidy is around 15 days after the redemption request. The two figures differ and neither is a guarantee.',
        'You will receive your subsidy in your bank account within 30 days.',
        'PIB feature page, Step 6; PIB release of 13 March 2025, section "Subsidy Application and Vendor Selection"', PIB_SG_2024, '2024-03-01',
      ),
      schemeTarget: fact(
        'The release of 13 March 2025 describes the goal of reaching 1 crore households by 2026-27. It does not state an application deadline.',
        'households by 2026-27',
        'PIB release (Ministry of New and Renewable Energy), 13 March 2025, section "Remarkable Progress Across Several States"', PIB_SG_2025, '2025-03-13',
      ),
    },
    journey: [
      { n: 1, field: 'howToApply', text: 'Register on the national portal with your State, electricity company (DISCOM), consumer number, mobile number and email.' },
      { n: 2, field: 'howToApply', text: 'Log in and fill the rooftop solar application. Wait for the feasibility approval.' },
      { n: 3, field: 'howToApply', text: 'Have the plant installed by a vendor registered on the portal, then submit plant details and apply for a net meter.' },
      { n: 4, field: 'howToApply', text: 'After the net meter and the DISCOM inspection, a commissioning certificate is generated on the portal.' },
      { n: 5, field: 'howToApply', text: 'The official portal then asks for bank details for the subsidy. Enter these only on the official portal; Civic Help Setu never asks for them.' },
    ],
    notRead: ['documents checklist', 'status tracking route', 'grievance contact', 'current benchmark cost', 'any application deadline'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from two PIB pages (2024-03-01, 2025-03-13).' }],
  },
  {
    id: 'adip-aids-and-appliances',
    name: 'ADIP: aids and assistive devices for Divyangjan',
    kind: 'scheme',
    assetTypes: ['disability-aid'],
    implementingBody: 'Department of Empowerment of Persons with Disabilities (Divyangjan), Ministry of Social Justice and Empowerment; devices supplied through Implementing Agencies',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'in-kind-asset',
    financialYear: null,
    sourceUrl: ADIP_PAGE,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      mode: 'rolling',
      cycle: null,
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      applyUrl: 'https://adip.depwd.gov.in/',
      note: 'The page says eligible beneficiaries can approach the nearest Implementing Agency or request online through the ARJUN portal. It states no dates, so the current status of intake is not verified.',
    },
    links: [
      { url: ADIP_PAGE, role: 'official scheme page', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Footer shows "Last Updated: 10.11.2026".' },
      { url: 'https://adip.depwd.gov.in/', role: 'official portal (ARJUN)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200; only the title "ARJUN | ADIP & RVY Joint Interface for Unique Nomination" could be read, so its forms were not read.' },
    ],
    facts: {
      benefit: fact(
        'In-kind aids and assistive devices (the page lists hearing aids, motorised tricycles and wheelchairs, artificial limbs, TLM kits, smartphones and magnifiers, and others). Up to Rs 15,000 for aids and assistive devices once in 3 years; up to Rs 30,000 for high-end prostheses; subsidy up to Rs 50,000 for motorised tricycles or motorised wheelchairs once in 5 years.',
        'Up to ₹15,000 for aids and assistive devices once in 3 years',
        'ADIP Scheme page, section on assistance amounts', ADIP_PAGE, null, 'Page prints "last revised on 26.09.2024"; the footer "Last Updated: 10.11.2026" is the site footer, not a scheme notice.',
      ),
      mandatoryEligibility: fact(
        'A UDID card or UDID enrolment number with a disability certificate of at least 40% is required. The page also names Aadhaar or an Aadhaar enrolment number as required on the official route.',
        'UDID Card/UDID Enrolment Number with at least 40% disability certificate',
        'ADIP Scheme page, section "Eligibility"', ADIP_PAGE, null, 'Last revised on 26.09.2024 (printed in the page text).',
      ),
      incomeAndSubsidyLevel: fact(
        'Subsidy level depends on monthly family income: 100% subsidy up to Rs 22,500 and 50% subsidy from Rs 22,501 to Rs 30,000.',
        '100% subsidy: Monthly family income up to ₹22,500',
        'ADIP Scheme page, section on income-based subsidy', ADIP_PAGE, null, 'Last revised on 26.09.2024 (printed in the page text).',
      ),
      howToApply: fact(
        'Eligible beneficiaries can approach the nearest Implementing Agency or a Pradhan Mantri Divyasha-Vayoshri Kendra (PMD-VK), or submit an online request through the ARJUN portal (adip.depwd.gov.in).',
        'Eligible beneficiaries can approach the nearest Implementing Agency, Pradhan Mantri Divyasha-Vayoshri Kendra (PMD-VK) or submit an online request through the',
        'ADIP Scheme page, section "How to apply"', ADIP_PAGE,
      ),
    },
    journey: [
      { n: 1, field: 'howToApply', text: 'Check you have (or can get) a UDID card or UDID enrolment number showing at least 40% disability.' },
      { n: 2, field: 'howToApply', text: 'Either approach the nearest Implementing Agency or PMD-VK, or send an online request through the official ARJUN portal.' },
      { n: 3, field: 'incomeAndSubsidyLevel', text: 'Your family income decides whether the device is 100% or 50% subsidised.' },
    ],
    notRead: ['document checklist beyond UDID and Aadhaar', 'selection and verification process', 'status tracking', 'grievance route specific to ADIP', 'list of Implementing Agencies'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the department ADIP page.' }],
  },
  {
    id: 'pm-vishwakarma-toolkit',
    name: 'PM Vishwakarma (artisan tool kit incentive)',
    kind: 'scheme',
    assetTypes: ['tool-kit'],
    implementingBody: 'Ministry of Micro, Small and Medium Enterprises (the national and DFO contacts are listed on the portal Contact Us page)',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'grant',
    financialYear: null,
    sourceUrl: VISH_HOME,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      mode: 'rolling',
      cycle: null,
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      applyUrl: null,
      note: 'The home page says the target of 30 lakh registrations was reached in September 2025 and gives "To Be Registered Till 2028". It does not say whether registration is open today, and the "How to Register" page text could not be read, so no apply link is recorded.',
    },
    links: [
      { url: VISH_HOME, role: 'official portal', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
      { url: VISH_CONTACT, role: 'contact page', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
    ],
    facts: {
      benefit: fact(
        'Toolkit incentive: a Rs 15,000 grant. A concessional loan is also listed on the page at 5% interest charged to the beneficiary (credit guarantee fees borne by the Government of India); that part is a loan, not a grant.',
        'Rs 15,000 grant',
        'PM Vishwakarma home page, "Scheme Benefits"', VISH_HOME,
      ),
      mandatoryEligibility: fact(
        'Artisan or craftsperson in one of the 18 listed family-based trades, in the unorganised sector and self-employed; at least 18 years old on the registration date; engaged in the trade on that date; has not taken similar Central or State self-employment credit loans (PMEGP, PM SVANidhi, Mudra) in the past 5 years; one member per family only (husband, wife and unmarried children).',
        'The minimum age of the beneficiary should be 18 years on the date of registration.',
        'PM Vishwakarma home page, eligibility criteria (five points)', VISH_HOME,
      ),
      exclusions: fact(
        'Government employees and their family members are not eligible.',
        'A person in government service and their family members shall not be eligible under the Scheme.',
        'PM Vishwakarma home page, eligibility criteria', VISH_HOME,
      ),
      grievance: fact(
        'The Contact Us page lists a toll-free helpline (18002677777 and 17923) and a Champions Desk at the Ministry of MSME (champions[at]gov[dot]in, 011-23061574), plus state nodal officers and MSME-DFO offices.',
        'Telephone : 18002677777 and 17923',
        'PM Vishwakarma Contact Us page, "Toll Free Helpline"', VISH_CONTACT,
      ),
    },
    journey: [
      { n: 1, field: 'mandatoryEligibility', text: 'Check the five eligibility points and the list of 18 trades on the official portal.' },
      { n: 2, field: 'grievance', text: 'The portal page for registration steps and documents could not be read here. Use the official "How to Register" page or the helpline to confirm the route; do not pay anyone to register you.' },
    ],
    notRead: ['registration steps', 'document checklist', 'selection and verification process', 'whether registration is open now', 'status tracking'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the portal home and contact pages.' }],
  },
  {
    id: 'smam-farm-machinery-subsidy',
    name: 'Sub-Mission on Agricultural Mechanization (SMAM): farm machinery subsidy',
    kind: 'scheme',
    assetTypes: ['agricultural-equipment'],
    implementingBody: 'Department of Agriculture & Farmers Welfare, Ministry of Agriculture and Farmers Welfare; run by State and UT governments through their Annual Action Plans',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'subsidy',
    financialYear: null,
    sourceUrl: SMAM_PDF,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      mode: 'institution_mediated',
      cycle: null,
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      applyUrl: null,
      note: 'The guidelines say beneficiaries are identified by State or district nodal agencies and that States arrange online portals. Windows are set by each State, so no national application link or deadline exists in this source.',
    },
    links: [
      { url: SMAM_PDF, role: 'official guidelines PDF', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, 20 pages, cover reads "Revised in August 2026".' },
    ],
    facts: {
      benefit: fact(
        'Subsidy for buying farm machinery on individual ownership: 50% of the machine cost for small and marginal farmers, SC and ST farmers, women farmers and farmers of the North Eastern States and Himalayan Regions; 40% for all other farmers; machine-wise maximum is in Annexure-I.',
        'Financial assistance @ 50%',
        'Operational Guidelines 2026, section 4 table, component 4.1(a), page 5', SMAM_PDF, null, 'Cover prints "Revised in August 2026"; the day is not printed.',
      ),
      selectionProcess: fact(
        'Beneficiaries are identified by State or district nodal agencies in a transparent manner. If applications exceed the target, States should approve them through an online lottery rather than first come, first served, and arrange this on their online portals.',
        'States should approve applications through an online lottery system in a fair and transparent manner',
        'Operational Guidelines 2026, section 4 table, component 4.1(a), "Broad Criteria for Implementation", pages 5 and 6', SMAM_PDF, null, 'Cover prints "Revised in August 2026"; the day is not printed.',
      ),
      paymentRoute: fact(
        'The farmer chooses a machine from the manufacturers empanelled by the State and is eligible to get the applicable subsidy through Direct Benefit Transfer (DBT).',
        'applicable subsidy through DBT',
        'Operational Guidelines 2026, section 6.0 (i)-(ii), page 19', SMAM_PDF, null, 'Cover prints "Revised in August 2026"; the day is not printed.',
      ),
    },
    journey: [
      { n: 1, field: 'selectionProcess', text: 'Ask your State agriculture department or district nodal office which online portal or office takes applications for this year.' },
      { n: 2, field: 'benefit', text: 'Your subsidy percentage (50% or 40%) depends on your category; the maximum for each machine is in Annexure-I of the guidelines.' },
      { n: 3, field: 'paymentRoute', text: 'You choose a machine from the State-empanelled manufacturers; the subsidy is paid by DBT.' },
    ],
    notRead: ['document checklist', 'State-wise portals and dates', 'status tracking', 'grievance route', 'Annexure-I machine-wise caps (table text is garbled in the PDF)'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the August 2026 operational guidelines.' }],
  },
  {
    id: 'pmay-g-rural-housing',
    name: 'Pradhan Mantri Awaas Yojana - Gramin (PMAY-G)',
    kind: 'scheme',
    assetTypes: ['house'],
    implementingBody: 'Department of Rural Development, Ministry of Rural Development',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'grant',
    financialYear: '2024-25 to 2028-29',
    sourceUrl: PMAYG_PIB,
    publishedOn: '2024-08-09',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      mode: 'not_described',
      cycle: null,
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      applyUrl: null,
      note: 'The Cabinet release describes assistance for households on the Awaas+ (2018) list after updation and the SECC 2011 Permanent Wait List. It does not describe an application procedure, so none is shown. The scheme portal pmayg.nic.in could not be reached on 2026-12-07.',
    },
    links: [
      { url: 'https://pmayg.nic.in/', role: 'official scheme portal', checkedOn: LAST_VERIFIED, result: 'unreachable', detail: 'No connection could be made (DNS lookup failed from this check). Treat as a possibly broken link until a maintainer re-checks it.' },
      { url: PMAYG_PIB, role: 'Cabinet release', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
    ],
    facts: {
      benefit: fact(
        'Financial assistance for building a pucca house: unit assistance of Rs 1.20 lakh in plain areas and Rs 1.30 lakh in North Eastern Region States and Hill States (the release names Himachal Pradesh, Uttarakhand and the Union Territories of Jammu & Kashmir and Ladakh as the hill areas).',
        'existing unit assistance of Rs.1.20 lakh in plain areas and Rs.1.30 lakh',
        'PIB Cabinet release, 9 August 2024, opening paragraph and "Details"', PMAYG_PIB, '2024-08-09',
      ),
      whoIsCovered: fact(
        'Assistance is for saturating the Awaas+ (2018) list (after updation) and the balance eligible households in the SECC 2011 Permanent Wait List, within an overall ceiling of 2 crore pucca houses from April 2024 to March 2029.',
        'saturating the Awaas+ (2018) list (after updation)',
        'PIB Cabinet release, "Details", first bullet', PMAYG_PIB, '2024-08-09',
      ),
      continuationCaveat: fact(
        'The release says continuation beyond March 2026 is subject to evaluation by NITI Aayog and re-appraisal by the Expenditure Finance Committee. No later decision was read, so the position after March 2026 is unverified.',
        'Continuation of the scheme beyond March, 2026',
        'PIB Cabinet release, "Details", third bullet', PMAYG_PIB, '2024-08-09',
      ),
    },
    journey: [
      { n: 1, field: 'whoIsCovered', text: 'Houses are for households on the Awaas+ list or the SECC 2011 wait list. Ask your Gram Panchayat or block office whether your household is listed.' },
    ],
    notRead: ['eligibility and exclusion criteria beyond the lists', 'application or survey procedure', 'document checklist', 'status tracking', 'grievance route', 'any decision after March 2026'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the Cabinet release of 2024-08-09.' }],
  },
  {
    id: 'viral-free-laptop-claims',
    name: 'Viral "free laptop for everyone" messages (not a scheme)',
    kind: 'fraud-warning',
    assetTypes: ['laptop'],
    implementingBody: 'Press Information Bureau Fact Check Unit (not a benefit-giving body)',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'none',
    financialYear: null,
    sourceUrl: FAKE_LAPTOP,
    publishedOn: '2026-01-12',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { mode: 'not_a_scheme', cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null, note: 'There is nothing to apply for.' },
    links: [
      { url: FAKE_LAPTOP, role: 'All India Radio news report of the PIB fact check', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
      { url: PIB_FC, role: 'PIB Fact Check reporting channels', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
    ],
    facts: {
      finding: fact(
        'The PIB Fact Check Unit said a message claiming the government offers free laptops under a "Students Laptop Scheme 2026" is fake and part of a scam, that no such scheme has been announced, and that the message asks recipients to share personal details.',
        'no such scheme has been announced by the government',
        'newsonair.gov.in report dated 12 January 2026, paragraph 1', FAKE_LAPTOP, '2026-01-12',
      ),
      reporting: fact(
        'Suspected fake government news can be sent to the PIB Fact Check WhatsApp hotline +918799711259, email factcheck@pib.gov.in, or https://factcheck.pib.gov.in.',
        'WhatsApp Hotline- +918799711259',
        'PIB release of 19 December 2025, paragraph 1', PIB_FC, '2025-12-19',
      ),
    },
    journey: [
      { n: 1, field: 'finding', text: 'Do not click links or share personal details from a "free laptop for everyone" message.' },
      { n: 2, field: 'reporting', text: 'Check the claim with the PIB Fact Check Unit, or report it there.' },
    ],
    notRead: ['the original PIB Fact Check post (hosted on a non-government site, not used)'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the AIR report and PIB release.' }],
  },
];

/** Asset types a citizen can filter by. Labels are plain-language and are not scheme facts. */
export const ASSET_TYPE_LABELS = Object.freeze({
  laptop: 'Laptop (see warning)',
  tablet: 'Tablet',
  smartphone: 'Smartphone',
  bicycle: 'Bicycle',
  scooter: 'Scooter',
  house: 'House',
  'solar-system': 'Solar system',
  'agricultural-equipment': 'Farm machinery',
  'tool-kit': 'Tool kit',
  'sewing-machine': 'Sewing machine',
  'disability-aid': 'Disability aid',
});

/** Plain-language meaning of each benefit form, so grants, subsidies and loans are not confused. These are definitions, not scheme facts. */
export const BENEFIT_FORM_GUIDE = Object.freeze({
  grant: 'Money given to you that you do not repay.',
  subsidy: 'The government pays part of the price of an item you buy or build.',
  reimbursement: 'Money paid back after you have already spent it, against proof.',
  'in-kind-asset': 'The item itself is supplied, wholly or partly free.',
  'loan-linked': 'A benefit that comes with a loan you must repay.',
  concession: 'A lower price or fee than normal.',
  none: 'Not a benefit.',
});
