/**
 * @file issue2444PmayU2ArhData.js
 * @description Source-grounded records for the PMAY-U 2.0 Affordable Rental Housing (ARH) access guide (#2444).
 *
 * Complementary slice. The general ARH rules (target groups, two models, rent escalation, rent agreement, stock display, Model-2
 * project size, builder grant) are already in src/data/issue2441PmayU2OverviewData.js (record `pmay-u2-arh`) and its note that no tenant
 * application procedure was found. None of that is repeated; CROSS_REFERENCES points to it. This file adds what that record does not hold:
 * the difference between the legacy ARHC sub-scheme (2020) and the ARH vertical, what the Expression of Interest is for, what the ARH
 * portal pages and the user manual do and do not offer a tenant, tenant-facing conditions in the guidelines (rental use only, employer
 * access, rent deduction, municipal charges, dormitory units), and what no source states (tenant documents, tenancy length, national
 * tenant form).
 *
 * Every fact is { value, quote, locator, sourceUrl, publishedOn, publicationBasis, lastVerifiedOn }, read on 2026-12-07 from:
 *  - "Pradhan Mantri Awas Yojana - Urban 2.0 : Scheme Guidelines" (MoHUA, cover "September 2024"); printed page = PDF page - 14.
 *  - PIB releases of 27 Jul 2026 and 24 Mar 2025 (Ministry of Housing and Urban Affairs, Parliament replies).
 *  - the PMAY-U 2.0 MIS FAQ, ARH page and ARH login page, the pmay-urban.gov.in home page, and the portal's application user manual
 *    (none prints a date).
 * `publishedOn` is a calendar day, a month (YYYY-MM) when only the month is printed, or null; it is never guessed.
 * The legacy ARHC portal (arhc.mohua.gov.in) could not be read because its certificate chain is not trusted by this machine; no
 * claim rests on it. The Expression of Interest PDF is a scanned image and was not read.
 * Records are `pending_review`; nothing is shown as an open application window or as an available home.
 */

export const VERIFIED_ON = '2026-12-07';

const SOURCES = Object.freeze({
  guidelines: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf',
    publishedOn: '2024-09',
    basis: 'Cover page reads "September 2024"; no day is printed.',
  },
  faq: { url: 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html', publishedOn: null, basis: 'FAQ page shows no publication or update date.' },
  pib2026: {
    url: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2289996',
    publishedOn: '2026-07-27',
    basis: 'PIB release page prints "Posted On: 27 JUL 2026".',
  },
  pib2025: {
    url: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2114459',
    publishedOn: '2025-03-24',
    basis: 'PIB release page prints "Posted On: 24 MAR 2025".',
  },
  arhPage: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/PmayARH.aspx',
    publishedOn: null,
    basis: 'The ARH page shows no publication or update date.',
  },
  arhLogin: {
    url: 'https://pmaymis.gov.in/ARH/',
    publishedOn: null,
    basis: 'The ARH login page shows no publication or update date.',
  },
  urbanHome: {
    url: 'https://pmay-urban.gov.in/',
    publishedOn: null,
    basis: 'The home page prints no date for its public-notice list; the notice text read has no date.',
  },
  manual: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/PDF/UserManual/BeneficairyApplication_for_SoP_27_12_24.pdf',
    publishedOn: null,
    basis: 'The manual text prints no date; the file name contains "27_12_24" but that is not treated as a printed publication date.',
  },
});

const make = (src, value, quote, locator, extra = {}) => ({
  value,
  quote,
  locator,
  sourceUrl: src.url,
  publishedOn: src.publishedOn,
  publicationBasis: src.basis,
  lastVerifiedOn: VERIFIED_ON,
  ...extra,
});
/** Guideline fact; printed page = PDF page - 14. */
const G = (value, quote, para, pdfPage, extra) => make(SOURCES.guidelines, value, quote, `${para}, printed p. ${pdfPage - 14} (PDF p. ${pdfPage})`, extra);
const F = (value, quote, where, extra) => make(SOURCES.faq, value, quote, where, extra);
const P26 = (value, quote, where, extra) => make(SOURCES.pib2026, value, quote, where, extra);
const P25 = (value, quote, where, extra) => make(SOURCES.pib2025, value, quote, where, extra);
const AP = (value, quote, where) => make(SOURCES.arhPage, value, quote, where);
const AL = (value, quote, where) => make(SOURCES.arhLogin, value, quote, where);
const UH = (value, quote, where) => make(SOURCES.urbanHome, value, quote, where);
const M = (value, quote, where, pdfPage) => make(SOURCES.manual, value, quote, `${where}, PDF p. ${pdfPage}`);

