/**
 * @file issue2466DocumentChecklistData.js
 * @description Document catalogue and scheme-to-documents mapping for the reusable checklist generator (#2466).
 *
 * The catalogue only names kinds of document and groups them. It states no issuing authority, no validity period and no rule:
 * those exist only in a scheme requirement, where the official page or guideline printed them, and each such statement carries
 * its own locator and quote. A document is listed under a scheme only because that scheme's official text lists it.
 *
 * Sources were read on 2026-12-07. Quote basis: `verbatim_pdf_text` means text extracted from the official PDF by a text
 * extractor; `verbatim_per_page_reader` means the wording was returned as a quotation by the page-reading tool, not copied from a
 * browser; `paraphrase_per_page_reader` means the tool gave a paraphrase, so the wording is not a verbatim quote. A maintainer
 * should spot-check the linked pages. `publishedOn: null` always comes with a `publishedBasis` that says why; nothing is guessed.
 *
 * The kinds of document the issue names (identity, domicile, income, caste, disability, marksheets, bank, land, institution)
 * are all catalogued, but no covered source lists a land record, so none is mapped; the generator says so instead of leaving a gap.
 */

export const CHECKLIST_DATA_VERSION = 1;
export const CHECKLIST_DATA_VERIFIED_ON = '2026-12-07';

export const DOCUMENT_CATEGORIES = Object.freeze([
  { id: 'identity', label: 'Identity and age' },
  { id: 'domicile', label: 'Residence / domicile' },
  { id: 'income', label: 'Income and poverty status' },
  { id: 'caste', label: 'Caste / community' },
  { id: 'disability', label: 'Disability' },
  { id: 'education', label: 'Marksheets and education' },
  { id: 'bank', label: 'Bank' },
  { id: 'land', label: 'Land records' },
  { id: 'institution', label: 'School / college records' },
  { id: 'forms_and_other', label: 'Forms, photos and other' },
]);

export const DOCUMENT_CATALOGUE = Object.freeze([
  { id: 'aadhaar-card', name: 'Aadhaar card', category: 'identity' },
  { id: 'photo-id', name: 'Photo ID of the applicant', category: 'identity' },
  { id: 'parent-photo-id', name: 'Photo ID of the parent or guardian', category: 'identity' },
  { id: 'birth-certificate', name: 'Birth certificate', category: 'identity' },
  { id: 'residence-certificate', name: 'Residence certificate', category: 'domicile' },
  { id: 'local-residence-proof', name: 'Proof of local residence', category: 'domicile' },
  { id: 'income-proof', name: 'Income proof', category: 'income' },
  { id: 'bpl-certificate', name: 'Below-poverty-line certificate', category: 'income' },
  { id: 'caste-certificate', name: 'Caste certificate', category: 'caste' },
  { id: 'disability-certificate', name: 'Disability certificate', category: 'disability' },
  { id: 'ssc-marksheet', name: 'Class X (SSC) marksheet or certificate', category: 'education' },
  { id: 'bank-passbook', name: 'Bank passbook copy', category: 'bank' },
  { id: 'land-record', name: 'Land record', category: 'land' },
  { id: 'bonafide-certificate', name: 'Bonafide certificate from the school or institution', category: 'institution' },
  { id: 'application-form', name: 'Completed application form', category: 'forms_and_other' },
  { id: 'parent-consent-form', name: 'Parent or guardian consent form', category: 'forms_and_other' },
  { id: 'passport-photo', name: 'Passport-size photograph', category: 'forms_and_other' },
  { id: 'toilet-use-certificate', name: 'Household toilet use certificate', category: 'forms_and_other' },
  { id: 'gram-sabha-resolution', name: 'Gram sabha resolution', category: 'forms_and_other' },
]);

const ADIP_URL = 'https://adip.depwd.gov.in/files/ADIP_English.pdf';
const AP_URL = 'https://apdascac.ap.gov.in/Schemes/laptops/';
const GOA_URL = 'https://infotech.goa.gov.in/offerings/other-services/laptop-scheme-for-sc-st';
const DHARASHIV_URL = 'https://zpdharashiv.maharashtra.gov.in/en/scheme/bicycles-for-rural-girl-students-studying-from-5th-to-12th-grade/';
const PALGHAR_URL = 'https://www.zppalghar.gov.in/en/providing-two-wheeler-cycles-to-school-going-girls/';

