/**
 * @file issue2519PmKusumStateApplicationData.js
 * @description Source-grounded State-by-State application routes for PM-KUSUM stand-alone solar pumps (Component B): who receives the
 * application, whether it is online or at an office, the documents each State named, vendor choice and payment steps, and what
 * happens after installation (#2519).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the official documents named in sourceUrl: the "Flow chart for Component B" files that MNRE hosts on pmkusum.mnre.gov.in for
 * eight States, the original MNRE guideline, MNRE training slides and a Lok Sabha answer on sansad.in (Parliament's own site).
 * `quote` is a short verbatim extract that was machine-checked against the fetched text. `publishedOn: null` means no date is
 * printed; the State charts print no date, but their file names carry a date in October 2022, recorded as `routeDocumentDate`.
 * Anything not read is absent, not invented. All records are `pending_review`.
 *
 * IMPORTANT: the State charts are about 4 years old. The service shows a State route as current only while its document is no more
 * than 365 days old, so on 2026-12-07 every State route is shown as "older than one year, confirm with the State agency". No State
 * route is shown as an open application window, and no registration web address is given: none was link-checked, the Assam chart
 * prints a bare IP address, and portals and agencies may have changed since 2022.
 *
 * Scope: State application steps, documents, status and grievance. The funding split is #2489; eligibility tests are #2499.
 * Only eight States have a chart on that MNRE page; every other State is simply "not read", never guessed.
 */

export const VERIFIED_ON = '2026-12-07';

const KG = 'https://pmkusum.mnre.gov.in/assets/pdf/KUSUMguidelines.pdf';
const KG_BASIS = 'No publication date printed. This is the original guideline text: its model agreements refer to the "MNRE Scheme notified on 8th March 2019". Amendments followed (PIB, 13 November 2020), and a newer comprehensive guideline notice exists but could not be read.';
const LS1613 = 'https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AU1613_pL4wQI.pdf';
const SESSION = 'https://pmkusum.mnre.gov.in/assets/pdf/Session%20on%20Documentation%20and%20Compliance%20under%20the%20PM-KUSUM%20scheme.pdf';
const CHART_BASE = 'https://pmkusum.mnre.gov.in/assets/pdf/Agencies%20component%20B/';

const mk = (sourceUrl, publishedOn, dateBasis) => (value, locator, quote) => ({ value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED_ON });
const kg = mk(KG, null, KG_BASIS);
const ls = mk(LS1613, '2026-07-29', 'Printed: "ANSWERED ON 29.07.2026", Lok Sabha Unstarred Question No. 1613.');
const session = mk(SESSION, null, 'No publication date printed on the MNRE training slides "Session on Documentation and Compliances under PM-KUSUM".');
const chart = (file, day) => mk(CHART_BASE + file, null, `No date printed in the chart text. The file name carries ${day}. The chart describes Component B only.`);

export const BENEFIT_TYPES = Object.freeze({
  subsidy: 'Part of the cost is met by the government and you pay the rest. It is not a free pump.',
  service: 'A process or facility, such as registration, inspection or a helpline, rather than money.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'A pump is allotted through your State agency only. Do not pay any agent or "middleman" to register you or to push your application.',
  'Pay your share only to the agency, or the empanelled vendor the agency names, against a receipt. The charts name the payee for each State; check it with the State office first.',
  'Official offices and portals never ask for your OTP, password or bank PIN. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or documents. Show originals only at the official office when asked.',
  'Do not buy or install a pump before the State sanctions it; systems already installed are not considered.',
]);

export const ROUTE_KINDS = Object.freeze(['online', 'offline', 'online_or_offline']);

/** Days after which a State chart is no longer shown as current. */
export const MAX_ROUTE_AGE_DAYS = 365;

/** What was not found in any document read, so a gap is not mistaken for "no such route". */
export const NOT_FOUND = Object.freeze([
  'a national status-tracking page for an individual application',
  'a PM-KUSUM grievance telephone number or portal',
  'application routes for the States and Union Territories without a chart on the MNRE page',
  'any dated notice that a State is accepting applications today',
  'the current State portal addresses (none was link-checked)',
]);