const APPLICATION = Object.freeze({
  status: 'not_announced',
  opensOn: null,
  closesOn: null,
  noticeUrl: null,
  noticeDate: null,
  note:
    'ARH is institution-mediated: rental stock is created by ULBs, concessionaires and entities, and tenants deal with the operator or ULB. No source read gives a national tenant registration form, a tenant application window or a deadline, so none is shown. The Expression of Interest on pmay-urban.gov.in is for entities that want to build, not for tenants.',
});

const LEGACY_NOTE =
  'The ARHC sub-scheme (July 2020) is the earlier scheme. The PMAY-U 2.0 ARH vertical replaces it for new projects (PIB, 27 Jul 2026). Do not treat ARHC portal pages or ARHC terms as the current ARH rules.';

/** Where the already-merged records on main hold the rest of the ARH story. Not duplicated here. */
export const CROSS_REFERENCES = Object.freeze([
  { topic: 'ARH rules: target groups, models, rent escalation, rent agreement, stock display, Model-2 project size, builder grant', file: 'src/data/issue2441PmayU2OverviewData.js', recordIds: ['pmay-u2-scheme', 'pmay-u2-arh'] },
  { topic: 'ARH documents and land for the operating entity', file: 'src/data/issue2446PmayU2DocumentsData.js', recordIds: ['pmay-u2-docs-arh'] },
  { topic: 'Land for ARH projects', file: 'src/data/issue2459PmayLandTitleData.js', recordIds: ['pmay-u2-arh-land'] },
  { topic: 'Appeals and grievances', file: 'src/data/issue2460PmayGrievanceData.js', recordIds: [] },
  { topic: 'Scam warnings for fake scheme offers', file: 'src/data/issue2464FakeSchemeScamData.js', recordIds: [] },
]);