const V = '2026-12-07';
const PDF = 'verbatim_pdf_text';
const READER = 'verbatim_per_page_reader';
const PARA = 'paraphrase_per_page_reader';

const req = (documentId, necessity, quote, locator, quoteBasis, extra = {}) => ({
  documentId,
  necessity,
  conditionKey: null,
  conditionText: null,
  issuer: null,
  issuerLocator: null,
  issuerQuote: null,
  issuerQuoteBasis: null,
  quote,
  locator,
  quoteBasis,
  ...extra,
});

export const SCHEME_RECORDS = [
  {
    id: 'adip-aids-appliances-2024',
    name: 'ADIP Scheme: assistance for purchase/fitting of aids and appliances',
    implementingBody: 'Department of Empowerment of Persons with Disabilities (Divyangjan), Ministry of Social Justice & Empowerment',
    benefitType: 'assistive aids and appliances (benefit value is in the source; not restated here)',
    academicYear: null,
    validThrough: '2026-03-31',
    validThroughFact: {
      locator: 'Office Memorandum dated 02.04.2024, "Subject" line, p.1',
      quote: 'from 01.04.2022 to 31.03.2026',
      quoteBasis: PDF,
    },
    sourceUrl: ADIP_URL,
    sourceTitle: 'Revised ADIP Scheme guidelines (Office Memorandum No. 4-2(12)/2020-DD-I)',
    publishedOn: '2024-04-02',
    publishedBasis: 'Date printed on the Office Memorandum (02.04.2024); revised scheme applies from 1 April 2024.',
    lastVerifiedOn: V,
    targetGroup: {
      value: 'Indian citizens of any age with a UDID card (or enrolment number) and a disability certificate of at least 40% disability.',
      locator: 'Para 6.0 Eligibility of the Beneficiaries, items i-ii, p.3',
      quote: 'Holding a UDID card issued by the Ministry or enrollment number of UDID card alongwith Disability Certificate with atleast 40% disability.',
      quoteBasis: PDF,
    },
    applicationRoute: null,
    conditions: {},
    requirements: [
      req('disability-certificate', 'mandatory',
        'Holding a UDID card issued by the Ministry or enrollment number of UDID card alongwith Disability Certificate with atleast 40% disability.',
        'Para 6.0 Eligibility, item ii, p.3', PDF,
        {
          issuer: 'the prescribed Medical Authority (as per the RPwD Act)',
          issuerLocator: 'Para 6.0, Note (c), p.4',
          issuerQuote: 'As per provision of the RPwD Act, Disability Certificate will be issued by the prescribed Medical Authority.',
          issuerQuoteBasis: PDF,
        }),
      req('aadhaar-card', 'mandatory',
        'Aadhaar number or enrollment Id of Aadhaar Card alongwith other documents as specified by the Department vide notification issued u/s 7 of Aadhaar Act, 2016 is required.',
        'Para 6.0 Eligibility, item iii, p.3-4', PDF),
      req('income-proof', 'mandatory',
        'Income certificate from Revenue Agencies / BPL Card / MGNREGA Card / Disability Pension Card / Certificate by M.P./MLA/Councilor/Gram Pradhan failing which Notarized Affidavit C/o Implementing Agencies may be accepted',
        'Para 6.0, Note (a), p.4', PDF,
        {
          issuer: 'Revenue Agencies, or a BPL Card, MGNREGA Card, Disability Pension Card, or a certificate by an M.P./MLA/Councilor/Gram Pradhan; failing these a notarized affidavit may be accepted',
          issuerLocator: 'Para 6.0, Note (a), p.4',
          issuerQuote: 'Income certificate from Revenue Agencies / BPL Card / MGNREGA Card / Disability Pension Card / Certificate by M.P./MLA/Councilor/Gram Pradhan failing which Notarized Affidavit C/o Implementing Agencies may be accepted',
          issuerQuoteBasis: PDF,
        }),
    ],
    notes: ['The application route was not read for this record, so none is shown.', 'The guidelines run to 31.03.2026 and the date has passed, so the scheme period is shown as ended until a later notification is added.'],
  },
  {
    id: 'ap-apdascac-laptops',
    name: 'Andhra Pradesh: sanction of laptops to students with disabilities (APDASCAC)',
    implementingBody: 'Andhra Pradesh Differently Abled & Senior Citizens Assistance Corporation (APDASCAC)',
    benefitType: 'laptop',
    academicYear: null,
    validThrough: null,
    validThroughFact: null,
    sourceUrl: AP_URL,
    sourceTitle: 'SANCTION OF LAPTOPS (APDASCAC scheme page)',
    publishedOn: null,
    publishedBasis: 'No date is printed on the page.',
    lastVerifiedOn: V,
    targetGroup: {
      value: 'Bonafide students in graduation and above courses, or diploma in ITI/Polytechnic, studying regularly; family income not more than Rs 3.00 lakh; 40% and above disability.',
      locator: 'Page section "Eligibility"',
      quote: 'Bonafide students studying Graduation and above courses And Diploma in ITI/Polytechnic regularly.',
      quoteBasis: READER,
    },
    applicationRoute: null,
    conditions: {
      'sc-st-bc-applicant': 'Applicant belongs to SC, ST or BC',
    },
    requirements: [
      req('disability-certificate', 'mandatory', 'Disability Certificate', 'Page section "Documents required"', READER),
      req('aadhaar-card', 'mandatory', 'Aadhaar Card', 'Page section "Documents required"', READER),
      req('ssc-marksheet', 'mandatory', 'SSC Certificate', 'Page section "Documents required"', READER),
      req('caste-certificate', 'conditional', 'Caste Certificate in case of SC/ST/BC', 'Page section "Documents required"', READER,
        { conditionKey: 'sc-st-bc-applicant', conditionText: 'in case of SC/ST/BC' }),
      req('passport-photo', 'mandatory', 'Passport size photo', 'Page section "Documents required"', READER),
      req('income-proof', 'mandatory', 'Latest Income Certificate/ BPL Ration Card', 'Page section "Documents required"', READER),
      req('bonafide-certificate', 'mandatory', 'Bonafide Certificate from the institution', 'Page section "Documents required"', READER,
        {
          issuer: 'the institution',
          issuerLocator: 'Page section "Documents required"',
          issuerQuote: 'Bonafide Certificate from the institution',
          issuerQuoteBasis: READER,
        }),
    ],
    notes: ['The page prints no application route, date or academic year in the text that was read, so none is shown.'],
  },
  {
    id: 'goa-sc-st-class-x-laptop-2025-26',
    name: 'Goa: free laptops for top SC/ST Class X students, academic year 2025-26',
    implementingBody: 'Department of Information Technology, Government of Goa, with Info Tech Corporation of Goa Limited (ITG)',
    benefitType: 'laptop',
    academicYear: '2025-26',
    validThrough: null,
    validThroughFact: null,
    sourceUrl: GOA_URL,
    sourceTitle: 'Laptop Scheme for SC/ST (Info Tech Corporation of Goa)',
    publishedOn: null,
    publishedBasis: 'No publication date is printed. The page footer shows a site-wide "Last Updated" date that is not specific to this scheme and is not used.',
    lastVerifiedOn: V,
    targetGroup: {
      value: 'Top SC/ST Class X students of each taluka who passed the Goa Board Class X exam in the first attempt with at least 70% aggregate, and who were born in Goa or have a parent born in Goa.',
      locator: 'Page section "Eligibility criteria"',
      quote: 'The student has to score at least 70 per cent (aggregate) in class X examination of Goa Board',
      quoteBasis: READER,
    },
    applicationRoute: {
      value: 'Apply by filling the prescribed online application form with the documents uploaded. The start and last dates are announced by ITG each year and are not printed on the page.',
      locator: 'Page section on dates and application',
      quote: 'Start and last date for applying for the scheme will be announced by ITG every year.',
      quoteBasis: READER,
    },
    conditions: {},
    requirements: [
      req('passport-photo', 'mandatory', 'Applicant Passport Size Photograph', 'Page section "Documents to submit", item 1', READER),
      req('photo-id', 'mandatory', 'Photo ID proof of applicant (Aadhaar card or school ID card)', 'Page section "Documents to submit", item 2', READER),
      req('ssc-marksheet', 'mandatory',
        'SSC Mark Sheet issued by the Goa Board of Secondary and Higher Secondary Education for Academic Year 2025-26',
        'Page section "Documents to submit", item 3', READER,
        {
          issuer: 'Goa Board of Secondary and Higher Secondary Education',
          issuerLocator: 'Page section "Documents to submit", item 3',
          issuerQuote: 'SSC Mark Sheet issued by the Goa Board of Secondary and Higher Secondary Education for Academic Year 2025-26',
          issuerQuoteBasis: READER,
        }),
      req('caste-certificate', 'mandatory', 'Caste Certificate (attested copy)', 'Page section "Documents to submit", item 4', PARA,
        {
          issuer: 'a competent Government of Goa authority',
          issuerLocator: 'Page section "Documents to submit", item 4',
          issuerQuote: 'competent Government of Goa authority',
          issuerQuoteBasis: PARA,
        }),
      req('birth-certificate', 'mandatory', 'Birth Certificate of the applicant or either parent', 'Page section "Documents to submit", item 5', PARA,
        {
          issuer: 'a competent Government of Goa authority',
          issuerLocator: 'Page section "Documents to submit", item 5',
          issuerQuote: 'competent Government of Goa authority',
          issuerQuoteBasis: PARA,
        }),
      req('parent-photo-id', 'mandatory', 'Parent/Guardian photo ID showing a signature, such as PAN card, passport or driving licence', 'Page section "Documents to submit", item 6', PARA),
      req('parent-consent-form', 'mandatory', 'Consent of Parent in the prescribed format only.', 'Page section "Documents to submit", item 7', READER),
    ],
    notes: ['Dates for this academic year are not printed, and the academic year is shown as ended by the rule documented in the service.'],
  },
  {
    id: 'zp-dharashiv-girls-bicycle-2023-24',
    name: 'Zilla Parishad Dharashiv (Maharashtra): bicycles for rural girl students, classes 5-12, 2023-24',
    implementingBody: 'Zilla Parishad Dharashiv, Women and Child Welfare (Z.P. Cess scheme)',
    benefitType: 'bicycle',
    academicYear: '2023-24',
    validThrough: '2025-03-25',
    validThroughFact: {
      locator: 'Page header date range',
      quote: '01/04/2024 to 25/03/2025',
      quoteBasis: READER,
    },
    sourceUrl: DHARASHIV_URL,
    sourceTitle: 'Bicycles for rural girl students studying from 5th to 12th grade (ZP Dharashiv)',
    publishedOn: '2025-01-25',
    publishedBasis: 'Page prints "Last Updated: 25.01.2025". This is the page update date, not the scheme notification date.',
    lastVerifiedOn: V,
    targetGroup: {
      value: 'Girl students of classes 5 to 12 who must travel at least 1 km from home to school; family income not above Rs 1,20,000 a year (as printed for 2023-24).',
      locator: 'Page section "Eligibility"',
      quote: 'Girl students studying from 5th to 12th grade.',
      quoteBasis: READER,
    },
    applicationRoute: {
      value: 'Submit to the project area where the beneficiary lives; the page says to contact the CDPO offices.',
      locator: 'Page section "Documents required", last item, and "Application"',
      quote: 'Applications for this scheme should be submitted to the respective project area where the beneficiary resides.',
      quoteBasis: READER,
    },
    conditions: {
      'below-poverty-line-family': 'The family is listed below the poverty line',
      'disabled-applicant': 'The applicant is disabled',
    },
    requirements: [
      req('bonafide-certificate', 'mandatory', 'A bonafide certificate from the school where the student is currently enrolled for the academic year 2023-2024.', 'Page section "Documents required", item 1', READER,
        {
          issuer: 'the school where the student is enrolled',
          issuerLocator: 'Page section "Documents required", item 1',
          issuerQuote: 'from the school where the student is currently enrolled',
          issuerQuoteBasis: READER,
        }),
      req('bpl-certificate', 'conditional', 'If the family is listed below the poverty line, a certificate from the Gram Sevak regarding the same.', 'Page section "Documents required", item 2', READER,
        {
          conditionKey: 'below-poverty-line-family',
          conditionText: 'if the family is listed below the poverty line',
          issuer: 'the Gram Sevak',
          issuerLocator: 'Page section "Documents required", item 2',
          issuerQuote: 'a certificate from the Gram Sevak regarding the same',
          issuerQuoteBasis: READER,
        }),
      req('aadhaar-card', 'mandatory', 'A photocopy of the applicant’s Aadhaar card.', 'Page section "Documents required", item 3', READER),
      req('bank-passbook', 'mandatory', 'A photocopy of the applicant’s bank passbook.', 'Page section "Documents required", item 4', READER),
      req('residence-certificate', 'mandatory', 'A residence certificate issued by the Gram Sevak or a self-declaration.', 'Page section "Documents required", item 5', READER,
        {
          issuer: 'the Gram Sevak (or a self-declaration)',
          issuerLocator: 'Page section "Documents required", item 5',
          issuerQuote: 'A residence certificate issued by the Gram Sevak or a self-declaration.',
          issuerQuoteBasis: READER,
        }),
      req('toilet-use-certificate', 'mandatory', 'A certificate from the Gram Sevak stating the family uses the household toilet regularly.', 'Page section "Documents required", item 6', READER,
        {
          issuer: 'the Gram Sevak',
          issuerLocator: 'Page section "Documents required", item 6',
          issuerQuote: 'A certificate from the Gram Sevak',
          issuerQuoteBasis: READER,
        }),
      req('income-proof', 'mandatory', 'Income certificate indicating the total family income does not exceed ₹1,20,000 annually for 2023-2024.', 'Page section "Documents required", item 7', READER),
      req('disability-certificate', 'conditional', 'If the applicant is disabled, a certificate from a competent authority must be submitted.', 'Page section "Documents required", item 8', READER,
        {
          conditionKey: 'disabled-applicant',
          conditionText: 'if the applicant is disabled',
          issuer: 'a competent authority (the page does not name one)',
          issuerLocator: 'Page section "Documents required", item 8',
          issuerQuote: 'a certificate from a competent authority',
          issuerQuoteBasis: READER,
        }),
    ],
    notes: ['The page does not say who issues the income certificate, so no issuer is shown for it.'],
  },
  {
    id: 'zp-palghar-girls-cycle',
    name: 'Zilla Parishad Palghar (Maharashtra): two-wheeler cycles for school-going girls',
    implementingBody: 'Women and Child Development Department, Zilla Parishad Palghar',
    benefitType: 'cycle',
    academicYear: null,
    validThrough: null,
    validThroughFact: null,
    sourceUrl: PALGHAR_URL,
    sourceTitle: 'Providing two wheeler cycles to school going girls (ZP Palghar)',
    publishedOn: '2025-06-05',
    publishedBasis: 'Page prints "Last Updated: 05.06.2025". This is the page update date, not the scheme notification date.',
    lastVerifiedOn: V,
    targetGroup: {
      value: 'Girls in 5th to 12th standard; preference to girls from rural and remote areas whose home is at least 2 km from school.',
      locator: 'Page section "Eligibility"',
      quote: 'Preference will be given to girls from rural and remote areas',
      quoteBasis: READER,
    },
    applicationRoute: null,
    conditions: {
      'tribal-area': 'The applicant lives in a tribal area',
    },
    requirements: [
      req('application-form', 'mandatory', 'Completed application form', 'Page section "Documents required"', READER),
      req('aadhaar-card', 'mandatory', 'Aadhaar card', 'Page section "Documents required"', READER),
      req('local-residence-proof', 'mandatory', 'proof of local resident (eg ration card)', 'Page section "Documents required"', READER),
      req('income-proof', 'mandatory', 'poverty line number and certificate or income certificate of Tehsildar', 'Page section "Documents required"', READER,
        {
          issuer: 'the Tehsildar (for the income certificate)',
          issuerLocator: 'Page section "Documents required"',
          issuerQuote: 'income certificate of Tehsildar',
          issuerQuoteBasis: READER,
        }),
      req('gram-sabha-resolution', 'conditional', 'copy of gram sabha resolution if in tribal area', 'Page section "Documents required"', READER,
        { conditionKey: 'tribal-area', conditionText: 'if in tribal area' }),
      req('bank-passbook', 'mandatory', 'copy of back account passbook', 'Page section "Documents required" (spelling "back" as printed)', READER),
    ],
    notes: ['The page prints no application route, academic year or dates in the text that was read, so none is shown.'],
  },
];
