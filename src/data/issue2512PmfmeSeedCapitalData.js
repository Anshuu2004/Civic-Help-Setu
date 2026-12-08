/**
 * @file issue2512PmfmeSeedCapitalData.js
 * @description Source-grounded records for PMFME seed capital for self-help group (SHG) members in food processing, and the
 * contrast with the individual credit-linked subsidy (#2512).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the PMFME scheme guidelines PDF and FAQ PDF on pmfme.mofpi.gov.in, the Ministry of Food Processing Industries (MoFPI) scheme
 * page, and PIB documents of 2025 and 2026. `publishedOn: null` means no publication date is printed; `dateBasis` then says what is
 * printed. `quote` is a short verbatim phrase (25 words or fewer) machine-checked against the fetched text.
 *
 * Scheme period: the guidelines approve 2020-21 to 2024-25; PIB of 22 May 2026 says it "has been extended till September 2026";
 * a PIB backgrounder says it runs 2020-21 to 2025-26; PIB of 12 Dec 2025 says no new measures were implemented after August 2025.
 * No source read says the scheme continues after September 2026. `periodEndsOn` is therefore 2026-09-30 (the source gives only
 * the month; any day in September gives the same status on 2026-12-07), and with no continuation source the programme is shown
 * as `period_ended_continuation_unconfirmed`, never as current.
 *
 * NOT READ: the PMFME portal pages themselves (pmfme.mofpi.gov.in is a script-driven site whose text is not in the page source),
 * the State Nodal Agency contact list and the District Resource Person list (both linked from the MoFPI page, not opened), and any
 * State Rural Livelihoods Mission page. All records are `pending_review`.
 */

export const VERIFIED = '2026-12-07';

export const BENEFIT_TYPES = Object.freeze({
  'federation-grant-then-member-loan': 'The Government gives a grant to the SHG federation. The federation then lends it to members, who repay it to the SHG. The member receives a loan, not a grant.',
  'credit-linked-subsidy': 'A bank loan pays for the project and the Government adds a capital subsidy after conditions are met. It is not free machinery and not a loan waiver.',
  service: 'Training, handholding or a helpline rather than money or goods.',
});

export const URLS = Object.freeze({
  guidelines: 'https://pmfme.mofpi.gov.in/newsletters/docs/SchemeGuidelines.pdf',
  faq: 'https://pmfme.mofpi.gov.in/massets/documents/login/login_faq.pdf',
  scheme: 'https://www.mofpi.gov.in/schemes/pmfme',
  pib2026May: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2264199&reg=3&lang=1',
  pib2025Dec: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2202880&reg=1&lang=1',
  pib2025Sep: 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/sep/doc202592626401.pdf',
});

export const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const guide = (value, locator, quote) => fact(value, URLS.guidelines, null,
  'No publication date printed in the document. It states an outlay "over a period of five years from 2020-21 to 2024-25".', locator, quote);
const scheme = (value, locator, quote) => fact(value, URLS.scheme, null,
  'No publication date for the scheme text. The page prints "Content Last Updated On: 30.11.2026" for the whole site.', locator, quote);
const faq = (value, locator, quote) => fact(value, URLS.faq, '2021-12-07',
  'Printed in the document title: "Frequently asked questions (7.12.2021)".', locator, quote);
const pib = (value, url, posted, iso, locator, quote) => fact(value, url, iso, `Printed on the page: "Posted On: ${posted} by PIB Delhi".`, locator, quote);

