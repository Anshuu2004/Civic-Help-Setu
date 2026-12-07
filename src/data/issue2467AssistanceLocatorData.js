/**
 * @file issue2467AssistanceLocatorData.js
 * @description Source-grounded records for offline and Common Service Centre (CSC) application assistance (#2467).
 *
 * Every fact carries { sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }. The quote is a short verbatim
 * extract read from the page or document named in sourceUrl on 2026-12-07, and the locator says where it sits. `publishedOn: null`
 * means the source prints no publication or update date, and `publishedBasis` says why; it is never guessed. Contact numbers and
 * e-mail addresses are recorded only when they appear in the quote. Anything not read from an official page is absent.
 *
 * No official dataset of centre addresses could be fetched: the CSC locator is an interactive search tool, not a downloadable
 * list, so OFFICIAL_CENTRES is empty. No centre address, phone number or opening hour has been invented. Records are
 * `pending_review`: a maintainer must approve them before they are shown as current.
 */

export const VERIFIED_ON = '2026-12-07';

/** Hosts outside gov.in/nic.in that an official gov.in page links to as its own tool. Each needs a recorded reason. */
export const EXTRA_OFFICIAL_HOSTS = Object.freeze({
  'csccloud.in': 'The CSC Digital Seva portal (digitalseva.csc.gov.in) links "CSC Locator" to locator.csccloud.in. Maintainer to confirm the domain with CSC e-Governance Services India before approval.',
  'cscprod.my.site.com': 'csc.gov.in links its "Grievance Redressel Portal" to cscprod.my.site.com/citizenlogin. This is a third-party hosting domain; maintainer to confirm with CSC before approval.',
});

export const STATES = Object.freeze([
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
]);

export const ROUTES = Object.freeze(['online', 'csc_assisted', 'institution_mediated', 'local_body', 'state_counter']);
export const NEEDS = Object.freeze(['find_nearest_centre', 'helpline', 'grievance', 'fraud_warning', 'what_is_csc']);

/** Which record kinds answer which need. */
export const NEED_KINDS = Object.freeze({
  find_nearest_centre: ['locator_tool'],
  helpline: ['helpdesk'],
  grievance: ['helpdesk', 'grievance_route'],
  fraud_warning: ['anti_fraud'],
  what_is_csc: ['definition'],
});

/** Routes for which no official page was read. They are reported as gaps, never filled in. */
export const ROUTE_GAPS = Object.freeze({
  online: 'No official page was read that explains the online application route, so none is described here.',
  institution_mediated: 'No official page was read for school or college mediated applications, so none is described here.',
  local_body: 'No official page was read for Panchayat, urban local body or department counters, so none is described here.',
});

const prov = (sourceUrl, publishedOn, publishedBasis, locator, quote) => ({
  sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: VERIFIED_ON,
});

const CSC_HOME = 'https://csc.gov.in/';
const CSC_HOME_PUB = ['2026-11-11', 'Printed page footer "Last Updated On: 11-11-2026" on the csc.gov.in home page.'];
const DS_HOME = 'https://digitalseva.csc.gov.in/';
const DS_PUB = ['2025-12-16', 'Printed page footer "Last Updates : 16 DEC 2025" on the Digital Seva home page.'];
const LOC_HOME = 'https://locator.csccloud.in/';
const LOC_PUB = [null, 'The locator page prints no publication or update date. The only date is a footer copyright notice (2025), which is not a publication date.'];
const EM_PDF = 'https://emitra.rajasthan.gov.in/assets/downloads/Helpdesk_e-Mitra_V14.pdf';
const EM_PUB = [null, 'The document text prints no date and no version date.'];

