/**
 * @file issue2460PmayGrievanceData.js
 * @description Versioned, source-grounded records for the PMAY-Urban application appeal and grievance escalation path (#2460).
 *
 * Every fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }. All sources were fetched and read on
 * 2026-12-07: the PMAY-U 2.0 Scheme Guidelines (cover "September 2024"), the PMAY-U 2.0 portal FAQ page and home page, the pmay-urban.gov.in
 * contact page, the CPGRAMS home and FAQ pages (pgportal.gov.in) and the DARPG Office Memorandum of 23 August 2024 on handling public
 * grievances. `quote` is a short verbatim excerpt; `locator` names the clause/question and, for PDFs, the PDF page counted from the first page.
 * `publishedOn: null` means no full date is printed; `publishedBasis` says what is printed. Timelines appear only where an official
 * source states them, and each timeline names the fact that carries it. Anything not read is listed under `gaps` and never filled in.
 * Records are `pending_review`: a maintainer must approve them before anything is presented as current without a warning.
 */

const V = '2026-12-07';
const G2 = 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf';
const G2_BASIS = 'Cover prints "September 2024"; no day is printed.';
const G1 = 'https://pmay-urban.gov.in/uploads/Operational-Guidelines-of-PMAY-U.pdf';
const G1_BASIS = 'Cover prints "January, 2021"; no day is printed. The portal guidelines list labels this file "Jul 2015".';
const FAQ = 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html';
const FAQ_BASIS = 'The FAQ page prints no publication or update date.';
const HOME = 'https://pmaymis.gov.in/PMAYMIS2_2024/PmayDefault.aspx';
const HOME_BASIS = 'The portal home page prints no publication or update date.';
const CONTACT = 'https://pmay-urban.gov.in/contact';
const PG_HOME = 'https://pgportal.gov.in/';
const PG_FAQ = 'https://pgportal.gov.in/Home/Faq';
const PG_BASIS = 'Page footer prints "Last Updated On: 30-11-2026".';
const OM = 'https://pgportal.gov.in/Home/Preview/Q29tcHJlaGVuc2l2ZUd1aWRlbGluZXNGb3JIYW5kbGluZ1RoZVB1YmxpY0dyaWV2YW5jZXMucGRm';
const OM_BASIS = 'Office Memorandum dated 23 August 2024 (DARPG).';
const NODAL = 'https://pgportal.gov.in/Home/NodalAuthorityForAppeal';

const f = (value, sourceUrl, publishedOn, publishedBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: V,
});
const g2 = (value, locator, quote) => f(value, G2, null, G2_BASIS, locator, quote);
const g1 = (value, locator, quote) => f(value, G1, null, G1_BASIS, locator, quote);
const faq = (value, locator, quote) => f(value, FAQ, null, FAQ_BASIS, locator, quote);
const home = (value, locator, quote) => f(value, HOME, null, HOME_BASIS, locator, quote);
const pgHome = (value, locator, quote) => f(value, PG_HOME, '2026-11-30', PG_BASIS, locator, quote);
const pgFaq = (value, locator, quote) => f(value, PG_FAQ, '2026-11-30', PG_BASIS, locator, quote);
const om = (value, locator, quote) => f(value, OM, '2024-08-23', OM_BASIS, locator, quote);

const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: V });

const noWindow = { status: 'not_applicable', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null };