export const SAFETY_WARNINGS = Object.freeze([
  'Seed capital is paid to the SHG federation as a grant and reaches the member as a repayable loan. It is not a personal grant and is not equipment.',
  'The member does not pay anyone to "release" seed capital. The scheme FAQ says no processing or application fee is charged. Do not pay agents.',
  'The individual credit-linked subsidy is a different benefit: it needs a bank loan and is credited after three years if the loan stays standard.',
  'Do not share OTPs, passwords or bank PINs. This service does not collect Aadhaar, bank details, OTPs or original documents.',
  'The newest official source says the scheme was extended only till September 2026. No source read says it continues, so do not treat it as open now; ask the State Nodal Agency or the District Resource Person.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: URLS.scheme, purpose: 'MoFPI scheme page: components, seed capital limits, links to the portal, State Nodal Agency and District Resource Person lists.', httpStatusOn20261207: 200 },
  { url: URLS.guidelines, purpose: 'PMFME Scheme Guidelines (PDF): the primary rules document.', httpStatusOn20261207: 200 },
  { url: URLS.faq, purpose: 'PMFME FAQ (PDF, 7 Dec 2021): eligibility, application and fees.', httpStatusOn20261207: 200 },
  { url: 'https://pmfme.mofpi.gov.in/', purpose: 'PMFME portal entry page. A script-driven site; it was not used here as an application link.', httpStatusOn20261207: 200 },
]);

const programme = {
  period: '2020-21 to 2024-25 per the guidelines; PIB of 22 May 2026 says extended till September 2026',
  periodEndsOn: '2026-09-30',
  continuation: null,
};

const related = [
  { directory: '#2493', id: 'nrlm-shg-capitalisation-support', note: 'DAY-NRLM revolving fund and community investment fund are separate; PMFME seed capital is for SHG members already doing food processing.' },
];