const PERIOD = ls(
  'The implementation timeline of PM-KUSUM is extended to 31 March 2027 for all components, according to a Lok Sabha answer of 29 July 2026. It is a parliamentary answer; no MNRE notice of the extension was read.',
  'Answer to part (e)',
  'The implementation timeline of PM KUSUM scheme is extended till 31.03.2027 for all components of the scheme.',
);
const PROGRAMME = { period: 'Up to 31 March 2027', periodEndsOn: '2027-03-31', continuation: null };
const NO_WINDOW = 'No dated notice that this State is accepting applications today was read, so the window is not announced.';
const base = { programme: PROGRAMME, reviewStatus: 'pending_review', version: 1 };

const stateRecord = (o) => ({
  ...base,
  id: `route-${o.slug}`,
  name: `PM-KUSUM Component B application route: ${o.state}`,
  topic: 'state_route',
  state: o.state,
  routeKind: o.routeKind,
  routeDocumentDate: o.documentDate,
  benefitType: 'subsidy',
  administeringBody: o.agency,
  geographicCoverage: o.state,
  application: { route: o.routeKind, windowStatus: 'not_announced', note: `${o.note} ${NO_WINDOW}` },
  facts: { period: PERIOD, ...o.facts },
  history: [{ version: 1, at: VERIFIED_ON, summary: `Initial record from the ${o.state} Component B flow chart.` }],
});