export const GRIEVANCE_RECORDS = [
  {
    id: 'pmay-u2-ulb-implementing-agency',
    name: 'Level 1: your Urban Local Body (ULB) or implementing agency',
    level: 1,
    kind: 'office',
    status: 'current_scheme_document',
    implementingBody: 'Urban Local Bodies and implementing agencies under the State/UT, for MoHUA\'s PMAY-U 2.0',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: G2,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { ...noWindow, note: 'An escalation level, not an application window.' },
    timelines: {},
    facts: {
      whereApplicationGoes: g2(
        'The family approaches the ULB/implementing agency, or registers the demand on the Unified Web Portal. The ULB therefore holds the application, its verification and the first answer about it.',
        'Clause 5.1.5 (BLC), PDF page 20',
        'shall approach the ULBs/ Implementing Agencies or register their demand through Unified Web Portal',
      ),
      ulbVerifies: g2(
        'The implementing agency validates the information, building plan, ownership documents of land and other details such as economic status and eligibility. A rejection or delay at this stage is the ULB\'s to explain.',
        'Clause 5.1.6 (BLC), PDF page 21',
        'The implementing agencies shall validate/verify the information, building plan of the',
      ),
      complaintsGoToState: faq(
        'The portal FAQ says complaints received during PMAY-U 2.0 implementation are forwarded to the concerned State/UT for appropriate action.',
        'FAQ, general section, question "How are complaints regarding the quality and condition of the houses resolved?"',
        'is forwarded to the concerned State/UT for appropriate action',
      ),
      applicantsCanEdit: faq(
        'If a demand on the Unified Web Portal is rejected, the FAQ says the customer can edit the application and apply again.',
        'FAQ, question "Can a customer reapply on the UWP if their earlier demand is rejected?"',
        'Yes. The customers can edit their application.',
      ),
      rejectedListOnPortal: home(
        'The portal home page links a list of rejected applicants with the reason ("List of Rejected Applicant with Reason"). The link text is all that was read; the list contents were not.',
        'Portal home page, quick links',
        'List of Rejected Applicant with Reason',
      ),
      ulbListNotice: f(
        'The pmay-urban.gov.in notice "Concurrent lists of Urban Local Bodies and Urban Development Authorities as on 13-12-2024" links PDF lists of ULBs/UDAs covered under PMAY 2.0 and says the lists are tentative. The list PDFs were not read, so no ULB contact is recorded.',
        'https://pmay-urban.gov.in/List-of-ULB-DA', null, 'Notice states "as on 13-12-2024"; page footer prints "Last Updated : 30 Sep 2026".',
        'Notice heading, page text',
        'Concurrent lists of Urban Local Bodies and Urban Development Authorities as on 13-12-2024',
      ),
    },
    gaps: [
      gap('ULB grievance officer, address, phone and office hours', 'No ULB contact is recorded. The ULB list PDFs were not read. Find the office from the ULB or the portal; do not rely on a number from an agent.'),
      gap('timeline for a ULB to answer an application query', 'No official time limit for a ULB reply to an application query was found in the sources read.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from PMAY-U 2.0 guidelines clauses 5.1.5-5.1.6 and the portal FAQ.' }],
  },
  {
    id: 'pmay-u2-district-level',
    name: 'Level 2: district',
    level: 2,
    kind: 'office',
    status: 'current_scheme_document',
    implementingBody: 'Not identified in the sources read',
    schemeYears: 'PMAY-U 2.0',
    sourceUrl: G2,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { ...noWindow, note: 'No district-level PMAY-U 2.0 grievance body was found.' },
    timelines: {},
    facts: {
      grievanceLevelsNamed: g2(
        'The guidelines name grievance redressal at National, State and City level. They do not name a district level for PMAY-U 2.0 grievances.',
        'Clause 12.10, PDF page 57',
        'would be set up at National/State/City level to',
      ),
    },
    gaps: [
      gap('district-level officer or committee for PMAY-U 2.0 grievances', 'None found. A State may have its own district grievance arrangements, but none was read, so none is shown. Do not present a district office as an official PMAY step.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record: district level is not named in the PMAY-U 2.0 guidelines.' }],
  },
  {
    id: 'pmay-u2-state-mission',
    name: 'Level 3: State Level Nodal Agency and State Mission Director',
    level: 3,
    kind: 'office',
    status: 'current_scheme_document',
    implementingBody: 'State/UT Government through its State Level Nodal Agency (SLNA)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: G2,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { ...noWindow, note: 'An escalation level, not an application window.' },
    timelines: {},
    facts: {
      stateMission: g2(
        'Each State/UT identifies a State Level Nodal Agency (SLNA); a State Level Mission headed by the State Mission Director coordinates PMAY-U 2.0 in that State.',
        'Clause 12.4, PDF page 56',
        'a State Level Mission will be set up headed by the State Mission Director for overall',
      ),
      stateGrievanceSystem: g2(
        'The guidelines call for a suitable grievance redressal system at National, State and City level for stakeholders implementing the Scheme.',
        'Clause 12.10, PDF page 57',
        'A suitable grievance redressal system would be set up at National/State/City level to',
      ),
      stateSanctioning: g2(
        'States/UTs constitute a State Level Sanctioning and Monitoring Committee (SLSMC), headed by the Chief Secretary, that approves projects. It is a sanctioning body, not described as a citizen complaint desk.',
        'Clause 12.7, PDF page 56',
        'The Committee should be headed by the Chief Secretary',
      ),
    },
    gaps: [
      gap('State Mission Director contact details, State grievance portal and State appeal rules', 'Not stated in the national guidelines or portal pages read, and no State page was read. No State contact is recorded.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from PMAY-U 2.0 guidelines clauses 12.4, 12.7 and 12.10.' }],
  },
  {
    id: 'pmay-u2-portal-grievance',
    name: 'Level 4: PMAY-U 2.0 portal grievance link and MoHUA helpdesk',
    level: 4,
    kind: 'portal',
    status: 'current_scheme_document',
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), Government of India',
    schemeYears: 'PMAY-U 2.0',
    sourceUrl: HOME,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { ...noWindow, note: 'A grievance channel, not an application window.' },
    timelines: {},
    facts: {
      portalGrievanceLink: home(
        'The PMAY-U 2.0 portal home page has a "To Lodge Your Grievance" button that opens https://pmay-urban.gov.in/pgrams/login, a login page (e-mail or mobile, password, security code, sign-up). The page gives no instructions or time limits. Create the account only on that official address.',
        'Portal home page, footer',
        'To Lodge Your Grievance Click Here',
      ),
      guidelinesPortalComplaint: g2(
        'MoHUA has developed a Public Grievances Redress and Monitoring System for registering any form of complaint about PMAY-U implementation, which continues under PMAY-U 2.0.',
        'Clause 12.10, PDF page 57',
        'Public Grievances Redress and Monitoring System for registering any',
      ),
      applicantComplaintOnPortal: faq(
        'The FAQ says applicants can also file a complaint through the PMAY-U 2.0 portal for redressal of grievance.',
        'FAQ, question "How are complaints regarding the quality and condition of the houses resolved?"',
        'the applicants also have option of filling complaint through PMAY-U 2.0 portal for redressal of grievance',
      ),
      helpdeskPhones: home(
        'Phone numbers printed for the PMAY-U 2.0 helpdesk: 011-23060484, 011-23063620, 011-23063567, 011-23061827. The pmay-urban.gov.in contact page prints 011-23063285 and 011-23060484 instead. Confirm the number on the official page before calling.',
        'Portal home page, contact box',
        '011-23060484, 011-23063620 011-23063567, 011-23061827',
      ),
      helpdeskWhatsApp: home(
        'WhatsApp number printed on the portal: +91 8810389745. Use it only for questions; never send Aadhaar, bank or OTP details.',
        'Portal home page, contact box',
        'WhatsApp No: +91 8810389745',
      ),
      helpdeskEmails: home(
        'Support e-mails printed on the portal home page: pmay2helpdesk@gmail.com (a Gmail address) and pmaymis-mhupa@gov.in. The portal FAQ page prints pmayumis-support@gov.in and pmaymis-mhupa@gov.in. The addresses differ between pages, so confirm on the official site.',
        'Portal home page, contact box',
        'SUPPORT E-MAIL: pmay2helpdesk[at]gmail[dot]com pmaymis-mhupa[at]gov[dot]in',
      ),
      postalAddress: f(
        'pmay-urban.gov.in contact page: Pradhan Mantri Awas Yojana (Urban), Ministry of Housing and Urban Affairs, Sankalp Bhawan, 3rd Floor, Kasturba Gandhi Marg, New Delhi - 110001. The portal FAQ page prints a different address (Nirman Bhawan, Maulana Azad Road, New Delhi - 110011).',
        CONTACT, null, 'Page footer prints "Last Updated : 30 Sep 2026".',
        'Contact page, Address',
        'Sankalp Bhawan 3 rd Floor, Kasturba Gandhi Marg New Delhi - 110001',
      ),
    },
    gaps: [
      gap('what the PMAY-U portal grievance system does after submission, and its response time', 'The login page and guidelines give no process or time limit. No timeline is shown for this channel.'),
      gap('which of the differing contact details is current', 'Phone, e-mail and address differ between pages of the official sites. Contact numbers were not called or tested.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from the PMAY-U 2.0 portal home page, FAQ and contact page.' }],
  },
  {
    id: 'cpgrams-grievance',
    name: 'Level 5: CPGRAMS public grievance (pgportal.gov.in)',
    level: 5,
    kind: 'cpgrams',
    status: 'current_scheme_document',
    implementingBody: 'Department of Administrative Reforms and Public Grievances (DARPG), Government of India; the grievance is handled by the Ministry concerned',
    schemeYears: 'Not scheme-specific (all Central Government schemes)',
    sourceUrl: PG_HOME,
    publishedOn: '2026-11-30',
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { ...noWindow, note: 'A grievance channel, not an application window.' },
    timelines: {
      redressalDays: { days: 21, factKey: 'timeLimit', basis: 'official' },
    },
    facts: {
      whatItIs: pgHome(
        'CPGRAMS is the Centralised Public Grievance Redress and Monitoring System, an online platform open to citizens 24x7 to lodge grievances to public authorities on subjects related to service delivery. The FAQ says PMAY-U 2.0 matters are covered.',
        'Home page, "About CPGRAMS"',
        'available to the citizens 24x7 to lodge their grievances to the public authorities on any subject related to service delivery',
      ),
      pmayCoveredByPortalFaq: faq(
        'The PMAY-U 2.0 FAQ points citizens to CPGRAMS for grievances on service delivery including PMAY-U 2.0.',
        'FAQ, question "How are complaints regarding the quality and condition of the houses resolved?"',
        'to lodge their grievances to the public authorities on any subject related to service delivery including PMAY-U 2.0',
      ),
      howToLodge: pgFaq(
        'Lodge online on pgportal.gov.in. A citizen may also send a grievance by post, on plain paper, a postcard or an inland letter, or through a Common Service Centre; there is no prescribed format.',
        'FAQ question 3 "How do I lodge the grievance?"',
        'There is no prescribed format.',
      ),
      noEmailGrievance: pgHome(
        'A grievance sent by e-mail is not attended to; it must be lodged on the portal.',
        'Home page, banner',
        'Any Grievance sent by email will not be attended to / entertained.',
      ),
      noFee: pgHome(
        'The government does not charge a fee for filing a grievance. Money paid for filing goes only to the Common Service Centre operator (CSC).',
        'Home page, note',
        'Government is not charging fee from the public for filing grievances.',
      ),
      registrationId: pgHome(
        'The status of a grievance can be tracked with the unique registration ID given at registration. Keep that ID private apart from the portal.',
        'Home page, "About CPGRAMS"',
        'can be tracked with the unique registration ID provided at the time of registration',
      ),
      timeLimit: pgFaq(
        'The stated time limit for redress is 21 days. If it takes longer, an interim reply with reasons for the delay must be given.',
        'FAQ question 13 "What is the time limit for redress of grievance?"',
        '21 days. In case of delay an interim reply with reasons for delay is required to be given.',
      ),
      timeLimitOm: om(
        'The 23 August 2024 DARPG memorandum states the maximum redressal time advised for CPGRAMS cases as 21 days, with an interim reply when more time is needed.',
        'OM para 5.1, PDF page 3',
        'the maximum redressal time advised by DARPG, for cases in CPGRAMS is further reduced to 21 days',
      ),
      centralSchemeViaStates: om(
        'A grievance about a Government of India scheme is examined and redressed by the concerned Ministry even if a State implements the scheme; it is not to be transferred to the State for disposal.',
        'OM Annexure A, para 3.4, PDF page 10',
        'Such grievances cannot be transferred to the States for disposal.',
      ),
      moreInformationAsked: om(
        'If a document or detail is missing, the officer can ask the citizen for it through CPGRAMS or by phone; a grievance should not be closed without genuinely trying to get it.',
        'OM para 7.2, PDF page 4',
        'there is an existing mechanism in CPGRAMS to ask additional documentation from the citizen',
      ),
      notClosedAsWrongOffice: om(
        'A grievance must not be closed by saying it does not pertain to the Ministry; efforts are to be made to transfer it to the right authority.',
        'OM para 7.1, PDF page 4',
        'in no case grievance shall be closed by stating',
      ),
      notTakenUp: pgFaq(
        'Court-related (sub judice) matters, personal and family disputes, RTI matters and matters touching territorial integrity or foreign relations are not taken up for redress.',
        'FAQ question 10',
        'Subjudice cases or any matter concerning judgment given by any court.',
      ),
      corruptionComplaints: om(
        'Complaints about corruption, bribery or harassment are examined under DoPT and CVC guidelines, and an acknowledgement is sent if taken up; no action-taken report goes to the citizen.',
        'OM Annexure A, para 3.5.1, PDF page 10',
        'Complaint relating to corruption, bribery, harassment or having any other vigilance angle of citizens',
      ),
      closedCannotReopen: pgFaq(
        'A closed grievance cannot be reopened. The citizen lodges a fresh grievance that refers to the closed one, unless the appeal route applies.',
        'FAQ question 7',
        'the citizen will have to lodge a fresh grievance drawing reference to the closed grievance',
      ),
    },
    gaps: [
      gap('MoHUA-specific CPGRAMS category, grievance officer and their contact', 'Not read. The CPGRAMS pages give a general process; the Ministry\'s nodal grievance officer for housing was not identified.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from CPGRAMS home and FAQ pages and the DARPG memorandum of 23 August 2024.' }],
  },
  {
    id: 'cpgrams-appeal',
    name: 'Level 6: CPGRAMS feedback and appeal',
    level: 6,
    kind: 'cpgrams',
    status: 'current_scheme_document',
    implementingBody: 'Appellate authorities of the Ministry concerned, through CPGRAMS (DARPG)',
    schemeYears: 'Not scheme-specific (all Central Government schemes)',
    sourceUrl: PG_FAQ,
    publishedOn: '2026-11-30',
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { ...noWindow, note: 'An appeal channel, not an application window.' },
    timelines: {
      appealFilingDays: { days: 30, factKey: 'appealFilingWindow', basis: 'official' },
      appealDisposalDays: { days: 30, factKey: 'appealDisposal', basis: 'official' },
    },
    facts: {
      appealRoute: pgHome(
        'If the citizen is not satisfied with the resolution, feedback can be given on the portal; a poor rating enables the appeal option. The appeal status can be tracked with the grievance registration number.',
        'Home page, "About CPGRAMS"',
        'CPGRAMS also provides appeal facility to the citizens if they are not satisfied with the resolution by the Grievance Officer',
      ),
      appealFilingWindow: pgFaq(
        'The appeal must be filed by the applicant within 30 days.',
        'FAQ question 15',
        'The appeal needs to be filed by the applicant within 30 days.',
      ),
      appealDisposal: om(
        'The appellate authority examines the appeal independently and decides to allow or reject it; the appeal is to be disposed of in a maximum of 30 days.',
        'OM para 6, PDF page 4',
        'The appeal shall be disposed of in a maximum of 30 days.',
      ),
      appellateOfficer: om(
        'Appeals go to the officer next senior to the grievance redressal officer. Each Ministry has a Nodal Appellate Authority at Additional or Joint Secretary rank.',
        'OM Annexure A, para 4.2, PDF page 11',
        'The appellate authorities are the officers next senior to the GRO in the hierarchy.',
      ),
      singleAppeal: om(
        'Only a single appeal is filed for one grievance. Appeals can be made through the portal, chatbot, WhatsApp or the feedback call centre.',
        'OM Annexure A, para 4.1, PDF page 11',
        'It shall be ensured that only a single appeal is filed for a grievance.',
      ),
      callCentreHelp: pgFaq(
        'The DARPG feedback call centre also assists in filling the appeal.',
        'FAQ question 18',
        'The call centre also assists in filling the appeal.',
      ),
      appealClosure: om(
        'A disposed grievance is treated as closed unless the citizen has filed an appeal; if an appeal is received it is closed only after the appeal is disposed of.',
        'OM para 7.5, PDF page 4',
        'The disposed grievance will be treated as closed unless the citizen has filed the appeal.',
      ),
      unresolvedInTime: pgFaq(
        'If a grievance is not redressed in time, the citizen may take it up with the Director of Public Grievances of the Ministry or Department concerned.',
        'FAQ question 14',
        'You may take up the matter with the Director of Public Grievances of the Ministry/Department concerned',
      ),
    },
    gaps: [
      gap('the Nodal Appellate Authority for the Ministry of Housing and Urban Affairs', 'The CPGRAMS "Nodal Authority for Appeal" page, last updated 30-11-2026, was read; no Housing and Urban Affairs entry was found among its 91 entries. The MoHUA appellate officer is therefore unverified and no name is shown.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from CPGRAMS FAQ, home page and DARPG memorandum of 23 August 2024.' }],
  },
  {
    id: 'pmay-u-2021-grievance-legacy',
    name: 'PMAY-U January 2021 guidelines: grievance wording (legacy)',
    level: 0,
    kind: 'legacy',
    status: 'legacy_document',
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA)',
    schemeYears: '2015-2022 as printed in the document',
    sourceUrl: G1,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { ...noWindow, status: 'legacy_not_current', note: 'Older edition shown for comparison only. It must not be used as the current route.' },
    timelines: {},
    facts: {
      oldGrievanceClause: g1(
        'The 2021 edition asked for a grievance redressal system at State and City level; it names no district or national step and no timeline.',
        'Clause 16.9, PDF page 36',
        'Suitable grievance redressal system should be set up at both State and City level to address',
      ),
    },
    gaps: [],
    history: [{ version: 1, at: V, summary: 'Initial legacy record from the January 2021 PMAY-U guidelines.' }],
  },
];