export const PMFME_RECORDS = [
  {
    id: 'pmfme-shg-seed-capital',
    name: 'PMFME: seed capital for SHG members engaged in food processing',
    scheme: 'PM Formalisation of Micro Food Processing Enterprises (PMFME)',
    benefitType: 'federation-grant-then-member-loan',
    regions: ['central'],
    audiences: ['shg-member'],
    administeringBody: 'Ministry of Food Processing Industries, with State Nodal Agencies and State Rural Livelihoods Missions',
    geographicCoverage: 'Nationwide through States and UTs (centrally sponsored scheme)',
    programme,
    application: {
      route: 'through_shg_federation',
      selfRegistration: 'not_applicable',
      note: 'Seed capital reaches a member through the SHG federation, which gets it from the State Nodal Agency or State Rural Livelihoods Mission. No direct application form for a member was found. Application status: not announced; the scheme period read has ended.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related,
    facts: {
      amount: guide(
        'Seed capital of Rs 40,000 per SHG member for working capital and for buying small tools.',
        'Para 5.3.2 (i)',
        'Seed capital @ Rs40,000/- per member of SHG for working capital and purchase of small tools would be provided under the scheme',
      ),
      perGroupCap: scheme(
        'The MoFPI page says up to Rs 40,000 per SHG member, to a maximum of Rs 4 lakh per SHG, for small equipment and tools and working capital. The guidelines do not print the Rs 4 lakh cap.',
        'Section 3 Seed Capital',
        'Seed capital provision upto Rs. 40,000/- per SHG member maximum upto Rs. 4 lakhs per SHG',
      ),
      federationRoute: guide(
        'The money is given as a grant to the SHG federation by the State Nodal Agency or State Rural Livelihoods Mission. The federation lends it to members, who repay it to the SHG.',
        'Para 5.3.2 (iv)',
        'This would be given as grant to the SHG federation by SNA/ SRLM.',
      ),
      whyFederation: guide(
        'Not all members of an SHG do food processing, so the seed capital is provided at the federation level.',
        'Para 5.3.2 (iii)',
        'seed capital would be provided at the federation level of SHGs',
      ),
      memberEligibility: guide(
        'Only SHG members who are presently engaged in food processing are eligible.',
        'Para 5.3.6 (i)',
        'Only SHG members that are presently engaged in food processing would be eligible',
      ),
      commitment: guide(
        'The member must commit to use the amount for working capital and small tools, and give that commitment to the SHG and the federation.',
        'Para 5.3.6 (ii)',
        'give a commitment in this regard to the SHG and SHG federation',
      ),
      detailsCollected: guide(
        'Before giving seed capital the federation collects, for each member: the product processed, other activities, annual turnover, and the source of raw materials and marketing of produce. These are the only utilisation-type records the guidelines name.',
        'Para 5.3.6 (iii)',
        'Before providing the seed capital, SHG Federation should collect the following basic details for each of the members',
      ),
      priority: guide(
        'Priority, not eligibility: SHGs working on One District One Product (ODOP) produce get priority in giving seed capital.',
        'Para 5.3.2 (ii)',
        'Priority would be given for SHGs involved in ODOP produce in giving seed capital',
      ),
      training: scheme(
        'Seed capital beneficiaries engaged in micro food processing are eligible for a 1-day (8-hour) training programme.',
        'Section 5 Capacity Building, item ii',
        'SHG beneficiaries of Seed Capital under PMFME scheme engaged in micro food processing are eligible to avail 1 days (8 Hours) training program.',
      ),
      handholding: guide(
        'Trained resource persons of State Rural Livelihood Missions are to be used for training, upgradation of units, project report preparation and handholding of SHGs.',
        'Para 5.3.5',
        'local resource persons of SRLM having expertise in agro-produce would be utilized for training',
      ),
      districtResourcePerson: scheme(
        'The MoFPI page links a "Know Your DRP" list of District Resource Persons for handholding. The list itself was not opened, so no contact is recorded.',
        'Section 2 Credit Linked Subsidy, item (g)',
        'District Resource Persons(DRP) are nominated for handholding of beneficiary',
      ),
      women: pib(
        'The Government told Parliament that seed capital of Rs 40,000 per SHG member is provisioned for working capital and small tools for women SHG members engaged in food processing.',
        URLS.pib2025Dec, '12 DEC 2025 2:09PM', '2025-12-12',
        'Paragraph on women, SC and ST entrepreneurs',
        'Seed Capital support of Rs. 40000 per SHG member is provisioned for working capital and purchase of small tools',
      ),
      progress: pib(
        'As of 22 May 2026, seed capital assistance had been approved for more than 4 lakh SHG members.',
        URLS.pib2026May, '22 MAY 2026 5:29PM', '2026-05-22',
        'Paragraph on progress',
        'Seed Capital assistance has been approved for more than 4 lakhs SHG members.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PMFME guidelines, the MoFPI scheme page and PIB.' }],
  },
  {
    id: 'pmfme-individual-credit-linked-subsidy',
    name: 'PMFME: individual unit credit-linked subsidy (not seed capital)',
    scheme: 'PM Formalisation of Micro Food Processing Enterprises (PMFME)',
    benefitType: 'credit-linked-subsidy',
    regions: ['central'],
    audiences: ['shg-member', 'micro-enterprise'],
    administeringBody: 'Ministry of Food Processing Industries, with State Nodal Agencies; loans sanctioned by banks',
    geographicCoverage: 'Nationwide through States and UTs (centrally sponsored scheme)',
    programme,
    application: {
      route: 'online_mis_with_drp_help',
      selfRegistration: 'portal',
      note: 'Individual applications are submitted through the scheme online MIS portal with help from a District Resource Person, and loans are sanctioned by banks. Application status: not announced; the scheme period read has ended.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related,
    facts: {
      subsidy: guide(
        'An individual micro food processing unit gets a credit-linked capital subsidy of 35% of the eligible project cost, up to Rs 10 lakh per unit.',
        'Para 4.1',
        'credit-linked capital subsidy @35% of the eligible project cost with a maximum ceiling of Rs.10.0 lakh per unit',
      ),
      contribution: guide(
        'The beneficiary contributes at least 10% of the project cost and the balance is a bank loan.',
        'Para 4.1',
        'Beneficiary contribution should be minimum of 10% of the project cost with balance being loan from Bank.',
      ),
      existingUnitsOnly: guide(
        'The individual subsidy is for existing micro food processing units in operation; new units only for ODOP products where the baseline study shows a need.',
        'Para 4.2 (i) and Para 4.4',
        'Existing micro food processing units in operations',
      ),
      applicantRules: guide(
        'The applicant must be above 18 years of age with at least VIII standard pass, own the enterprise, and only one person per family can get assistance.',
        'Para 4.2 (vii) and (viii)',
        'should be above 18 years of age and should possess at least VIII standard pass educational qualification',
      ),
      subsidyTimingFaq: faq(
        'The FAQ says the subsidy goes to the beneficiary\'s mirror account on loan sanction, the beneficiary pays EMI for three years, and after three years, if the loan is standard, the subsidy is credited. Not free money.',
        'FAQ on when the subsidy is credited',
        'Post 3 years, if the loan category is standard, the subsidy amount will be credited to the beneficiary account.',
      ),
      shgCapitalInvestment: guide(
        'Separately, capital investment at SHG federation level gets a credit-linked grant of 35%, and the SHGs need their own funds for 10% of project cost and 20% margin money for working capital, or a State grant for it.',
        'Para 5.3.4 and Para 5.3.7 (i)',
        'sufficient own funds for meeting 10% of the project cost and 20% margin money for working capital',
      ),
      noFee: faq(
        'The FAQ says no processing or application fee is charged for applying or for handholding.',
        'FAQ on fees',
        'it\'s a centrally sponsored scheme, you need not to pay any fees for filling application or any handholding.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PMFME guidelines and FAQ.' }],
  },
  {
    id: 'pmfme-scheme-period-and-status',
    name: 'PMFME: scheme period and what is known about it after September 2026',
    scheme: 'PM Formalisation of Micro Food Processing Enterprises (PMFME)',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['shg-member', 'micro-enterprise'],
    administeringBody: 'Ministry of Food Processing Industries',
    geographicCoverage: 'Nationwide',
    programme,
    application: {
      route: 'status_only',
      selfRegistration: 'not_applicable',
      note: 'Status record only. No notice of continuation beyond September 2026 and no dated application window was found. Ask the State Nodal Agency or District Resource Person before relying on any term here.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related,
    facts: {
      approvedPeriod: guide(
        'The guidelines approve an outlay of Rs 10,000 crore over five years, 2020-21 to 2024-25.',
        'Para 1.4.1',
        'an outlay of Rs. 10,000 crore over a period of five years from 2020-21 to 2024-25',
      ),
      extension: pib(
        'PIB of 22 May 2026 says the scheme was approved for 2020-21 to 2024-25 and "has been extended till September 2026". After that month no source read says it continues.',
        URLS.pib2026May, '22 MAY 2026 5:29PM', '2026-05-22',
        'Paragraph on the scheme background',
        'has been extended till September 2026',
      ),
      noNewMeasures: pib(
        'In a reply of 12 Dec 2025 the Government said no new measures had been implemented under PMFME after August 2025.',
        URLS.pib2025Dec, '12 DEC 2025 2:09PM', '2025-12-12',
        'Paragraph after women, SC and ST allocation',
        'No new measures have been implemented under the PMFME Scheme after August 2025.',
      ),
      differentEndYear: fact(
        'A PIB backgrounder says the scheme runs from 2020-21 to 2025-26. This differs from the guidelines (2024-25) and from the 2026 extension (September 2026); the end date is not settled in the sources.',
        URLS.pib2025Sep, null,
        'No publication date printed on the document. The text says "As of June 2025" and the file path is under 2025/sep.',
        'Introduction paragraph',
        'The scheme runs from 2020-21 to 2025-26 with an outlay of Rs. 10,000 crores.',
      ),
      applicationsOnline: faq(
        'The FAQ says applications are invited at district level on an ongoing basis, and existing units apply on the PMFME portal. This is a 2021 text; whether applications are accepted now is not confirmed.',
        'FAQ "How to apply?"',
        'Applications would be invited at the district level on an ongoing basis',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines, the FAQ and PIB.' }],
  },
];

export const NOT_FOUND = Object.freeze([
  'Any source saying PMFME continues after September 2026, or a revised guidelines document.',
  'The PMFME portal pages (script-driven site), State Nodal Agency contacts and the District Resource Person list (linked, not opened).',
  'A document checklist or application form for seed capital; no direct member application was found.',
  'A utilisation-certificate format; the guidelines name only the member details collected by the federation and the commitment.',
  'State Rural Livelihoods Mission pages, so state-level seed capital instructions are not covered.',
]);
