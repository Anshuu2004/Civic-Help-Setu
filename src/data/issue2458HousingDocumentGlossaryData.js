/**
 * @file issue2458HousingDocumentGlossaryData.js
 * @description Versioned, source-grounded plain-language glossary of the papers a first-time PMAY-Urban 2.0 applicant meets (#2458).
 *
 * One entry per term. Each entry says, per vertical (BLC, AHP, ARH, ISS), how the official sources treat it:
 *  - required: an official source lists it as a document or declaration for that vertical (mandatory eligibility or application paper);
 *  - may_be_required: the source says documents "may include" it;
 *  - priority_proof: it only proves a preference group; it is not an eligibility condition;
 *  - local: the source leaves it to the State, ULB or lender;
 *  - not_listed: the sources read do not name it for that vertical (shown as unverified, never as "not required").
 * Every fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }; `quote` is a short verbatim excerpt
 * machine-checked against the fetched text on 2026-12-07. Sources: PMAY-U 2.0 Scheme Guidelines (cover "September 2024"; PDF page
 * numbers count from the first PDF page), the PMAY-U 2.0 portal FAQ page (no date printed), the portal home page (no date printed) and
 * a PIB release (10 Dec 2023). `publishedOn: null` means no full date is printed; nothing is guessed.
 * Who issues the income, domicile, caste and disability papers is NOT stated in the PMAY sources, so it is recorded as a gap and is
 * never filled from memory. Records are `pending_review`.
 */

export const VERIFIED_ON = '2026-12-07';

const G2 = 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf';
const FAQ = 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html';
const HOME = 'https://pmaymis.gov.in/PMAYMIS2_2024/PmayDefault.aspx';
const PIB = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1984674';
const G2_BASIS = 'Cover prints "September 2024"; no day is printed.';
const FAQ_BASIS = 'The FAQ page prints no publication or update date.';
const HOME_BASIS = 'The home page prints no publication date; it lists news items up to 5th Oct 2026.';

const f = (value, sourceUrl, publishedOn, publishedBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: VERIFIED_ON,
});
const g2 = (value, locator, quote) => f(value, G2, null, G2_BASIS, locator, quote);
const faq = (value, locator, quote) => f(value, FAQ, null, FAQ_BASIS, locator, quote);
const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: VERIFIED_ON });
const req = (level, factKey) => ({ level, factKey });
const NONE = Object.freeze({ level: 'not_listed', factKey: null });

export const VERTICALS = Object.freeze(['blc', 'ahp', 'arh', 'iss']);
export const VERTICAL_LABELS = Object.freeze({
  blc: 'Beneficiary Led Construction (BLC): the family builds on its own land',
  ahp: 'Affordable Housing in Partnership (AHP): flats built by agencies or developers',
  arh: 'Affordable Rental Housing (ARH): rented homes',
  iss: 'Interest Subsidy Scheme (ISS): subsidy on a home loan',
});

const ISS_DOCS = faq(
  'For ISS the FAQ says the documents "may include" proof of identity (Aadhaar card and PAN card), proof of address, an income certificate, and any other documents specified by MoHUA or the lenders.',
  'FAQ, question "What documents are required to apply for the Interest Subsidy Scheme?"',
  'Documents for availing ISS benefit may include Proof of identity',
);
const BLC_DOCS = faq(
  'For BLC the FAQ lists five documents: proof of identity, proof of address, an income certificate, land ownership documents and an affidavit that the beneficiary does not own a pucca house.',
  'FAQ, BLC question "What are the documents required for availing of benefits under the BLC vertical?", items a to e',
  'c. Income certificate',
);