/** The CPGRAMS nodal appeal page that was read to look for a Housing and Urban Affairs entry. */
export const NODAL_APPEAL_PAGE = Object.freeze({ url: NODAL, lastUpdatedPrinted: '2026-11-30', housingEntryFound: false });

/**
 * Order in which the levels are suggested. The official sources name the levels but no PMAY-specific escalation order, so this order is
 * Civic Help Setu's own arrangement and is shown as such. Inside CPGRAMS the order grievance, feedback, appeal is official.
 */
export const ESCALATION_ORDER = Object.freeze({
  basis: 'civic_help_setu_suggestion_not_official',
  note: 'No official PMAY-specific escalation order was found. The levels are official; the order is a suggestion. Inside CPGRAMS the sequence grievance, then feedback, then appeal is official.',
  levels: Object.freeze(['pmay-u2-ulb-implementing-agency', 'pmay-u2-state-mission', 'pmay-u2-portal-grievance', 'cpgrams-grievance', 'cpgrams-appeal']),
});

/** What to note down before escalating. This is Civic Help Setu's own guidance, not a fact read from a source. */
export const REFERENCE_CHECKLIST = Object.freeze([
  'The name of the ULB or office you applied to and the date you applied.',
  'The application or acknowledgement reference printed by the portal or the office (write it in your own notes only; do not type it here).',
  'What you were told, by whom and on which date, and any written reply or rejection reason.',
  'A copy of anything you uploaded, kept by you. Do not post identity, bank or land papers to anyone who is not the official office.',
]);

/** Static Civic Help Setu safety copy. It is our own guidance, not a fact read from a source. */
export const SAFETY_NOTES = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of documents. Do not type them here.',
  'Do not pay an agent or any person to "fix" a rejected application or to speed up a grievance. CPGRAMS states it charges no fee.',
  'Never share an OTP with anyone who says they are helping with an appeal.',
  'Use only pmay-urban.gov.in, pmaymis.gov.in and pgportal.gov.in, and check the address in the browser before signing in.',
]);
