/**
 * @file issue2446PmayU2DocumentsData.js
 * @description Versioned, source-grounded document checklists for the four PMAY-U 2.0 verticals (#2446): one checklist per vertical,
 * never one universal list.
 *
 * Each item is { id, label, kind, sensitive, evidence, note }. `evidence` is { value, quote, locator, sourceUrl, publishedOn,
 * publicationBasis, lastVerifiedOn } read from the official documents named in sourceUrl on 2026-12-07, or null when no official
 * source read states the item (then `kind` is "unverified"). Kinds:
 *  - mandatory: an official source says the applicant submits or signs it for this vertical.
 *  - conditional: an official source lists it as "may include" or only in a stated situation.
 *  - local_specific: the official source leaves it to the State, ULB, lender or other authority.
 *  - unverified: the sources read do not state it for this vertical; shown as unverified, never as required or optional.
 * `sensitive: true` marks items that carry identity or banking details. They are named as documents to keep ready; this guide never
 * collects, stores or checks their contents.
 * Sources: the PMAY-U 2.0 Scheme Guidelines (MoHUA, cover "September 2024", pmaymis.gov.in copy; locators give the paragraph, printed
 * page and PDF page, printed = PDF - 14) and the PMAY-U 2.0 MIS FAQ page (shows no publication date).
 * Records are `pending_review`: a maintainer must approve them before any application window can be shown as open.
 */

export const VERIFIED_ON = '2026-12-07';

const GUIDELINES_URL = 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf';
const FAQ_URL = 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html';
const GUIDELINES_BASIS = 'Cover page reads "September 2024"; no day is printed.';
const FAQ_BASIS = 'FAQ page shows no publication or update date.';

const ev = (url, publishedOn, basis, value, quote, locator) => ({
  value,
  quote,
  locator,
  sourceUrl: url,
  publishedOn,
  publicationBasis: basis,
  lastVerifiedOn: VERIFIED_ON,
});
/** Guideline evidence; the printed page is derived from the PDF page. */
const G = (value, quote, where, pdfPage) => ev(GUIDELINES_URL, '2024-09', GUIDELINES_BASIS, value, quote, `${where}, printed p. ${pdfPage - 14} (PDF p. ${pdfPage})`);
const F = (value, quote, where) => ev(FAQ_URL, null, FAQ_BASIS, value, quote, where);

const item = (id, label, kind, evidence, { sensitive = false, note = '' } = {}) => ({ id, label, kind, sensitive, evidence, note });

const NOT_ANNOUNCED = Object.freeze({
  status: 'not_announced',
  opensOn: null,
  closesOn: null,
  noticeUrl: null,
  noticeDate: null,
  note:
    'No application window, deadline or "applications open" notice appears in the guidelines or the portal pages read, so no window is shown as open. Confirm on the official portal or with the Urban Local Body.',
});

const FAQ_GENERAL_DOCS = F(
  'The FAQ answer about documents for the application form: a copy of the Aadhaar card, bank account details, the undertaking in the prescribed format, land ownership documents in case of BLC, or any other documents specified by the State/UT/ULB/lender.',
  'The beneficiary need to submit copy of their Adhar Card, bank account details, undertaking for meeting eligibility criteria as per prescribed format, land ownership documents in case of BLC or any other documents specified by the States/UTs/ULBs/PLIs.',
  'FAQ, question "What documents needs to be submitted along with the application form under the scheme?"',
);
const OTHER_LOCAL = (label) =>
  item('other-local-documents', label, 'local_specific', FAQ_GENERAL_DOCS, {
    note: 'The portal says States, ULBs or lenders may specify other documents. Ask the ULB or lender for their current list.',
  });
const PRIORITY_PROOF = item(
  'priority-group-proof',
  'Proof of a priority category, only if you claim one (for example widow, person with disability, senior citizen, SC/ST)',
  'conditional',
  F(
    'Preference is given to widows, single women, persons with disabilities, senior citizens, transgenders, SC/ST, minorities and other weaker sections; the FAQ says proof of belonging to a preference group is required for records.',
    'the proof of persons belonging to the preference group is required for records',
    'FAQ, question on preference to weaker sections',
  ),
  { note: 'Priority is a preference, not a separate eligibility route. The accepted proof is set locally.' },
);

