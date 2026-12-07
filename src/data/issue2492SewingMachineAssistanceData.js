/**
 * @file issue2492SewingMachineAssistanceData.js
 * @description Versioned, source-grounded records for sewing machine and tailoring equipment assistance (#2492).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read from the official
 * pages and documents named in sourceUrl on 2026-12-07 (PIB, the PM Vishwakarma portal, the Tamil Nadu Social Welfare site, the
 * Haryana Labour Department pages, and Karnataka, Maharashtra and Tamil Nadu district portals hosted by NIC). `publishedOn: null`
 * means no publication date is printed; `dateBasis` then says what the page does print. `quote` is a short verbatim phrase
 * (25 words or fewer) from the fetched text; two Haryana quotes and one Maharashtra quote are in Hindi or Marathi as printed.
 * Anything not read from an official page is absent, not invented. All records are `pending_review`.
 *
 * Application windows are only the dates printed on the notice (DD/MM/YYYY on the page, stored as YYYY-MM-DD). Every window found
 * had already closed by 2026-12-07. No national "free silai machine" scheme exists in the official sources read; the central
 * route found is the PM Vishwakarma tailor trade. Not reachable from the fetching machine on 2026-12-07: tnadw.tn.gov.in,
 * sje.gujarat.gov.in, haryanascbc.gov.in. Nothing was read from those hosts.
 */

export const VERIFIED = '2026-12-07';

const PMV_2023 = 'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=1959098&reg=48&lang=2';
const PMV_2026 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2310717&reg=48&lang=2';
const PMV_CONTACT = 'https://pmvishwakarma.gov.in/Home/ContactUs';
const TN_SW = 'https://www.tnsocialwelfare.tn.gov.in/en/specilisationsspecial-programme-section/free-supply-of-sewing-machine-scheme';
const TN_KRISHNAGIRI = 'https://krishnagiri.nic.in/scheme/priceless-sewing-machines/';
const KA_RAICHUR = 'https://raichur.nic.in/en/notice/application-for-power-operated-sewing-machine-to-rural-women-from-dept-of-industries-and-commerce-2/';
const KA_KALABURAGI = 'https://kalaburagi.nic.in/en/notice/application-for-power-operated-sewing-machine-to-rural-women-from-dept-of-industries-and-commerce/';
const KA_BANGALORE_RURAL = 'https://bangalorerural.nic.in/en/notice/bric-en/';
const KA_BIDAR = 'https://bidar.nic.in/en/application-for-free-distribution-of-various-equipments-to-rural-beneficiaries-from-department-of-industries-and-commerce/';
const MH_JALNA = 'https://zpjalna.maharashtra.gov.in/en/scheme/application-form-for-sewing-machine-under-the-scheme-to-provide-various-materials-to-women-in-rural-areas-for-the-year-2024-2025/';
const HR_BOCW = 'https://hrylabour.gov.in/bocw/settings/schemeDetail/108';
const HR_SARAL = 'https://saralharyana.gov.in/getServiceDesc.html?serviceId=11040003';

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const pib = (value, sourceUrl, posted, iso, locator, quote) => fact(value, sourceUrl, iso, `Printed on the page: "Posted On: ${posted}".`, locator, quote);
const page = (value, sourceUrl, stamp, locator, quote) => fact(value, sourceUrl, null, `No publication date printed. The page prints "${stamp}".`, locator, quote);
const undated = (value, sourceUrl, locator, quote) => fact(value, sourceUrl, null, 'No publication date or update date printed; page read on the verification date.', locator, quote);