export const GLOSSARY_RECORDS = [
  {
    id: 'term-income-certificate',
    term: 'Income certificate',
    kind: 'document',
    sensitive: false,
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), through States/UTs and Urban Local Bodies (ULBs)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024; scheme years are not restated here)',
    sourceUrl: G2,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    requirements: { blc: req('required', 'blcList'), ahp: NONE, arh: NONE, iss: req('may_be_required', 'issList') },
    facts: {
      blcList: BLC_DOCS,
      issList: ISS_DOCS,
      incomeBands: g2(
        'The scheme defines EWS households as those with annual income up to Rs 3 lakh. The income paper is how a household shows which band it is in; the band decides the vertical it can use.',
        'Clause 3.3, PDF page 17',
        'EWS households are defined as households with an annual income of up to 3 lakh',
      ),
      issSelfDeclaration: faq(
        'For ISS income, the FAQ says a self-declaration can be made, but the lender\'s credit appraisal of income is final.',
        'FAQ, ISS question on income proof',
        'the credit appraisal on income of beneficiary family done by PLIs shall be considered as final',
      ),
    },
    gaps: [
      gap('which office issues the income certificate', 'The PMAY sources read do not say who issues it. Ask the ULB which certificate it accepts and which State office issues it.'),
      gap('income certificate for AHP and ARH', 'The FAQ document lists read cover BLC and ISS only; no list for AHP or ARH was found, so it is unverified for those verticals.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from PMAY-U 2.0 guidelines clause 3.3 and the portal FAQ.' }],
  },
  {
    id: 'term-domicile-certificate',
    term: 'Domicile certificate',
    kind: 'document',
    sensitive: false,
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), through States/UTs and Urban Local Bodies (ULBs)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: FAQ,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    requirements: { blc: NONE, ahp: NONE, arh: NONE, iss: NONE },
    facts: {
      urbanResidence: faq(
        'What the FAQ states instead of a domicile paper: families "living in urban areas" with no pucca house anywhere in the country are eligible. It does not name a domicile certificate.',
        'FAQ, question on who is eligible',
        'living in urban areas, having no pucca house either in his / her name',
      ),
      localDocuments: faq(
        'The FAQ lets States, ULBs and lenders specify "any other documents". A State or ULB may therefore ask for residence proof; this guide cannot say whether yours does.',
        'FAQ, question "What documents needs to be submitted along with the application form under the scheme?"',
        'or any other documents specified by the States/UTs/ULBs/PLIs',
      ),
    },
    gaps: [
      gap('whether a domicile certificate is required', 'Neither the guidelines nor the FAQ read names a domicile certificate as a PMAY-U 2.0 document. Whether a State or ULB asks for one is unverified: ask the ULB.'),
      gap('which office issues a domicile certificate', 'Not stated in the PMAY sources. Issued by State authorities; the State rule was not read.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record; the sources name no domicile paper, kept as an honest gap.' }],
  },
  {
    id: 'term-caste-certificate',
    term: 'Caste certificate (SC/ST)',
    kind: 'document',
    sensitive: false,
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), through States/UTs and Urban Local Bodies (ULBs)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: FAQ,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    requirements: { blc: req('priority_proof', 'priorityProof'), ahp: req('priority_proof', 'priorityProof'), arh: req('priority_proof', 'priorityProof'), iss: req('priority_proof', 'priorityProof') },
    facts: {
      priorityProof: faq(
        'Housing is for all eligible beneficiaries. Belonging to SC/ST gives a preference, not eligibility, and proof of belonging to the preference group is required "for records". The FAQ answer does not name the certificate or the issuing office.',
        'FAQ, question "Is it mandatory to submit caste certificate in SC and ST Category?"',
        'the proof of persons belonging to the preference group is required for records',
      ),
      preferenceGroups: faq(
        'Preference is given to widows, single women, persons with disabilities, senior citizens, transgenders, SC/ST, minorities and other weaker and vulnerable sections.',
        'FAQ, question on weaker sections',
        'preference under the Scheme is given to Widows, Single Women, Persons with Disabilities',
      ),
    },
    gaps: [
      gap('which office issues a caste certificate', 'Not stated in the PMAY sources. Ask the ULB which certificate it accepts and which State office issues it.'),
      gap('how a preference changes the order of selection', 'The FAQ does not say how much weight a preference carries. It is a preference, never an approval guarantee.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the portal FAQ answers on preference and caste certificate.' }],
  },
  {
    id: 'term-disability-udid',
    term: 'Disability certificate / UDID card',
    kind: 'document',
    sensitive: true,
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA); the UDID project is run by the Department of Empowerment of Persons with Disabilities (DEPwD)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: FAQ,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    requirements: { blc: req('priority_proof', 'preferenceGroups'), ahp: req('priority_proof', 'preferenceGroups'), arh: req('priority_proof', 'preferenceGroups'), iss: req('priority_proof', 'preferenceGroups') },
    facts: {
      preferenceGroups: faq(
        'Persons with disabilities are a preference group. The preference is not an eligibility condition. The FAQ does not name UDID or any particular certificate.',
        'FAQ, question on weaker sections',
        'Persons with Disabilities, Senior Citizens, Transgenders',
      ),
      groundFloor: g2(
        'In AHP projects, families with a person with disability and senior citizens may be allotted a house preferably on the ground floor or lower floors.',
        'Clause 5.2.12, PDF page 25',
        'families with person with disability and senior citizens may be allotted house preferably on the ground floor or lower floors',
      ),
      udidProject: f(
        'PIB says the Department of Empowerment of Persons with Disabilities (DEPwD) started the Unique Disability ID (UDID) card project in 2017 to give persons with disabilities a unique identity and build a database. This is background; PMAY does not say UDID is required.',
        PIB, '2023-12-10', 'PIB release posted 10 DEC 2023.',
        'PIB release, second paragraph',
        'initiated the Unique Disability ID (UDID)Card project',
      ),
    },
    gaps: [
      gap('whether PMAY-U 2.0 requires a UDID card', 'Not stated in the sources read. A State or ULB may accept another disability certificate; ask the ULB.'),
      gap('how to apply for a UDID card or disability certificate', 'The UDID portal (swavlambancard.gov.in) could not be read as text here, so the application steps are unverified. Use only that official portal or the district medical authority.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the portal FAQ, the guidelines AHP allotment clause and a PIB release.' }],
  },
  {
    id: 'term-land-title',
    term: 'Land title / land ownership document',
    kind: 'document',
    sensitive: false,
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), through States/UTs and Urban Local Bodies (ULBs)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: G2,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    requirements: { blc: req('required', 'ownershipProof'), ahp: NONE, arh: NONE, iss: NONE },
    facts: {
      ownershipProof: g2(
        'For BLC the beneficiary approaches the ULB or the portal with necessary documents including ownership proof of land. The guidelines do not list the accepted types of land paper.',
        'Clause 5.1.5, PDF page 20',
        'with necessary documents, including ownership proof of land',
      ),
      faqLandDocs: faq('The FAQ list of BLC documents includes "Land ownership documents".', 'FAQ, BLC documents question, item d', 'd. Land ownership documents'),
    },
    gaps: [
      gap('accepted types of land paper, inherited or co-owned land', 'Not answered by the sources read. The ULB decides; see the land-title explainer (#2459) for the researched BLC land records.'),
      gap('land paper for AHP, ARH and ISS households', 'The household does not submit land papers in the clauses read; the project agency or lender does. Unverified for any State-specific rule.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from guidelines clause 5.1.5 and the portal FAQ.' }],
  },
  {
    id: 'term-patta',
    term: 'Patta (land right for a landless family)',
    kind: 'document',
    sensitive: false,
    implementingBody: 'States/UTs (the guidelines let them give pattas at their own expense)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: G2,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    requirements: { blc: req('local', 'pattaOption'), ahp: NONE, arh: NONE, iss: NONE },
    facts: {
      pattaOption: g2(
        'For landless families, States/UTs may at their own expense give heritable but non-transferable land rights (pattas), which makes the family eligible under BLC. It is a State choice, not a guaranteed entitlement.',
        'Clause 5.1.2, PDF page 20',
        'heritable, but non-transferable land rights (pattas) to the family, making them eligible beneficiaries under the BLC vertical',
      ),
      otherVerticals: faq(
        'The FAQ says a houseless family without land can also use the AHP and ISS verticals as per its choice and eligibility.',
        'FAQ, question on landless beneficiaries',
        'beneficiaries can also avail benefits under Affordable Housing in Partnership (AHP) and Interest Subsidy Scheme (ISS)',
      ),
    },
    gaps: [gap('whether your State gives pattas and which office issues them', 'Not answered by the sources read. Ask the ULB or the district revenue office.')],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from guidelines clause 5.1.2 and the portal FAQ.' }],
  },
  {
    id: 'term-bank-proof',
    term: 'Bank account details (bank proof)',
    kind: 'document',
    sensitive: true,
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), through States/UTs and Urban Local Bodies (ULBs)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: FAQ,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    requirements: { blc: req('required', 'applicationDocs'), ahp: req('required', 'applicationDocs'), arh: req('required', 'applicationDocs'), iss: req('required', 'applicationDocs') },
    facts: {
      applicationDocs: faq(
        'The FAQ answer on documents with the application form lists bank account details. It does not say which proof (passbook, cancelled cheque) is accepted.',
        'FAQ, question "What documents needs to be submitted along with the application form under the scheme?"',
        'bank account details, undertaking for meeting eligibility criteria as per prescribed format',
      ),
      dbt: faq(
        'Central Assistance for BLC is released by Direct Benefit Transfer to the beneficiary\'s bank account in three instalments of 40:40:20, linked to construction progress.',
        'FAQ, BLC funding question',
        'directly through Direct Benefit Transfer (DBT) to the bank accounts of beneficiaries of BLC component',
      ),
    },
    gaps: [gap('accepted bank proof and the account type', 'Not stated in the sources read. Ask the ULB. Never share bank details, OTPs or passbook scans with an agent or on an unofficial page.')],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the portal FAQ.' }],
  },
  {
    id: 'term-family-details',
    term: 'Family details (who counts as the family)',
    kind: 'declaration',
    sensitive: false,
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), through States/UTs and Urban Local Bodies (ULBs)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: G2,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    requirements: { blc: req('required', 'familyDefinition'), ahp: req('required', 'familyDefinition'), arh: req('required', 'familyDefinition'), iss: req('required', 'familyDefinition') },
    facts: {
      familyDefinition: g2(
        'A beneficiary family is a husband, wife, and unmarried sons and/or unmarried daughters. The family must not own a pucca house in any member\'s name anywhere in India.',
        'Clause 1.3, PDF page 15',
        'A beneficiary family will comprise of husband, wife, unmarried sons and/or unmarried',
      ),
      faqFamily: faq('The FAQ defines the beneficiary as a family of husband, wife and unmarried children.', 'FAQ, question on the definition of beneficiary family', 'A beneficiary is defined as a family comprising of husband, wife and unmarried children.'),
    },
    gaps: [gap('how dependent parents, widows or single persons are treated in the family unit', 'The definition read does not address them. Ask the ULB; the FAQ has a separate question on dependent parents that was not quoted here.')],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from guidelines clause 1.3 and the portal FAQ.' }],
  },
  {
    id: 'term-prescribed-undertaking',
    term: 'Prescribed undertaking (self-declaration)',
    kind: 'declaration',
    sensitive: false,
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), through States/UTs and Urban Local Bodies (ULBs)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: G2,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    requirements: { blc: req('required', 'undertaking'), ahp: req('required', 'undertaking'), arh: req('required', 'undertaking'), iss: req('required', 'undertaking') },
    facts: {
      undertaking: g2(
        'The beneficiary gives an undertaking, in the format at Annexure-2 (A, B and C) of the guidelines, declaring that the income criteria are met and that no pucca house is owned in the name of the applicant or any family member anywhere in India.',
        'Clause 1.10, PDF page 16',
        'An undertaking from the beneficiary will be taken as a declaration of the fulfilment of',
      ),
      faqUndertaking: faq(
        'The FAQ lists "undertaking for meeting eligibility criteria as per prescribed format" among the documents submitted with the application form.',
        'FAQ, application documents question',
        'undertaking for meeting eligibility criteria as per prescribed format',
      ),
    },
    gaps: [gap('which Annexure-2 sub-format applies to which vertical', 'The clause names Annexure-2 (A, B and C). Which one applies to ARH or ISS was not read; use only the format on the official portal or from the ULB.')],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from guidelines clause 1.10 and the portal FAQ.' }],
  },
];