export const PMAY_U2_CHECKLIST_RECORDS = [
  {
    id: 'pmay-u2-docs-blc',
    vertical: 'BLC',
    name: 'Beneficiary Led Construction (BLC): documents to keep ready',
    administeringBody: 'MoHUA with States/UTs and Urban Local Bodies',
    sourceUrl: GUIDELINES_URL,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    application: NOT_ANNOUNCED,
    items: [
      item(
        'undertaking',
        'Self-undertaking in the prescribed BLC format (Annexure-2A)',
        'mandatory',
        G(
          'The Annexure-2A undertaking declares: no pucca house anywhere in India for the family; EWS with annual household income up to Rs 3,00,000; ownership of the land with valid documents, free of disputes; no benefit under another government housing scheme in the last 20 years; willingness to pay the beneficiary share within twelve months of the first instalment; residential use only; no sale or transfer for five years; no application under another PMAY-U 2.0 vertical.',
          'Self-Undertaking by Beneficiary under BLC',
          'Para 1.10 and Annexure-2A',
          69,
        ),
        { note: 'Signed by the applicant on the official format. The official format has a field for an Aadhaar number; give it only on the official form, never to a third party.' },
      ),
      item(
        'identity-proof',
        'Proof of identity (Aadhaar card, PAN, voter ID, passport or similar)',
        'mandatory',
        F(
          'The FAQ lists, for BLC: proof of identity (Aadhaar card, PAN, voter ID, passport etc.).',
          'Proof of Identity (Aadhaar card, PAN, voter ID, Passport etc.)',
          'FAQ, question "What are the documents required for availing of benefits under the BLC vertical?", item a',
        ),
        { sensitive: true },
      ),
      item(
        'address-proof',
        'Proof of address (ration card, utility bill or similar)',
        'mandatory',
        F('The FAQ lists, for BLC: proof of address (ration card, utility bills, etc.).', 'Proof of address (ration card, utility bills, etc.)', 'FAQ, BLC documents question, item b'),
      ),
      item(
        'income-certificate',
        'Income certificate',
        'mandatory',
        F('The FAQ lists, for BLC: an income certificate.', 'Income certificate', 'FAQ, BLC documents question, item c'),
        { note: 'EWS means annual household income up to Rs 3 lakh (guidelines para 3.3). States may redefine the EWS limit with MoHUA concurrence; ask the ULB which certificate it accepts.' },
      ),
      item(
        'land-ownership',
        'Land ownership documents',
        'mandatory',
        F('The FAQ lists, for BLC: land ownership documents. The guidelines add that the demand is registered "with necessary documents, including ownership proof of land".', 'Land ownership documents', 'FAQ, BLC documents question, item d; guidelines para 5.1.5 (printed p. 6, PDF p. 20)'),
      ),
      item(
        'no-pucca-affidavit',
        'Affidavit that the beneficiary does not own a pucca house',
        'mandatory',
        F('The FAQ lists, for BLC: an affidavit stating the beneficiary does not own a pucca house.', 'An affidavit stating the beneficiary does not own a pucca house', 'FAQ, BLC documents question, item e'),
      ),
      item(
        'bank-account',
        'Bank account details for direct benefit transfer',
        'mandatory',
        G(
          'Central assistance for BLC is paid by Direct Benefit Transfer to the bank account of the beneficiary, in three instalments of 40:40:20. The general FAQ document answer also lists bank account details.',
          'through Direct Benefit Transfer (DBT) mode to the bank account of beneficiary',
          'Para 5.1.12 (and the FAQ general documents answer)',
          21,
        ),
        { sensitive: true, note: 'Give bank details only on the official portal or to the ULB. Civic Help Setu never asks for them.' },
      ),
      item(
        'aadhaar-linkage',
        'Aadhaar or Aadhaar Virtual ID (the ULB attaches it in the government MIS)',
        'mandatory',
        G(
          'Eligible beneficiaries and family members should have an Aadhaar/Aadhaar Virtual ID integrated with their details. States/UTs must attach eligible beneficiaries with Aadhaar authentication in the MIS before the Centre sanctions the project. If a person has none, the State is to arrange enrolment on priority.',
          'should have an Aadhaar/ Aadhaar Virtual ID integrated with the details of beneficiaries',
          'Para 3.8 and para 5.1.10',
          17,
        ),
        { sensitive: true },
      ),
      item(
        'landless-patta',
        'Land right (patta) from the State, only if you have no land of your own',
        'conditional',
        G(
          'A landless family becomes eligible under BLC only if the State/UT, at its own expense, gives heritable but non-transferable land rights (patta).',
          'heritable, but non-transferable land rights (pattas)',
          'Para 5.1.2',
          20,
        ),
        { note: 'This is a State decision. Ask the ULB whether your State grants it.' },
      ),
      item(
        'building-plan',
        'Building or layout plan of the house',
        'conditional',
        G(
          'The implementing agency verifies the building plan; the layout plan is not insisted on where the State has given deemed approval or a pre-approved building plan.',
          'the layout plan shall not be insisted upon where States/UTs have given the exemption',
          'Para 5.1.6',
          21,
        ),
      ),
      PRIORITY_PROOF,
      item('household-survey-details', 'Household details the ULB survey form records (names, dates of birth, family members, address, years in the city, house type, bank details)', 'local_specific',
        G(
          'The Beneficiary Survey Form used by States/UTs/ULBs for sanctioning asks for the head of family\'s details, household category, whether a pucca house is owned, average annual household income, address, years in the present city, type of house, details of family members and bank details.',
          'Beneficiary Survey Form for all verticals of PMAY-U 2.0',
          'Annexure-3',
          72,
        ),
        { sensitive: true, note: 'This is what the ULB records, not a list of papers you must hand over. Fields vary with the State portal.' },
      ),
      OTHER_LOCAL('Any other documents your State or ULB specifies'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial BLC checklist from the Scheme Guidelines and the FAQ.' }],
  },
  {
    id: 'pmay-u2-docs-ahp',
    vertical: 'AHP',
    name: 'Affordable Housing in Partnership (AHP): documents to keep ready',
    administeringBody: 'MoHUA with States/UTs, ULBs and public or private implementing agencies',
    sourceUrl: GUIDELINES_URL,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    application: NOT_ANNOUNCED,
    items: [
      item(
        'undertaking',
        'Self-undertaking in the prescribed AHP format (Annexure-2B)',
        'mandatory',
        G(
          'The Annexure-2B undertaking declares: no pucca house anywhere in India for the family; EWS with annual household income up to Rs 3,00,000; no benefit under another government housing scheme in the last 20 years; willingness to pay the beneficiary share within the period set in the Agreement; no sale or transfer for five years; residential use only; no application under another PMAY-U 2.0 vertical.',
          'Self-Undertaking by Beneficiary under AHP',
          'Para 1.10 and Annexure-2B',
          70,
        ),
        { note: 'Signed on the official format. It has a field for an Aadhaar number; give it only on the official form.' },
      ),
      item(
        'portal-application',
        'Application form on the Unified Web Portal for a whitelisted private project or an open-market house',
        'conditional',
        G(
          'For private-sector AHP, interested EWS families fill the application form prescribed under PMAY-U 2.0 on the Unified Web Portal; the ULB verifies eligibility. EWS families who want an open-market house must also apply on the portal.',
          'fill the application form prescribed under PMAY-U 2.0 on Unified Web Portal',
          'Para 5.2.16 B(vi)-(vii)',
          28,
        ),
        { note: 'For public-agency AHP projects the guidelines say the ULB identifies eligible beneficiaries; the family-side documents for that route are not listed.' },
      ),
      item(
        'identity-and-bank',
        'Copy of Aadhaar card and bank account details',
        'conditional',
        FAQ_GENERAL_DOCS,
        { sensitive: true, note: 'The FAQ answer is not specific to AHP. Confirm with the ULB or the project agency; never share these with a broker.' },
      ),
      item(
        'agreement',
        'Agreement with the implementing agency (terms and beneficiary share timeline)',
        'conditional',
        G(
          'The AHP undertaking refers to the "Agreement under the PMAY-U 2.0 Scheme", which sets the period in which the beneficiary pays their share. The contents of the agreement are not published in the sources read.',
          'within stipulated time period as mentioned in Agreement under the PMAY-U 2.0 Scheme',
          'Annexure-2B, item 4',
          70,
        ),
      ),
      item(
        'booking-amount',
        'Booking amount receipt (a minimum amount charged by the State or agency, adjusted against your share)',
        'local_specific',
        G(
          'States/UTs/implementing agencies charge a minimum booking amount from beneficiaries; it is adjusted against the beneficiary share. The amount is not stated in the guidelines.',
          'shall charge minimum booking amount from the beneficiaries',
          'Para 5.2.4',
          24,
        ),
        { note: 'Pay only to the official implementing agency and get a receipt. The amount is set locally.' },
      ),
      PRIORITY_PROOF,
      item('income-proof', 'Income proof for EWS (annual household income up to Rs 3 lakh)', 'unverified', null, {
        note: 'The sources read state the EWS income limit and the declaration in Annexure-2B but not which income document an AHP applicant uploads. Ask the ULB.',
      }),
      item('allotment-papers', 'Allotment letter, sale agreement or other project papers', 'unverified', null, {
        note: 'The guidelines say allotment follows a transparent procedure approved by the State committee (para 5.2.12) but do not list the papers a family receives or must present.',
      }),
      OTHER_LOCAL('Any other documents the ULB or the project agency specifies'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial AHP checklist from the Scheme Guidelines and the FAQ.' }],
  },
  {
    id: 'pmay-u2-docs-arh',
    vertical: 'ARH',
    name: 'Affordable Rental Housing (ARH): documents to keep ready',
    administeringBody: 'MoHUA with States/UTs, ULBs, concessionaires and entities',
    sourceUrl: GUIDELINES_URL,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      ...NOT_ANNOUNCED,
      note:
        'No tenant application window, deadline or "applications open" notice was found. How a tenant applies and which documents are asked is not described in the sources read, so most items below are unverified. Rental stock is shown by each ULB and on the portal.',
    },
    items: [
      item(
        'rent-agreement',
        'Rent agreement signed with the ULB, concessionaire or entity',
        'mandatory',
        G(
          'States/UTs/ULBs/concessionaire and tenants (including institutions) sign a rent agreement under the applicable rules; tenure of stay is set in it. ARH is governed by the Model Tenancy Act or State laws on its lines.',
          'States/UTs/ULBs/Concessionaire and tenants (including institutions) will sign a rent agreement',
          'Para 5.3.6 A(vii)',
          32,
        ),
        { note: 'This is signed with the operator, not a paper you prepare in advance. Read the rent, the escalation and the tenure before signing.' },
      ),
      item(
        'rental-stock-details',
        'Details of the available ARH project, rent and occupancy (to choose a project)',
        'conditional',
        G(
          'ULBs, concessionaires and entities display available ARH stock, rent details and project-wise occupancy on the Unified Web Portal and the ULB website, updated daily.',
          'will be displayed and updated on daily basis by ULB/Concessionaire/ Entity on Unified Web portal',
          'Para 5.3.5',
          31,
        ),
      ),
      item('identity-proof', 'Proof of identity', 'unverified', null, {
        sensitive: true,
        note: 'The general FAQ document answer names the Aadhaar card, but it is not stated for ARH tenants. Ask the ULB or operator.',
      }),
      item('address-proof', 'Proof of address or city residence', 'unverified', null, { note: 'Not stated for ARH tenants in the sources read.' }),
      item('income-proof', 'Income proof for EWS (up to Rs 3 lakh) or LIG (up to Rs 6 lakh)', 'unverified', null, {
        note: 'The portal says EWS and LIG households can avail ARH, but no income document is named.',
      }),
      item('occupation-proof', 'Proof of employment, institution or occupation (for employees, workers, students, street vendors and similar groups)', 'unverified', null, {
        note: 'The guidelines name these groups as targets (para 5.3.1) and say entities may house their own employees (para 5.3.6 B(i)), but no proof is specified.',
      }),
      OTHER_LOCAL('Any other documents the ULB, concessionaire or entity specifies'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial ARH checklist; most applicant documents are unverified because the sources read do not list them.' }],
  },
  {
    id: 'pmay-u2-docs-iss',
    vertical: 'ISS',
    name: 'Interest Subsidy Scheme (ISS): documents to keep ready',
    administeringBody: 'MoHUA through Central Nodal Agencies and Primary Lending Institutions (banks and housing finance companies)',
    sourceUrl: GUIDELINES_URL,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    application: NOT_ANNOUNCED,
    items: [
      item(
        'undertaking',
        'Self-undertaking in the prescribed ISS format (Annexure-2C)',
        'mandatory',
        G(
          'The Annexure-2C undertaking declares: no pucca house anywhere in India for the family; EWS/LIG/MIG with annual household income up to Rs 9,00,000; no benefit under another government housing scheme in the last 20 years; willingness to pay the beneficiary share as per the Agreement; no sale or transfer for five years from the first subsidy instalment; residential use only; no application under another PMAY-U 2.0 vertical.',
          'Self-Undertaking by Beneficiary under ISS',
          'Para 1.10 and Annexure-2C',
          71,
        ),
        { note: 'Signed on the official format. It has a field for an Aadhaar number; give it only on the official form.' },
      ),
      item(
        'income-self-certificate',
        'Self-certificate or affidavit of income (the EWS, LIG or MIG band)',
        'mandatory',
        G(
          'For identification as EWS/LIG/MIG, an individual loan applicant submits a self-certificate/affidavit as proof of income. A false income declaration after benefit is taken can lead to legal proceedings.',
          'an individual loan applicant will submit self-certificate/affidavit as proof of income',
          'Para 5.4.2 and para 5.4.5 (v)',
          37,
        ),
      ),
      item(
        'identity-proof',
        'Proof of identity (Aadhaar card and PAN card)',
        'conditional',
        F(
          'The FAQ says documents for ISS may include proof of identity (Aadhaar card and PAN card), proof of address, an income certificate and any other documents specified by MoHUA or the lender.',
          'Documents for availing ISS benefit may include Proof of identity (Aadhaar card & PAN card)',
          'FAQ, question "What documents are required to apply for the Interest Subsidy Scheme?"',
        ),
        { sensitive: true, note: 'Worded as "may include"; the lender confirms what it needs. The guidelines require lenders to link the beneficiary to Aadhaar or Aadhaar Virtual ID to avoid duplication (para 5.4.7).' },
      ),
      item(
        'address-proof',
        'Proof of address',
        'conditional',
        F('The FAQ lists proof of address among the documents ISS applicants may need.', 'Proof of address, Income certificate, any other documents as specified by MoHUA or PLIs', 'FAQ, ISS documents question'),
      ),
      item(
        'income-certificate',
        'Income certificate',
        'conditional',
        F('The FAQ lists an income certificate among the documents ISS applicants may need. The guidelines separately accept a self-certificate/affidavit (see the income self-certificate item); the two statements are not reconciled here.', 'Proof of address, Income certificate, any other documents as specified by MoHUA or PLIs', 'FAQ, ISS documents question; guidelines para 5.4.2 (printed p. 23, PDF p. 37)'),
        { note: 'Ask the lender whether it wants the certificate in addition to the self-certificate.' },
      ),
      item(
        'portal-demand',
        'Demand registered on the Unified Web Portal with the lender (PLI) chosen',
        'mandatory',
        G(
          'Eligible beneficiaries register their demand on the Unified Web Portal, which forwards the application to the lender. The FAQ says a beneficiary cannot apply for the subsidy directly through a lender.',
          'eligible beneficiaries will be required to register their demand through Unified web-portal',
          'Para 5.4.8; FAQ, question on applying directly through lenders',
          38,
        ),
      ),
      item(
        'loan-records',
        'Home loan sanction and disbursal records dated on or after 01.09.2024, within the loan, house value and area limits',
        'mandatory',
        G(
          'Subsidy applies to home loans sanctioned and disbursed on or after 01.09.2024. Only a loan up to Rs 25 lakh on a house valued up to Rs 35 lakh qualifies, with carpet area up to 120 sqm; the borrower name should match the housing loan account. The lender files the claim.',
          'home loans sanctioned and disbursed on 01.09.2024 or after',
          'Para 5.4.1, para 5.4.5 (iv), para 5.4.4 table and Annexure-7',
          37,
        ),
        { note: 'These are lender records. Ask the lender for the sanction letter and loan account details; do not post them online.' },
      ),
      item(
        'layout-plan',
        'Approved layout plan of the house, where required',
        'conditional',
        G(
          'The subsidy is given to beneficiaries who have submitted the approved layout plan to the lender as per State guidelines; lenders need not insist on it where the State exempts houses with deemed approval or a pre-approved building plan.',
          'who have submitted the approved layout plan to the PLIs as per guidelines of States/UTs',
          'Para 5.4.11',
          38,
        ),
      ),
      item(
        'caste-self-declaration',
        'Caste category: a self-declaration is allowed (no caste certificate needed to be collected)',
        'conditional',
        F('In the ISS FAQ, asked whether collecting a caste certificate for SC, ST or OBC is mandatory, the portal answers that a self-declaration is allowed.', 'Self-declaration is allowed.', 'FAQ, ISS section, question on caste certificate'),
      ),
      item(
        'co-borrower-details',
        'Details of the co-borrower or spouse, if there is one',
        'conditional',
        G(
          'The lender\'s master data for ISS records borrower and co-borrower details, including name as per Aadhaar, Aadhaar/Virtual ID, PAN, spouse details, household category and income band.',
          'Co-Borrower Details',
          'Annexure-7, section 4',
          94,
        ),
        { sensitive: true, note: 'Collected by the lender. Family members taking loans on the same property count as one family for income (para 5.4.5 ii).' },
      ),
      item('property-documents', 'Property or title documents for the house being bought or built', 'unverified', null, {
        note: 'The sources read do not list property papers. The lender sets its own requirement.',
      }),
      OTHER_LOCAL('Any other documents MoHUA or your lender specifies'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial ISS checklist from the Scheme Guidelines and the FAQ.' }],
  },
];

export const FRAUD_WARNING =
  'Civic Help Setu does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee, and does not store or read your documents. Apply only on the official PMAY-U 2.0 portal (pmaymis.gov.in), at a Common Service Centre, or at your Urban Local Body. No agent can promise or sell a house or a place on a list.';