/** Plain-language meaning of each assistance type, so they are not confused. Definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  'in-kind': 'You receive the machine itself, free of charge, instead of money.',
  grant: 'Money given for a purpose; not paid back.',
  'e-voucher': 'A voucher you use to buy tools from approved sources; not cash.',
  concession: 'You pay a reduced price rather than nothing.',
  loan: 'Money you must repay. A subsidy may reduce its cost.',
  service: 'Training, registration or a helpline rather than money or goods.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'No official source read lists a national "free silai machine" scheme open to everyone. The central route found is the PM Vishwakarma tailor trade, which has its own conditions and registers only through Common Service Centres.',
  'Agents and fees are not needed. Do not pay anyone to "get" a sewing machine or to "register" you.',
  'Official offices do not ask for OTPs, passwords or bank PINs. Never share them, and do not click links in forwarded messages.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Show originals only at the official office.',
]);

/** Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: 'https://www.myscheme.gov.in/', purpose: 'Discovery and verification of central and state schemes. Not a registration form.', httpStatusOn20261207: 200 },
  { url: 'https://pmvishwakarma.gov.in/', purpose: 'PM Vishwakarma portal: scheme information and contact page. Registration is through Common Service Centres only.', httpStatusOn20261207: 200 },
  { url: 'https://hrylabour.gov.in/', purpose: 'Haryana Labour Department portal: building-worker welfare scheme pages.', httpStatusOn20261207: 200 },
  { url: 'https://saralharyana.gov.in/getServiceDesc.html?serviceId=11040003', purpose: 'SARAL Haryana service description for the HBOCWW sewing machine scheme. The application form itself was not opened.', httpStatusOn20261207: 200 },
]);

export const SEWING_MACHINE_RECORDS = [
  {
    id: 'pm-vishwakarma-tailor-darzi',
    name: 'PM Vishwakarma: Tailor (Darzi) trade, toolkit e-voucher and skill training',
    kind: 'central_scheme',
    scheme: 'PM Vishwakarma',
    benefitType: 'e-voucher',
    regions: ['central'],
    audiences: ['tailor-artisan'],
    administeringBody: 'Ministry of Micro, Small and Medium Enterprises (with Ministry of Skill Development and Entrepreneurship and the Department of Financial Services)',
    geographicCoverage: 'Nationwide',
    programme: { period: null, statusKnownOn: '2026-09-16', historical: false },
    application: {
      route: 'csc_only',
      selfRegistration: 'not_available',
      window: null,
      note: 'Registration is through Common Service Centres only. The 2026 PIB backgrounder says the 30 lakh registration target has been achieved; whether new registrations are accepted was not stated. Applications window: not announced. Verification runs at the Gram Panchayat or Urban Local Body, then the District Implementation Committee, then the Screening Committee.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [{ directory: '#2439', id: 'pm-vishwakarma-toolkit', note: 'The general PM Vishwakarma toolkit record is in the asset-benefit directory; this record adds the tailor trade and eligibility facts.' }],
    facts: {
      trade: pib(
        'Tailor (Darzi) is one of the 18 trades covered.',
        PMV_2023, '20 SEP 2023 5:42PM', '2023-09-20', 'List of trades',
        '(xvii) Tailor (Darzi); and (xviii) Fishing Net Maker.',
      ),
      toolkit: pib(
        'A toolkit incentive of up to Rs. 15,000 in the form of e-vouchers at the start of basic skill training. It is a voucher, not cash and not a sewing machine handed over.',
        PMV_2023, '20 SEP 2023 5:42PM', '2023-09-20', 'Benefit (iii) Toolkit Incentive',
        'A toolkit incentive of upto Rs. 15,000 in the form of e-vouchers at the beginning of Basic Skill Training.',
      ),
      training: pib(
        'Basic training of 5-7 days and advanced training of 15 days or more, with a stipend of Rs. 500 per day.',
        PMV_2023, '20 SEP 2023 5:42PM', '2023-09-20', 'Benefit (ii) Skill Upgradation',
        'Basic Training of 5-7 days and Advanced Training of 15 days or more, with a stipend of Rs. 500 per day',
      ),
      eligibility: pib(
        'Aged 18 or above, working with hands and tools in one of the 18 notified family-based traditional trades, in the unorganised sector on a self-employment basis.',
        PMV_2026, '16 SEP 2026 11:10AM', '2026-09-16', 'Section "Eligibility, Registration and Formalisation", Eligible Applicants',
        'aged 18 years or above who work with their hands and tools in one of the 18 notified family-based traditional trades',
      ),
      exclusion: pib(
        'A person in government service and their family members are not eligible. Registration and benefits are limited to one member of a family.',
        PMV_2026, '16 SEP 2026 11:10AM', '2026-09-16', 'Section "Eligibility, Registration and Formalisation", Eligible Applicants',
        'A person in government service and their family members is not eligible.',
      ),
      priorLoan: pib(
        'Applicants should not have used loans under similar credit-based government self-employment schemes in the previous five years. Fully repaid MUDRA and PM SVANidhi borrowers are eligible.',
        PMV_2026, '16 SEP 2026 11:10AM', '2026-09-16', 'Section "Eligibility, Registration and Formalisation", Eligible Applicants',
        'Beneficiaries of MUDRA and PM SVANidhi who have fully repaid their loans are eligible under PM Vishwakarma',
      ),
      howToApply: pib(
        'Applications can be submitted through Common Service Centres only. Documents are shown at the CSC; this service does not collect them.',
        PMV_2026, '16 SEP 2026 11:10AM', '2026-09-16', 'Section "Registration"',
        'Applications can be submitted through Common Service Centres (CSCs) only.',
      ),
      verification: pib(
        'Three steps: verification at the Gram Panchayat or Urban Local Body, vetting by the District Implementation Committee, approval by the Screening Committee.',
        PMV_2026, '16 SEP 2026 11:10AM', '2026-09-16', 'Section "Three-tier Verification and Approval"',
        'Vetting and Recommendation: By the District Implementation Committee.',
      ),
      progress: pib(
        'As of 15 September 2026, more than 18.16 lakh artisans had received toolkits.',
        PMV_2026, '16 SEP 2026 11:10AM', '2026-09-16', 'Section "Progress under PM Vishwakarma"',
        'more than 18.16 lakh had received toolkits',
      ),
      helpline: undated(
        'The PM Vishwakarma contact page lists a toll-free helpline. Numbers were copied, not called.',
        PMV_CONTACT, 'Contact Us page, helpline block',
        'Toll Free Helpline Number Telephone : 18002677777 and 17923',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from two PIB releases and the portal contact page.' }],
  },
  {
    id: 'tn-sathiyavanimuthu-ammaiyar-free-sewing-machine',
    name: 'Tamil Nadu: Sathiyavanimuthu Ammaiyar Ninaivu Free Supply of Sewing Machine Scheme',
    kind: 'state_scheme',
    scheme: 'Free Supply of Sewing Machine Scheme',
    benefitType: 'in-kind',
    regions: ['tamil-nadu'],
    audiences: ['woman'],
    administeringBody: 'Social Welfare and Women Empowerment Department, Government of Tamil Nadu',
    geographicCoverage: 'Tamil Nadu',
    programme: { period: null, statusKnownOn: '2026-11-24', historical: false },
    application: {
      route: 'unconfirmed',
      selfRegistration: 'not_found',
      window: null,
      note: 'Applications window: not announced on the page read. The page does not give application steps, documents or a selection process, so none is stated. Ask the District Social Welfare Officer.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      benefit: page(
        'Free supply of a sewing machine to widows, deserted wives, women from economically weaker sections, differently abled men and women and socially affected women, to raise income through self-employment.',
        TN_SW, 'Last Updated On: 24-11-2026 01:11:20', 'Scheme description paragraph',
        'in order to enhance the income of widows, deserted wives, women from economically weaker sections',
      ),
      incomeLimit: page(
        'The annual family income should not exceed Rs.1,20,000.',
        TN_SW, 'Last Updated On: 24-11-2026 01:11:20', 'Scheme description paragraph, income sentence',
        'To avail benefit under this scheme, the annual income of the family should not exceed Rs.1,20,000.',
      ),
      implementer: page(
        'The page says the scheme is run by the Social Welfare and Nutritious Meal Programme Department.',
        TN_SW, 'Last Updated On: 24-11-2026 01:11:20', 'Scheme description paragraph',
        'Free supply of Sewing Machine Scheme is being implemented by the Social Welfare and Nutritious Meal Programme Department',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Tamil Nadu Social Welfare page.' }],
  },
  {
    id: 'tn-krishnagiri-backward-classes-sewing-machine-2018',
    name: 'Tamil Nadu (Krishnagiri district page): Backward Classes sewing machines (historical, 2018 page)',
    kind: 'district_page',
    scheme: 'Priceless Sewing Machines (Backward Classes and Minorities Welfare)',
    benefitType: 'in-kind',
    regions: ['tamil-nadu'],
    audiences: ['woman', 'tailor-artisan'],
    administeringBody: 'Backward Classes and Minorities Welfare Department (DBCW office, Krishnagiri)',
    geographicCoverage: 'Krishnagiri district, Tamil Nadu',
    programme: { period: null, statusKnownOn: '2018-06-21', historical: true },
    application: {
      route: 'office_submission',
      selfRegistration: 'not_found',
      window: null,
      note: 'The only dated source is a page last updated in 2018. Its income limit and rules may have changed. Applications window: not announced. Treat as historical.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      eligibility: page(
        'Backward Classes, Most Backward Classes and Denotified Communities, with knowledge of tailoring, aged 20 to 45.',
        TN_KRISHNAGIRI, 'Last Updated: 21.06.2018', 'Section "Eligibility Condition"',
        'the age limit is from 20 to 45 years',
      ),
      incomeLimit: page(
        'The annual income limit was Rs.72,000 on that page.',
        TN_KRISHNAGIRI, 'Last Updated: 21.06.2018', 'Section "Eligibility Condition"',
        'The annual income limit of the beneficiaries should be within Rs.72,000/-',
      ),
      exclusion: page(
        'A person who already got a sewing machine through the Social Welfare and Nutritious Meal Programme Department is not eligible.',
        TN_KRISHNAGIRI, 'Last Updated: 21.06.2018', 'Section "Eligibility Condition"',
        'are not eligible under this scheme',
      ),
      documents: page(
        'Copies of income, residence, community and tailoring certificates are submitted at the DBCW office, Krishnagiri. Show originals only at the office.',
        TN_KRISHNAGIRI, 'Last Updated: 21.06.2018', 'Section "Procedure to obtain the benefit/Service"',
        'income, residential, community and tailoring certificate Xerox copies in the DBCW Office, Krishnagiri',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Krishnagiri district page, marked historical.' }],
  },
  {
    id: 'ka-raichur-power-sewing-machine-2025-26',
    name: 'Karnataka (Raichur): power-operated sewing machines for rural women artisans, 2025-26',
    kind: 'district_notice',
    scheme: 'Power-operated sewing machine for rural women, Department of Industries and Commerce',
    benefitType: 'in-kind',
    regions: ['karnataka'],
    audiences: ['woman'],
    administeringBody: 'Department of Industries and Commerce, Government of Karnataka (Raichur district)',
    geographicCoverage: 'Rural areas of Raichur district, Karnataka',
    programme: { period: '2025-26', statusKnownOn: '2025-12-09', historical: false },
    application: {
      route: 'online_notice',
      selfRegistration: 'notice_link_not_opened',
      window: { opensOn: '2025-08-08', closesOn: '2025-09-08', noticeUrl: KA_RAICHUR },
      note: 'The online application window printed on the notice has closed. A PDO certificate format is attached to the notice; the attachment was not opened.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      benefit: page(
        'Power-operated sewing machines distributed free of charge to trained or professional women artisans in rural areas of Raichur district for 2025-26.',
        KA_RAICHUR, 'Last Updated: 09.12.2025', 'Notice table, Description',
        'distributed free of charge to Trained/professional women artisans in rural areas of Raichur district for the year 2025-26',
      ),
      window: page(
        'Start date 08/08/2025 and end date 08/09/2025 as printed on the notice (day/month/year).',
        KA_RAICHUR, 'Last Updated: 09.12.2025', 'Notice table, Start Date and End Date columns',
        '08/08/2025 08/09/2025',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Raichur district notice.' }],
  },
  {
    id: 'ka-kalaburagi-power-sewing-machine-2023-24',
    name: 'Karnataka (Kalaburagi): power-operated sewing machines for rural women, 2023-24 (historical)',
    kind: 'district_notice',
    scheme: 'Power-operated sewing machine for rural women, Department of Industries and Commerce',
    benefitType: 'in-kind',
    regions: ['karnataka'],
    audiences: ['woman'],
    administeringBody: 'Department of Industries and Commerce, Government of Karnataka (Kalaburagi district)',
    geographicCoverage: 'Rural areas of Kalaburagi district, Karnataka',
    programme: { period: '2023-24', statusKnownOn: '2023-09-01', historical: true },
    application: {
      route: 'online_notice',
      selfRegistration: 'notice_link_not_opened',
      window: { opensOn: '2023-09-01', closesOn: '2023-09-30', noticeUrl: KA_KALABURAGI },
      note: 'Historical 2023-24 notice; the window closed on 30 September 2023.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      benefit: page(
        'Free of charge to 550 sewing professional women artisans in rural areas of Kalaburagi district for 2023-24.',
        KA_KALABURAGI, 'Last Updated: 01.09.2023', 'Notice table, Description',
        'distributed free of charge to a total of 550 sewing professional women artisans in rural areas',
      ),
      window: page(
        'Start date 01/09/2023 and end date 30/09/2023 as printed on the notice (day/month/year).',
        KA_KALABURAGI, 'Last Updated: 01.09.2023', 'Notice table, Start Date and End Date columns',
        '01/09/2023 30/09/2023',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Kalaburagi district notice, marked historical.' }],
  },
  {
    id: 'ka-bangalore-rural-electric-sewing-machine-2026-27',
    name: 'Karnataka (Bangalore Rural): electrically operated sewing machines for rural women, 2026-27',
    kind: 'district_notice',
    scheme: 'Power-operated sewing machine for rural women',
    benefitType: 'in-kind',
    regions: ['karnataka'],
    audiences: ['woman'],
    administeringBody: 'Government of Karnataka (Bangalore Rural district); the notice does not name the department on its face',
    geographicCoverage: 'Women residing in Gram Panchayats of Bangalore Rural district, Karnataka',
    programme: { period: '2026-27', statusKnownOn: '2026-11-25', historical: false },
    application: {
      route: 'online_notice',
      selfRegistration: 'notice_link_not_opened',
      window: { opensOn: '2026-11-13', closesOn: '2026-11-30', noticeUrl: KA_BANGALORE_RURAL },
      note: 'The window printed on the notice, extended to 30 November 2026, has closed. A declaration form is attached; the attachment was not opened.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      benefit: page(
        'Applications were invited for 2026-27 from women residing within the jurisdiction of Gram Panchayats; women are to be provided with electrically operated sewing machines.',
        KA_BANGALORE_RURAL, 'Last Updated: 25.11.2026', 'Notice table, Description',
        'Applications are invited for the year 2026-27 from women residing within the jurisdiction of Gram Panchayats.',
      ),
      extension: page(
        'The notice says the application was extended up to 30/11/2026.',
        KA_BANGALORE_RURAL, 'Last Updated: 25.11.2026', 'Notice table, Description',
        'This Application has been extended upto 30/11/2026',
      ),
      window: page(
        'Start date 13/11/2026 and end date 30/11/2026 as printed on the notice (day/month/year).',
        KA_BANGALORE_RURAL, 'Last Updated: 25.11.2026', 'Notice table, Start Date and End Date columns',
        '13/11/2026 30/11/2026',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Bangalore Rural district notice.' }],
  },
  {
    id: 'ka-bidar-electric-sewing-machine-2026-27',
    name: 'Karnataka (Bidar): electric sewing machines under the Free Advanced Equipment Supply Scheme for Professional Artisans, 2026-27',
    kind: 'district_notice',
    scheme: 'Free Advanced Equipment Supply Scheme for Professional Artisans (Rural Industries)',
    benefitType: 'in-kind',
    regions: ['karnataka'],
    audiences: ['woman', 'tailor-artisan'],
    administeringBody: 'Deputy Director (RI), Rural Industries Department, Zilla Panchayat Bidar',
    geographicCoverage: 'Rural areas of Bidar district, Karnataka',
    programme: { period: '2026-27', statusKnownOn: '2026-12-03', historical: false },
    application: {
      route: 'online_notice',
      selfRegistration: 'notice_link_not_opened',
      window: { opensOn: '2026-09-16', closesOn: '2026-10-09', noticeUrl: KA_BIDAR },
      note: 'The window printed on the notice has closed. The linked government notification PDF was not opened, so conditions such as income or training are not stated.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      benefit: page(
        'Applications were invited online because free electric sewing machines are to be distributed to self-employed beneficiaries in rural Bidar district for 2026-27.',
        KA_BIDAR, 'Last Updated: 03.12.2026', 'Applications list, sewing machine entry',
        'Applications have been invited online as free electric sewing machines are to be distributed to beneficiaries who are self employed.',
      ),
      window: page(
        'Start date 16/09/2026 and end date 09/10/2026 as printed on the entry (day/month/year).',
        KA_BIDAR, 'Last Updated: 03.12.2026', 'Applications list, sewing machine entry, date columns',
        '📅 16/09/2026 📅 09/10/2026',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Bidar district applications page.' }],
  },
  {
    id: 'mh-jalna-zp-sewing-machine-sc-women-2024-25',
    name: 'Maharashtra (Zilla Parishad Jalna): sewing machine for Scheduled Caste sub-plan women, 2024-25 scheme',
    kind: 'district_notice',
    scheme: 'Scheme to provide various materials to women in rural areas (sewing machine)',
    benefitType: 'in-kind',
    regions: ['maharashtra'],
    audiences: ['sc-woman', 'woman'],
    administeringBody: 'Zilla Parishad Jalna, Maharashtra (applications at the taluka CDPO office)',
    geographicCoverage: 'Rural areas of Jalna district, Maharashtra',
    programme: { period: '2024-25', statusKnownOn: '2025-07-30', historical: false },
    application: {
      route: 'office_submission',
      selfRegistration: 'not_found',
      window: { opensOn: '2025-07-01', closesOn: '2025-07-30', noticeUrl: MH_JALNA },
      note: 'The window printed on the page has closed. The form is a PDF downloaded, filled and submitted at the taluka CDPO office.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      who: page(
        'Beneficiary: Scheduled Caste sub-plan women. Benefit: sewing machine (page text in Marathi).',
        MH_JALNA, 'Last Updated: 30.07.2025', 'Scheme page, Beneficiary and Benefits lines',
        'Beneficiary: अनुसूचित जाती उपयोजना (विघयो) महिला Benefits: शिलाई मशिन',
      ),
      howToApply: page(
        'Download the application form PDF, fill it and submit it at the concerned taluka CDPO office (translation of the Marathi text by the contributor).',
        MH_JALNA, 'Last Updated: 30.07.2025', 'Scheme page, "How To Apply"',
        'संबंधित तालुका सी डी पी ओ कार्यालयात भरून जमा करावी',
      ),
      window: page(
        'Dates 01/07/2025 to 30/07/2025 as printed on the page (day/month/year).',
        MH_JALNA, 'Last Updated: 30.07.2025', 'Scheme page, date line',
        'Date : 01/07/2025 - 30/07/2025',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Zilla Parishad Jalna scheme page.' }],
  },
  {
    id: 'hr-hbocww-sewing-machine-women-workers',
    name: 'Haryana: sewing machine assistance for registered women workers of the Building and Other Construction Workers Welfare Board',
    kind: 'state_scheme',
    scheme: 'Sewing Machine Scheme, Section 22(1)(h), HBOCWW Board',
    benefitType: 'grant',
    regions: ['haryana'],
    audiences: ['construction-worker', 'woman'],
    administeringBody: 'Labour Department, Haryana (Haryana Building and Other Construction Workers Welfare Board)',
    geographicCoverage: 'Haryana',
    programme: { period: null, statusKnownOn: null, historical: false },
    application: {
      route: 'online_service_listed',
      selfRegistration: 'service_page_lists_apply_not_opened',
      window: null,
      note: 'The SARAL Haryana service page lists an "Apply For Service" action and says registration is needed to avail the service. The form was not opened. Applications window: not announced.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      membership: undated(
        'A registered woman worker needs one year of regular membership (page text in Hindi).',
        HR_BOCW, 'Scheme page, conditions, point 1',
        'पंजीकृत महिला कामगार की एक वर्ष की नियमित सदस्यता आवश्यक है।',
      ),
      frequency: undated(
        'The benefit is available only once during the membership period.',
        HR_BOCW, 'Scheme page, conditions, point 3',
        'यह सुविधा कार्यकाल में केवल एक बार उपल्ब्ध है।',
      ),
      amount: undated(
        'The page lists the benefit as Rs.4500. It does not say whether it is paid before or after purchase, so treat the form of payment as unknown.',
        HR_BOCW, 'Scheme page, Benefits field',
        'Benefits / लाभ Rs.4500',
      ),
      boardSupply: undated(
        'The note says the Board may itself provide the sewing machine.',
        HR_BOCW, 'Scheme page, note below the conditions',
        'नोटः-बोर्ड सिलाई मशीन मुहैया करा सकता है।',
      ),
      undertaking: undated(
        'A purchase undertaking stating price, trade mark, source and date is required; an undertaking form is linked on the scheme page.',
        HR_BOCW, 'Scheme page, conditions, point 2',
        'कीमत, टेड्र मार्क, स्रोत तथा तिथि बताते हुए सिलाई मशीन की खरीद के लिए वचन',
      ),
      route: undated(
        'SARAL Haryana lists the service "Sewing Machine Scheme for registered Women workers of HBOCWW Board" under the Labour Department, and says the applicant must register.',
        HR_SARAL, 'Service description page, title and registration line',
        'Sewing Machine Scheme for registered Women workers of HBOCWW Board',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Haryana Labour scheme page and SARAL service page.' }],
  },
];

/** Notes that are research findings, not source facts. They carry no quote and are labelled as such. */
export const RESEARCH_NOTES = Object.freeze([
  {
    id: 'no-pib-free-silai-fact-check-found',
    kind: 'research_note',
    text: 'No PIB fact-check about a "free silai machine" claim was found, and no official page read lists a national free sewing machine scheme apart from the PM Vishwakarma tailor trade. Treat forwarded "free silai machine yojana" messages as unverified.',
    basis: 'Contributor search of PIB, All India Radio and Ministry pages on 2026-12-07. Absence of a result is not proof; a maintainer should re-check.',
  },
  {
    id: 'related-pm-vishwakarma-toolkit',
    kind: 'cross_reference',
    text: 'The general PM Vishwakarma toolkit record is already in the #2439 asset-benefit directory (id pm-vishwakarma-toolkit). This directory adds the tailor-specific facts only.',
    relatedRecordId: 'pm-vishwakarma-toolkit',
  },
]);

/** Sources the issue asked about that could not be read or found, so nothing is stated about them. */
export const NOT_READ = Object.freeze([
  'Tamil Nadu Adi Dravidar and Tribal Welfare sewing machine and ironing box scheme (host unreachable).',
  'Gujarat Social Justice and Empowerment sewing classes and Rs 6,000 machine assistance (host unreachable).',
  'Haryana Scheduled Castes and Backward Classes tailoring course with a free machine (host unreachable).',
  'Rajasthan, Bihar and Delhi: no official sewing machine scheme page was found; nothing is stated for them.',
  'Haryana Labour Welfare Board sewing machine item for factory workers (listed in the right-to-service table, not read in detail).',
  'The attached PDFs on the Karnataka and Maharashtra notices.',
]);