/** How a citizen applies, with the routes the portal names. No window is shown as open: no dated notice of one was read. */
export const APPLICATION_ROUTES = Object.freeze({
  portalUrl: HOME,
  routeFact: faq(
    'A household can apply through the Unified Web Portal of PMAY-U 2.0, a Common Service Centre (CSC), or by visiting its Urban Local Body.',
    'FAQ, question "How beneficiary can apply for the housing under the scheme?"',
    'through Unified Web Portal of the PMAY-U 2.0, Common Service Centres (CSC) or by visiting the concerned Urban Local Bodies',
  ),
  grievanceFact: faq(
    'Complaints can be lodged through CPGRAMS or through the PMAY-U 2.0 portal; complaints received are forwarded to the State/UT concerned. See the grievance directory (#2460) for the researched escalation levels.',
    'FAQ, question on complaints',
    'the applicants also have option of filling complaint through PMAY-U 2.0 portal for redressal of grievance',
  ),
  homeFact: f(
    'The portal home page offers "Applicant Login", "List of Applicant" and "Apply for PMAY-U 2.0" links. No dated notice of an open application window was read, so no window is shown as open.',
    HOME, null, HOME_BASIS, 'Home page navigation', 'Apply for PMAY-U 2.0',
  ),
  windowStatus: 'not_announced',
  note: 'No dated official notice of an application window was read. Confirm on pmaymis.gov.in or at the ULB.',
});

/** Static Civic Help Setu safety copy. It is our own guidance, not a fact read from a source. */
export const SAFETY_NOTES = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of certificates. Do not type them here.',
  'Do not pay an agent or any person to "arrange" a certificate or a PMAY sanction. Ask the Urban Local Body (ULB) office what it requires.',
  'Never share an OTP with anyone who says they are helping with a housing application.',
  'Use only links on pmay-urban.gov.in or pmaymis.gov.in, and check the address in the browser before signing in.',
  'A document that gives a preference (for example SC/ST or disability) does not guarantee approval.',
]);