export const ROUTE_RECORDS = [
  stateRecord({
    slug: 'telangana', state: 'Telangana', agency: 'TSREDCO (abbreviation as printed in the chart; full name not printed)', routeKind: 'online',
    documentDate: '2022-10-17', note: 'Online portal registration with a mobile number; the beneficiary share is paid to TSREDCO.',
    facts: (() => {
      const c = chart('Telangana_17.10.2022.pdf', '17.10.2022');
      return {
        register: c(
          'The farmer registers on the State portal with a mobile number, then fills the online application choosing Component-B.',
          'Chart, "Login to Portal" and "Registration form" boxes',
          'The farmer has to register with their mobile number',
        ),
        beneficiaryShare: c(
          'The beneficiary share depends on pump capacity and model and is paid to TSREDCO, with the transaction details entered in the application. Pay only to the agency account the State portal shows.',
          'Chart, "Registration form" box',
          'the beneficiary share amount will be deposit to TSREDCO by duly submitting the transaction details accordingly.',
        ),
        documents: c(
          'Ownership or lease details of agricultural land, an ID proof (voter ID, Aadhaar or driving licence), the pattadar passbook, deed or registered sale deed with attestation, and a self-declaration by the farmer.',
          'Chart, "Registration form" box, documents (i) to (iv)',
          'Owner ship of agriculture Land/ Lease of land details',
        ),
        vendor: c(
          'The vendor is chosen from the EESL-finalised vendors according to the pump model the farmer wants, and a letter of award is issued.',
          'Chart, "Selection of Vendor/Supplier" box',
          'the appropriate finalized vendor of EESL shall be chosen and LOA will be awarded.',
        ),
        payment: c(
          'After the work the supplier submits the pump completion report. The subsidy flows through TSREDCO under the MNRE rules for central sector schemes; the farmer is not asked to claim it.',
          'Chart, "Selection of Vendor/Supplier" and "Release of subsidy/CFA Amount" boxes',
          'TSREDCO shall be liable for Fund Flow by duly following the Guidelines issued by MNRE',
        ),
      };
    })(),
  }),
  stateRecord({
    slug: 'assam', state: 'Assam', agency: 'AEDA, Assam (abbreviation taken from the web address in the chart; full name not printed)', routeKind: 'online',
    documentDate: '2022-10-13', note: 'Online registration with name and mobile number; the chart prints a bare IP address for registration, which is not repeated here.',
    facts: (() => {
      const c = chart('Assam_13.10.2022.pdf', '13.10.2022');
      return {
        info: c(
          'The AEDA PM-KUSUM page is named for the operational guidelines and the list of empanelled vendors.',
          'Chart, first box',
          'Download Operational Guidelines, Empanelled Vendors etc.',
        ),
        register: c(
          'The farmer registers with name and mobile number, logs in with that mobile number and submits the application.',
          'Chart, registration, login and submit boxes',
          'Register using Name and Mobile Number',
        ),
        documents: c(
          'A passport photo, an ID proof (voter ID, Aadhaar or driving licence) and the myadi patta of the applicant\'s agricultural land.',
          'Chart, documents box',
          'Myaadi patta of agricultural land of applicant',
        ),
      };
    })(),
  }),
  stateRecord({
    slug: 'himachal-pradesh', state: 'Himachal Pradesh', agency: 'Sub-Divisional Soil Conservation Officer under the State agriculture department, as printed in the chart', routeKind: 'online',
    documentDate: '2022-10-13', note: 'Register on the State PM-KUSUM agriculture site, create a login and submit.',
    facts: (() => {
      const c = chart('Himachal_13.10.2022.docx', '13.10.2022');
      return {
        register: c(
          'The farmer downloads the scheme documents, registers on the State site (the Sub-Divisional Soil Conservation Officer is named), creates a login and password and submits the application. Never share the password with anyone else.',
          'Chart, first boxes',
          'Create Login and Password',
        ),
        officer: c(
          'The chart names the Sub-Divisional Soil Conservation Officer as the office for registration.',
          'Chart, "For registration go to" line',
          '(sub Divisional Soil Conservation officer)',
        ),
        documents: c(
          'Ration card and Aadhaar card, a land holding certificate, and an affidavit by the farmer on using the solar pump for irrigation and other high-tech farm machinery.',
          'Chart, documents box',
          'Land holding certificate',
        ),
      };
    })(),
  }),
  stateRecord({
    slug: 'jharkhand', state: 'Jharkhand', agency: 'Jharkhand State PM-KUSUM portal (the chart does not name the agency)', routeKind: 'online',
    documentDate: '2022-10-13', note: 'Online "Farmer Registration" and document upload.',
    facts: (() => {
      const c = chart('Jharkhand_13.10.2022.docx', '13.10.2022');
      return {
        register: c(
          'The farmer chooses "Farmer Registration" on the State portal, fills the application form and uploads the requested documents.',
          'Chart, first boxes',
          'Fill the application form and upload the requested documents',
        ),
        documents: c(
          'Land rent (lagaan) receipt, an address proof (Aadhaar, voter ID or ration card), the beneficiary\'s signature and a photograph.',
          'Chart, documents box',
          'Land Lagaan Rasid',
        ),
        addressProof: c(
          'The chart lists Aadhaar, voter ID or ration card as the address proof, so a farmer without Aadhaar may have another choice.',
          'Chart, documents box',
          'Address Proof (Aadhaar Card/VoterID Card/Ration Card)',
        ),
      };
    })(),
  }),
  stateRecord({
    slug: 'ladakh', state: 'Ladakh', agency: 'Ladakh Renewable Energy Development Agency (LREDA), Leh, as printed in the chart', routeKind: 'offline',
    documentDate: '2022-10-28', note: 'Office-mediated: the chart is for Leh district and says to contact the PM KUSUM project in-charge at LREDA.',
    facts: (() => {
      const c = chart('Ladakh_28.10.2022.docx', '28.10.2022');
      return {
        register: c(
          'For Leh district the farmer contacts the PM KUSUM project in-charge at LREDA (Energy Park, Gupukx They, Leh).',
          'Chart, first box',
          'farmer to contact Project In-charge, PM KUSUM in LREDA',
        ),
        documents: c(
          'A passport-size photo and an ID proof (voter ID, Aadhaar card, driving licence or similar).',
          'Chart, documents box',
          'ID proof (voter id/ aadhar card/ driving license etc.)',
        ),
        fee: c(
          'The 2022 chart prints an application fee of Rs 20 per form, paid when the form is submitted at the LREDA office. Pay it only at the office against a receipt; ask whether it still applies.',
          'Chart, last box',
          'Submit Application form in the LREDA office (Application fee – Rs 20 per form)',
        ),
      };
    })(),
  }),
  stateRecord({
    slug: 'tamil-nadu', state: 'Tamil Nadu', agency: 'Agricultural Engineering Department, Government of Tamil Nadu', routeKind: 'online_or_offline',
    documentDate: '2022-10-13', note: 'Online farmer registration or an offline form submitted to the subdivision office.',
    facts: (() => {
      const c = chart('Tamil%20Nadu_13.10.2022.docx', '13.10.2022');
      return {
        register: c(
          'The farmer can register online, where the form goes to the subdivision office, or download the application from the department site and submit it to the subdivision office.',
          'Chart, "Online Registration" and "Offline Registration" boxes',
          'Download Application from the www.aed.tn.gov.in',
        ),
        vendorChoice: c(
          'The farmer is free to choose among the empanelled companies, and the company does a techno-feasibility survey together with department officials.',
          'Chart, vendor and survey boxes',
          'Farmers are free to select the companies from the list of empanelled companies',
        ),
        farmerContribution: c(
          'The farmer contribution is taken by demand draft in favour of the selected company and submitted to the subdivision office.',
          'Chart, contribution box',
          'Farmer Contribution (Demand Draft) in the favour of selected company to be taken and submit to concerned subdivision office',
        ),
        installation: c(
          'After the work order, the company installs the pump and the department officials verify it with the farmer and company person. Payment is released to the company on completion papers and invoice, including the farmer contribution.',
          'Chart, installation, verification and payment boxes',
          'On receipt of JCR ,PCR and Invoice Payment Release to the company including Farmer contribution',
        ),
      };
    })(),
  }),
  stateRecord({
    slug: 'tripura', state: 'Tripura', agency: 'TREDA, Tripura (abbreviation as printed in the chart; full name not printed)', routeKind: 'offline',
    documentDate: '2022-10-13', note: 'Paper application form submitted at TREDA or Block Development Officer offices.',
    facts: (() => {
      const c = chart('Tripura_13.10.2022.docx', '13.10.2022');
      return {
        submit: c(
          'The filled form is submitted at the TREDA Director General office in Agartala, TREDA district offices, or the offices of Block Development Officers.',
          'Chart, "can be submitted to the following offices"',
          'The duly filled up applications can be submitted to the following offices:',
        ),
        documents: c(
          'A copy of the land record (parcha) not less than 3 months old and an ID proof; the chart names Aadhaar card as the ID proof.',
          'Chart, documents box',
          'Copy of Parcha (Not less than 3 months old) in support of land owned by the farmer and Aadhar Card as identity proof',
        ),
        headOffice: c(
          'The chart names the Office of the Director General, TREDA, Vigyan Bhawan, Gorkhabasti, Agartala as one submission office.',
          'Chart, list of offices',
          'Office of the Director General, TREDA, Vigyan Bhawan, Gorkhabasti, Agartala',
        ),
      };
    })(),
  }),
  stateRecord({
    slug: 'punjab', state: 'Punjab', agency: 'PEDA, Punjab (abbreviation taken from the web addresses in the chart; full name not printed)', routeKind: 'online',
    documentDate: '2022-10-14', note: 'Fill and upload the application form on the PEDA PM-KUSUM site.',
    facts: (() => {
      const c = mk('https://pmkusum.mnre.gov.in/assets/pdf/Punjab_14.10.2022%20(002).pdf', null, 'No date printed in the chart text. The file name carries 14.10.2022. The chart describes Component B only.');
      return {
        register: c(
          'The farmer fills the application form and uploads it on the State PM-KUSUM site run by PEDA.',
          'Chart, "Fill and upload" line',
          'Fill and upload the application form',
        ),
        documents: c(
          'A photograph; a Patwari certificate for the land or a self-attested affidavit; a PSPCL certificate of no electric motor connection for irrigation, or an affidavit; and a micro-irrigation certificate or affidavit.',
          'Chart, "Documents required"',
          'PSPCL Certificate for no electric motor connection for irrigation or affidavit / self attested certificate',
        ),
        scCertificate: c(
          'A Scheduled Caste certificate is listed only for SC farmers. It is a document for those who claim that category, not for everyone.',
          'Chart, "Documents required"',
          'Copy of Scheduled Caste Certificate (Only for SC Farmers).',
        ),
        microIrrigation: c(
          'A certificate or affidavit about a micro-irrigation system on the land is asked for.',
          'Chart, "Documents required"',
          'Certificate for Micro Irrigation system in the land or affidavit / self attested certificate of farmer',
        ),
      };
    })(),
  }),
  {
    ...base,
    id: 'route-generic-sia-journey',
    name: 'PM-KUSUM Component B: the steps every State follows after you apply',
    topic: 'journey',
    state: null,
    routeKind: null,
    routeDocumentDate: null,
    benefitType: 'service',
    administeringBody: 'State Implementing Agency (SIA), under MNRE sanction rules',
    geographicCoverage: 'All States that took part.',
    application: { route: 'state_agency', windowStatus: 'not_announced', note: 'The steps are from the MNRE guideline and MNRE training slides, both undated. ' + NO_WINDOW },
    facts: {
      period: PERIOD,
      siaSelects: kg(
        'The State Implementation Agency selects the beneficiaries and runs the scheme; MNRE does not pick individual farmers.',
        'Section 3.II, Component B, paragraph "Allocation and procurement of pumps"',
        'The selection of beneficiaries and implementation of scheme would be the responsibility of the State Implementation Agency.',
      ),
      registration: session(
        'The training slides list the stages as social engineering, application registration, a central or State tender to empanel vendors, a letter of intent, and a letter of award for the sanctioned number of pumps.',
        'Slide "Application & Vendor Empanelment"',
        'Tender (Central/State) is done for the Empanelment of vendors.',
      ),
      farmerShare: session(
        'Before installation the agency does a site survey and collects the farmer share. Pay it only to the payee the State names.',
        'Slide on preparatory activity for installation',
        'Collection of Farmer Share.',
      ),
      inspection: session(
        'A pre-dispatch inspection (PDI) is called; on success a notice to proceed is issued. The installed pump is mapped on the State solar energy data management (SEDM) portal.',
        'Slide on installation',
        'On successful PDI, NTP shall be issued',
      ),
      preInstalled: kg(
        'Proposals for systems already installed or under installation are not considered. Wait for the State sanction before buying or installing.',
        'Section 3.II, Component B, paragraph "Allocation and procurement of pumps"',
        'Proposals wherein the systems have already been installed/ under installation will not be considered',
      ),
      completion: session(
        'On completion the agency sends MNRE a project completion report with an installer-wise list of beneficiaries. This is the agency\'s paperwork, not a form the farmer files.',
        'Slide "Documents to be submitted with the Completion Report"',
        'Installer-wise List of Beneficiaries (CSV)',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the guideline and MNRE training slides.' }],
  },
  {
    ...base,
    id: 'route-status-and-grievance',
    name: 'PM-KUSUM: maintenance, helpline, complaints and who is responsible',
    topic: 'status_grievance',
    state: null,
    routeKind: null,
    routeDocumentDate: null,
    benefitType: 'service',
    administeringBody: 'State Implementing Agency and the empanelled vendor',
    geographicCoverage: 'All States that took part.',
    application: { route: 'state_agency', windowStatus: 'not_announced', note: 'No national status-tracking page or grievance telephone number was found in the documents read; the vendor and State agency are the named routes. ' + NO_WINDOW },
    facts: {
      period: PERIOD,
      vendorDuties: kg(
        'The vendor must give a 5-year maintenance contract, real-time monitoring, a helpline, district-level service centres and comply with performance standards for complaints and redressal.',
        'Section 3.II, Component B, paragraph "Allocation and procurement of pumps"',
        'the successful bidder shall provide AMC for five years from the date of installation, real time monitoring, helpline, district level service centres',
      ),
      helplineOnPump: kg(
        'The vendor must keep one authorised service centre in each operational district and a helpline in the local language in each State, and the helpline number must be shown on the pump or controller where the user can see it.',
        'Section 3.II, Component B, "Monitoring and maintenance"',
        'Helpline number shall be indicated on the pump/ controller at suitable',
      ),
      remoteMonitoring: kg(
        'Every sanctioned pump gets a remote monitoring system from the vendor, and performance data goes online to MNRE.',
        'Section 3.II, Component B, "Monitoring and maintenance"',
        'All solar Agriculture pumps sanctioned under the Programme shall be provided with remote monitoring system by the vendor.',
      ),
      serviceCentres: session(
        'The agency must publish the vendors\' service-centre details on the State SEDM portal and the central portal.',
        'Slide "Documents to be submitted with the Completion Report", item 4',
        'Detail of Service Centers on SEDM & Central Portal.',
      ),
      responsibility: ls(
        'The Ministry says implementation is the responsibility of the State implementing agencies, so complaints about selection or delay go to the State agency first.',
        'Answer to part (b)',
        'The implementation of the scheme is the responsibilities of SIAs.',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the guideline, the training slides and the Lok Sabha answer.' }],
  },
];

export const STATES_WITH_ROUTE = Object.freeze(ROUTE_RECORDS.filter((r) => r.state).map((r) => r.state));