export const ASSISTANCE_RECORDS = [
  {
    id: 'csc-official-locator',
    kind: 'locator_tool',
    route: 'csc_assisted',
    jurisdiction: { scope: 'national', states: [] },
    operator: 'CSC e-Governance Services India Limited',
    title: 'CSC Locator (nearest Common Services Centre)',
    audience: 'citizens',
    reviewStatus: 'pending_review',
    version: 1,
    facts: [
      {
        field: 'locatorLink', type: 'url', value: LOC_HOME,
        ...prov(DS_HOME, ...DS_PUB, 'Top navigation link labelled "CSC Locator" on the Digital Seva home page', 'CSC Locator'),
      },
      {
        field: 'searchModes', type: 'text',
        value: 'The locator page offers four ways to search: by State, by VLE’s address, by CSC ID and by PIN. This tool does not run the search; use the official page.',
        ...prov(LOC_HOME, ...LOC_PUB, 'Search tabs on the locator page', 'Search by State Search by VLE’s Address Search by CSC ID Search by Pin'),
      },
      {
        field: 'locatorHelpdeskEmail', type: 'email', value: 'helpdesk@csc.gov.in',
        ...prov(LOC_HOME, ...LOC_PUB, 'Header of the locator page', 'helpdesk@csc.gov.in 011 4975 4975'),
      },
      {
        field: 'locatorHelpdeskPhone', type: 'phone', value: '011 4975 4975',
        ...prov(LOC_HOME, ...LOC_PUB, 'Header of the locator page', 'helpdesk@csc.gov.in 011 4975 4975'),
      },
    ],
  },
  {
    id: 'csc-citizen-helpdesk',
    kind: 'helpdesk',
    route: 'csc_assisted',
    jurisdiction: { scope: 'national', states: [] },
    operator: 'CSC e-Governance Services India Limited',
    title: 'CSC helpdesk for citizens and VLEs',
    audience: 'citizens',
    reviewStatus: 'pending_review',
    version: 1,
    facts: [
      {
        field: 'helpline', type: 'phone', value: '14599',
        ...prov(CSC_HOME, ...CSC_HOME_PUB, 'Header strip of the csc.gov.in home page',
          'Helpdesk 14599 (Citizen and VLE) - Working Hours: 9:30 AM to 6:00 PM (Monday to Saturday)'),
      },
      {
        field: 'helplineHours', type: 'text', value: 'Working hours stated: 9:30 AM to 6:00 PM, Monday to Saturday.',
        ...prov(CSC_HOME, ...CSC_HOME_PUB, 'Header strip of the csc.gov.in home page',
          'Helpdesk 14599 (Citizen and VLE) - Working Hours: 9:30 AM to 6:00 PM (Monday to Saturday)'),
      },
    ],
  },
  {
    id: 'csc-grievance-portal',
    kind: 'grievance_route',
    route: 'csc_assisted',
    jurisdiction: { scope: 'national', states: [] },
    operator: 'CSC e-Governance Services India Limited',
    title: 'CSC Grievance Redressal Portal',
    audience: 'citizens',
    reviewStatus: 'pending_review',
    version: 1,
    facts: [
      {
        field: 'grievancePortalLink', type: 'url', value: 'https://cscprod.my.site.com/citizenlogin',
        ...prov(CSC_HOME, ...CSC_HOME_PUB, 'Footer link labelled "Grievance Redressel Portal" on the csc.gov.in home page', 'Grievance Redressel Portal'),
      },
      {
        field: 'trackIssueLink', type: 'text', value: 'The Digital Seva page also shows a "Log/Track Your Issue" link to the grievance portal beside the 14599 helpdesk.',
        ...prov(DS_HOME, ...DS_PUB, 'Quick Connect section of the Digital Seva home page', 'Helpdesk 14599 (Citizen and VLE) Log/Track Your Issue'),
      },
    ],
  },
  {
    id: 'csc-what-is-a-csc',
    kind: 'definition',
    route: 'csc_assisted',
    jurisdiction: { scope: 'national', states: [] },
    operator: 'CSC e-Governance Services India Limited',
    title: 'What a Common Services Centre is',
    audience: 'citizens',
    reviewStatus: 'pending_review',
    version: 1,
    facts: [
      {
        field: 'definition', type: 'text',
        value: 'Common Services Centres are access points for delivery of Government-to-Citizen (G2C) e-Services within the reach of the citizen. Whether a centre can help with a particular scheme is not stated on that page.',
        ...prov(CSC_HOME, ...CSC_HOME_PUB, 'About text on the csc.gov.in home page',
          'Common Services Centres are the access points for delivery of Government-to-Citizen (G2C) e-Services within the reach of the citizen'),
      },
    ],
  },
  {
    id: 'csc-payment-advisory',
    kind: 'anti_fraud',
    route: 'csc_assisted',
    jurisdiction: { scope: 'national', states: [] },
    operator: 'CSC e-Governance Services India Limited',
    title: 'CSC advisory against paying for verification or activation',
    audience: 'operators',
    reviewStatus: 'pending_review',
    version: 1,
    facts: [
      {
        field: 'operatorAdvisory', type: 'text',
        value: 'CSC’s own notice tells village level entrepreneurs (operators) not to pay anyone for physical verification or CSC ID or service activation, and to report any such demand to 14599. It is addressed to operators, not citizens.',
        ...prov(CSC_HOME, ...CSC_HOME_PUB, 'Notice titled "IMPORTANT ADVISORY FOR VLEs" on the csc.gov.in home page',
          'VLEs are advised NOT to make any payment to any person for Physical Verification (PV), CSC ID/service activation'),
      },
    ],
  },
  {
    id: 'rajasthan-emitra-technical-support',
    kind: 'helpdesk',
    route: 'state_counter',
    jurisdiction: { scope: 'state', states: ['Rajasthan'] },
    operator: 'Department of Information Technology and Communication, Government of Rajasthan (e-Mitra)',
    title: 'e-Mitra technical support (kiosk-side document)',
    audience: 'operators',
    audienceNote: 'The document is a technical-support contact sheet that mentions kiosk activation and a Help & Support module. It is not written as a citizen guide, and it lists no counter or kiosk addresses.',
    reviewStatus: 'pending_review',
    version: 1,
    facts: [
      {
        field: 'tollFree', type: 'phone', value: '181',
        ...prov(EM_PDF, ...EM_PUB, 'Header block, page 1', 'TOLL FREE NO.: 181'),
      },
      {
        field: 'supportEmail', type: 'email', value: 'HELPDESK.EMITRA@RAJASTHAN.GOV.IN',
        ...prov(EM_PDF, ...EM_PUB, 'Header block, page 1', 'MAIL ID: HELPDESK.EMITRA@RAJASTHAN.GOV.IN'),
      },
      {
        field: 'supportPhoneA', type: 'phone', value: '0141-2922238',
        ...prov(EM_PDF, ...EM_PUB, 'Header block, page 1', 'CONTACT: 0141-2922238, 0141-2922241'),
      },
      {
        field: 'supportPhoneB', type: 'phone', value: '0141-2922241',
        ...prov(EM_PDF, ...EM_PUB, 'Header block, page 1', 'CONTACT: 0141-2922238, 0141-2922241'),
      },
    ],
  },
];

/**
 * Physical centre records (name, address, optional phone and hours). EMPTY on purpose: no official dataset could be fetched, and
 * no address, phone number or opening hour may be invented. A centre may be added only with provenance whose quote contains its
 * address (and phone, if given); the service rejects it otherwise.
 */
export const OFFICIAL_CENTRES = [];