export const PMAY_U2_ARH_RECORDS = [
  {
    id: 'pmay-u2-arh-legacy-vs-current',
    name: 'ARH under PMAY-U 2.0 versus the older ARHC scheme, and what the Expression of Interest is for',
    kind: 'process',
    vertical: 'ARH',
    administeringBody: 'Ministry of Housing and Urban Affairs',
    academicYear: null,
    sourceUrl: SOURCES.pib2026.url,
    publishedOn: '2026-07-27',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS', 'LIG'],
    benefitType: 'In-kind: a rented home at an affordable rent. No cash grant to the tenant; the investment is recovered through rental income.',
    application: APPLICATION,
    facts: {
      legacyScheme: P26(
        'ARHCs (Affordable Rental Housing Complexes) were launched in July 2020 as a sub-scheme of PMAY-U for migrant workers, the urban poor and informal sector labourers from the EWS and LIG categories. This is the older scheme.',
        'MoHUA launched Affordable Rental Housing Complexes (ARHCs) as a sub-scheme of PMAY-U in July 2020',
        'PIB 27 Jul 2026, Jammu & Kashmir reply',
        { caveat: LEGACY_NOTE, historical: true },
      ),
      successor: P26(
        'Based on the learnings of ARHCs, a dedicated ARH vertical was provisioned under PMAY-U 2.0, which promotes rental housing close to workplaces for urban migrants, industrial workers, working women, students and the urban poor.',
        'based on the learnings of ARHCs, a dedicated vertical of Affordable Rental Housing (ARH) has been provisioned under PMAY-U 2.0',
        'PIB 27 Jul 2026, Jammu & Kashmir reply',
      ),
      nearWorkplaces: P26(
        'The ARH vertical aims at rental housing close to the workplaces of the intended beneficiaries, including students.',
        'promote construction of affordable rental housing close to the workplaces of the intended beneficiaries',
        'PIB 27 Jul 2026, Jammu & Kashmir reply',
      ),
      demandDriven: P26(
        'PMAY-U and PMAY-U 2.0 are demand driven and no target is fixed by the Government; States and UTs assess the need through their ULBs and agencies. A tenant cannot count on a project existing in a city.',
        'PMAY-U and PMAY-U 2.0 adopts a demand driven approach and no target has been fixed by the Government.',
        'PIB 27 Jul 2026, first paragraph',
      ),
      eoiForEntities: P26(
        'The Ministry issued an Expression of Interest for submission of project proposals for new ARH units by public and private entities. It is a call to builders and operators, not a tenant registration.',
        'an Expression of Interest (EoI) has been issued by the Ministry for submission of project proposals for construction of new ARH units',
        'PIB 27 Jul 2026, Jammu & Kashmir reply',
      ),
      eoiNotice: UH(
        'The pmay-urban.gov.in home page lists a public notice, "Expression of Interest (EoI) for shortlisting of Entities for Construction, Operation and Maintenance of Rental Housing", under Model-2. The notice date and deadline are not printed in the page text, and the EoI PDF is a scanned image that was not read, so no deadline is stated here.',
        'Expression of Interest (EoI) for shortlisting of Entities for Construction, Operation and Maintenance of Rental Housing',
        'pmay-urban.gov.in home page, "Public Notice" list',
      ),
      legacyBeneficiaries: P25(
        'Under the older ARHC scheme the beneficiaries were urban migrants and poor from EWS and LIG households, including labour, street vendors, rickshaw pullers, industrial workers, students and long-term tourists or visitors. Whether the last group is covered under ARH is not stated in the sources read.',
        'Beneficiaries of ARHCs are urban migrants/poor from Economically Weaker Section (EWS)/Low Income Group (LIG).',
        'PIB 24 Mar 2025, first paragraph',
        { caveat: LEGACY_NOTE, historical: true },
      ),
      legacyProgress: P25(
        'As told to Parliament on 24 Mar 2025, 5,648 existing vacant houses were converted into ARHCs (Model-1) and proposals for 82,273 new ARHC units in 7 States were approved (Model-2), of which 35,425 were completed. The States are not named and the figures are as of that date.',
        'MoHUA has approved proposals for 82,273 new ARHC units in 7 States',
        'PIB 24 Mar 2025, third sentence',
        { caveat: 'A dated count for the older ARHC scheme, not a list of homes available now.', historical: true },
      ),
      legacyConcession: P25(
        'In the older ARHC scheme the rent mechanism (initial rent from a local survey, 8% every two years, capped at 20% over 5 years) is followed over a 25-year concession period.',
        'The same mechanism is followed over the entire concession period i.e. 25 years.',
        'PIB 24 Mar 2025',
        { caveat: LEGACY_NOTE, historical: true },
      ),
      concessionByBid: G(
        'Under PMAY-U 2.0 Model-1 the concessionaire is selected through a transparent process in which the affordable rental amount and the period of concession are bidding parameters, so the concession period is not fixed nationally.',
        'affordable rental amount and period of concession shall be considered as one of the parameters',
        'Para 5.3.6 A(vi)',
        32,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record separating the legacy ARHC scheme from the PMAY-U 2.0 ARH vertical.' }],
  },
  {
    id: 'pmay-u2-arh-tenant-conditions',
    name: 'ARH conditions a tenant meets: rental use, employers, rent deduction, charges and dormitories',
    kind: 'process',
    vertical: 'ARH',
    administeringBody: 'ULB, concessionaire or entity operating the rental housing',
    academicYear: null,
    sourceUrl: SOURCES.guidelines.url,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS', 'LIG'],
    benefitType: 'In-kind: a rented home at an affordable rent; no cash grant to the tenant.',
    application: APPLICATION,
    gaps: [
      { topic: 'documents a tenant must show (identity, work or study proof)', status: 'unverified', note: 'No source read lists tenant documents. The rent agreement is with the ULB, concessionaire or entity, so ask the operator or ULB; no document is shown as required.' },
      { topic: 'a national tenant registration form or application window', status: 'unverified', note: 'None found in the guidelines, FAQ, ARH page or user manual. Do not trust a site offering one.' },
      { topic: 'length of stay and eligibility cap on tenure', status: 'unverified', note: 'The FAQ says the tenure of stay is set in the rent agreement; no period is stated nationally.' },
      { topic: 'initial rent amount', status: 'unverified', note: 'The initial rent is fixed locally from a survey; no national figure is stated.' },
    ],
    facts: {
      rentalOnly: G(
        'ARH housing is used for rental purposes only and is managed by ULBs or public or private entities. It cannot be bought through this vertical.',
        'Rental housing stock shall be used for rental purposes only and managed by ULBs or public/',
        'Para 5.3.3',
        31,
      ),
      aggregators: G(
        'States, ULBs, concessionaires and entities may tie up with aggregators to rent out houses, and rent may be remitted by deduction directly from the tenant\'s salary, fee or other remuneration.',
        'Rent may be remitted by such agencies deducting directly from the salary/',
        'Para 5.3.3',
        31,
      ),
      municipalCharges: G(
        'Municipal services such as water supply, electricity, property tax and sewerage charges are levied at par with residential projects, so rent may not include every utility cost. What is included is set by the operator.',
        'Municipal services such as water supply, electricity, house/property tax, sewerage/ septage charge etc. will be levied at par with residential projects.',
        'Para 5.3.4',
        31,
      ),
      employerAccess: G(
        'A Model-2 entity may use its rental housing for its own employees and workers and for neighbouring industries, and may rent to others. A worker may therefore reach ARH housing through an employer.',
        'as well as serve the requirement of neighbouring industries',
        'Para 5.3.6 B(i)',
        34,
      ),
      dormitories: make(
        SOURCES.guidelines,
        'A dormitory under ARH is an all-weather building with 3-4 bedded halls of up to 10 sqm carpet area per bed, with a separate bed, side table, shelves, lockers and shared kitchen and toilet. One single-bedroom unit of at least 30 sqm counts as 3-4 dormitory beds, and each person needs at least 6 sqm.',
        'Dormitory under ARH shall be an all-weather building with 3-4 bedded halls',
        'Definitions, "Dormitory", PDF p. 10; para 5.3.6 B(iii)-(iv)',
      ),
      transport: G(
        'An entity may arrange point-to-point transport if needed and recover the cost from tenants at an affordable rate. This is an optional extra charge, not a right.',
        'Entity themselves or through associated Institutions/Organizations may organize',
        'Para 5.3.6 B(vi)',
        35,
      ),
      investmentRecovered: G(
        'In Model-1 the money spent on repair and retrofit is recovered through rental income, so the tenant receives a home at a managed rent, not a cash subsidy.',
        'which would be recovered through rental income',
        'Para 5.3.6 A(ii)',
        31,
      ),
      onlyGovernmentHouses: F(
        'Only vacant houses built under Central, State, UT or parastatal schemes can be converted under Model-1; houses built by private agencies cannot.',
        'Only the vacant houses constructed under various schemes of Central/ State Governments/UTs/Parastatals can be converted into ARHCs.',
        'FAQ, question "Can the houses constructed by private agencies be covered into ARHCs?"',
      ),
      vacateOnEnd: F(
        'Tenants sign a rent agreement and must abide by its terms and vacate the premises without dispute when it ends; the tenure of stay is set in the agreement.',
        'Tenants will abide by the contract terms and vacate premises without any dispute.',
        'FAQ, question "How long can tenants stay in ARH?"',
      ),
      handBack: G(
        'After the concession period the concessionaire hands the housing back to the ULB or State, which may start another concession cycle or run it itself. A tenant\'s agreement should be checked for what happens at that point.',
        'Concessionaire will hand over ARH',
        'Para 5.3.6 A(viii)',
        32,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial ARH tenant conditions record.' }],
  },
  {
    id: 'pmay-u2-arh-find-and-apply',
    name: 'Finding ARH housing and what the official portal pages offer a tenant',
    kind: 'process',
    vertical: 'ARH',
    administeringBody: 'MoHUA (PMAY-U 2.0 MIS portal); ULBs, concessionaires and entities',
    academicYear: null,
    sourceUrl: SOURCES.arhPage.url,
    publishedOn: null,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS', 'LIG'],
    application: APPLICATION,
    gaps: [
      { topic: 'which projects are operating now, in which cities', status: 'unverified', note: 'No project list was read. Stock and occupancy are to be shown on the portal and the ULB website; check there.' },
      { topic: 'what the "Applicant login" on the ARH login page does for a tenant', status: 'unverified', note: 'The page names the logins but does not say what each is for.' },
    ],
    facts: {
      arhPageStock: AP(
        'The portal\'s ARH page says available ARH stock, project and rent details and project-wise occupancy status will be displayed and updated daily by the ULB, concessionaire or entity on the Unified Web Portal and on the ULB\'s website. Look there first; this guide does not list projects.',
        'will be displayed and updated on daily basis by ULB/Concessionaire/Entity on Unified Web portal as well as on the',
        'Portal ARH page, last paragraph',
      ),
      arhPageAudience: AP(
        'The ARH page lists the intended groups: urban migrants, homeless, destitute, industrial workers, working women, construction workers, street vendors, rickshaw pullers, migrants with market or trade associations, educational or health institutions, hospitality sector and contractual employees.',
        'urban migrants/homeless/destitute/industrial workers/working women/construction',
        'Portal ARH page, first paragraph',
      ),
      loginPage: AL(
        'The ARH login page at pmaymis.gov.in/ARH/ offers Officer login, ARH login and Applicant login with a user ID, password and captcha, and a Register link. It does not describe a tenant registration form. Never type a password or Aadhaar anywhere except on the real portal.',
        'Officer login',
        'ARH login page, menu',
      ),
      manualCoversThreeForms: M(
        'The portal\'s application user manual gives step-by-step form sections for the BLC, AHP and ISS applications; ARH appears only in its vertical summary ("Affordable & dignified rental living spaces for urban dwellers"). No ARH tenant form is described there.',
        'Affordable & dignified rental living spaces for urban dwellers',
        'User manual, "PMAY-U 2.0 Verticals" summary; form sections follow for BLC, AHP and ISS only',
        10,
      ),
      applicationRoutesGeneral: M(
        'The manual says a beneficiary may submit an application through the Unified Web Portal, a CSC or by visiting the ULB. For ARH this is general scheme wording; no source read applies it to renting a home.',
        'Common Service Centre (CSC)',
        'User manual, "Things To Know" item 1',
        4,
      ),
      grievanceLink: AP(
        'The ARH page carries the portal\'s "To Lodge Your Grievance Click Here" link; see the appeals record (#2460) for how the portal grievance system works.',
        'To Lodge Your Grievance Click Here',
        'Portal ARH page, footer',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record of how to find ARH housing and what the portal pages offer.' }],
  },
];

/** Ordered journey. Each step lists the facts it rests on as [recordId, field]. */
export const ARH_JOURNEY = [
  { order: 1, id: 'understand', title: 'Understand that ARH is renting, not owning, and that it replaced the older ARHC scheme', where: 'read', refs: [['pmay-u2-arh-legacy-vs-current', 'successor'], ['pmay-u2-arh-tenant-conditions', 'rentalOnly'], ['pmay-u2-arh-tenant-conditions', 'investmentRecovered']] },
  { order: 2, id: 'check-demand', title: 'Note that no project is guaranteed in any city', where: 'read', refs: [['pmay-u2-arh-legacy-vs-current', 'demandDriven']] },
  { order: 3, id: 'find-stock', title: 'Look for stock and rent on the portal and the ULB website', where: 'official portal / ULB website', refs: [['pmay-u2-arh-find-and-apply', 'arhPageStock'], ['pmay-u2-arh-find-and-apply', 'loginPage']] },
  { order: 4, id: 'employer-route', title: 'Ask your employer or institution: some entities house their own workers', where: 'employer / institution', refs: [['pmay-u2-arh-tenant-conditions', 'employerAccess']] },
  { order: 5, id: 'contact-operator', title: 'Contact the ULB, concessionaire or entity named for the project', where: 'ULB / operator', refs: [['pmay-u2-arh-find-and-apply', 'manualCoversThreeForms'], ['pmay-u2-arh-find-and-apply', 'applicationRoutesGeneral']] },
  { order: 6, id: 'read-agreement', title: 'Read the rent agreement: tenure, rent increases, utilities, deductions, what happens at the end', where: 'operator', refs: [['pmay-u2-arh-tenant-conditions', 'vacateOnEnd'], ['pmay-u2-arh-tenant-conditions', 'municipalCharges'], ['pmay-u2-arh-tenant-conditions', 'aggregators'], ['pmay-u2-arh-tenant-conditions', 'handBack']] },
  { order: 7, id: 'dormitory', title: 'If offered a dormitory bed, know the unit standard', where: 'operator', refs: [['pmay-u2-arh-tenant-conditions', 'dormitories']] },
  { order: 8, id: 'help', title: 'If stuck, use the portal grievance link', where: 'official portal', refs: [['pmay-u2-arh-find-and-apply', 'grievanceLink']] },
];

/** Warning text shown wherever the guide is shown. */
export const FRAUD_WARNING =
  'Civic Help Setu does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee, and cannot rent or reserve a home for you. There is no national ARH tenant registration form: be wary of any site or agent offering one or asking for a deposit before you have seen the ULB or operator listing and a written rent agreement. Use only the official PMAY-U 2.0 portal (pmaymis.gov.in), the ULB website and the ULB office.';
