/**
 * @file issue2465AssetEligibilityData.js
 * @description Source-grounded rule records for a non-binding eligibility questionnaire over physical-asset welfare schemes (#2465).
 *
 * Every rule and fact carries { sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }. The quote is a short
 * verbatim extract that was read from the official document named in sourceUrl on 2026-12-07; the locator says where in that
 * document it sits. `publishedOn: null` means the document prints no publication date, and `publishedBasis` says what that
 * judgement rests on; it is never guessed. Anything not read from an official document is absent, not invented.
 * Records are `pending_review`: a maintainer must approve them before they are shown as verified guidance.
 *
 * Questions are a closed list of coarse, non-identifying answers. Each one exists only because at least one official rule below
 * uses it. Student status and category group are deliberately NOT asked: none of the five schemes' official rules read here
 * depends on them, so asking would collect data the rules do not need.
 */

export const VERIFIED_ON = '2026-12-07';

const YNU = ['yes', 'no', 'unsure'];

export const STATES = Object.freeze([
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
]);

/** Closed question list. `options` is the whole set of accepted answers; anything else is rejected. */
export const QUESTIONS = Object.freeze({
  state: { prompt: 'Which State or Union Territory do you live in? (optional)', options: STATES, optional: true },
  incomeBand: {
    prompt: 'Monthly income from all sources (the parent or guardian\'s income if the person is a dependant): which band?',
    options: ['upto_22500', 'from_22501_to_30000', 'above_30000', 'unsure'],
  },
  disability40Documented: { prompt: 'Is there a UDID card (or enrolment number) with a disability certificate of at least 40%?', options: YNU },
  sameAidInLast3Years: { prompt: 'Has the person received assistance for the same purpose from any source in the last 3 years?', options: YNU },
  adultWoman: { prompt: 'Is the applicant a woman aged 18 or more?', options: YNU },
  noOtherLpgInHousehold: { prompt: 'Is there no other LPG connection from any oil marketing company in the household?', options: YNU },
  poorHouseholdDeclaration: { prompt: 'Can the household submit the deprivation declaration in the prescribed format?', options: YNU },
  inListedTradeSelfEmployed: { prompt: 'Is the person a self-employed artisan or craftsperson in one of the 18 listed traditional trades?', options: YNU },
  age18OrMore: { prompt: 'Is the person aged 18 or more?', options: YNU },
  noSimilarLoanPast5Years: { prompt: 'Has the person NOT taken a loan under a similar credit-based central or State scheme (for example PMEGP, PM SVANidhi, Mudra) in the past 5 years?', options: YNU },
  noGovernmentServiceInFamily: { prompt: 'Is neither the person nor any family member in government service?', options: YNU },
  residentialElectricityConnection: { prompt: 'Is the household a consumer tagged to a residential power connection of the local DISCOM?', options: YNU },
  solarPumpForIrrigation: { prompt: 'Is the solar pump meant for irrigation?', options: YNU },
  landHasNoGridConnectedPump: { prompt: 'Is there no grid-connected agriculture pump on the land?', options: YNU },
});

const prov = (sourceUrl, publishedOn, publishedBasis, locator, quote) => ({
  sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: VERIFIED_ON,
});

const ADIP_URL = 'https://adip.depwd.gov.in/files/ADIP_English.pdf';
const ADIP_PUB = ['2024-04-02', 'Printed date of the Office Memorandum (02.04.2024) that circulates the scheme revision applicable from 1 April 2024.'];
const PMUY_URL = 'https://pmuy.gov.in/ujjwala2.html';
const PMUY_PUB = [null, 'The page prints no publication or update date. The only date is a footer copyright notice (2021), which is not a publication date.'];
const PMV_URL = 'https://pmvishwakarma.gov.in/';
const PMV_PUB = [null, 'The page prints no publication or update date. The only date is a footer copyright notice (2026), which is not a publication date.'];
const SG_URL = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2024/aug/doc202487368301.pdf';
const SG_PUB = [null, 'The document text prints no date. The PDF file metadata shows creation on 7 August 2024; that is file metadata, not a printed publication date.'];

export const ASSET_SCHEME_RECORDS = [
  {
    id: 'adip-aids-appliances',
    name: 'ADIP: aids and appliances for persons with disabilities',
    assetType: 'assistive device (aid or appliance)',
    implementingBody: 'Department of Empowerment of Persons with Disabilities (Divyangjan), Ministry of Social Justice and Empowerment',
    financialYear: 'applicable w.e.f. 1 April 2024',
    validThrough: '2026-03-31',
    periodNote: 'The Office Memorandum dated 02.04.2024 revises the scheme for the 15th Finance Commission period, 01.04.2022 to 31.03.2026. No later extension was read, so after 31 March 2026 the scheme is shown as period ended, not current.',
    sourceUrl: ADIP_URL,
    reviewStatus: 'pending_review',
    version: 1,
    rules: [
      {
        id: 'adip-disability-40', questionId: 'disability40Documented', meets: ['yes'], fails: ['no'],
        plain: 'Needs a UDID card or enrolment number with a disability certificate of at least 40%.',
        ...prov(ADIP_URL, ...ADIP_PUB, 'Section 6.0 Eligibility of the beneficiaries, item ii (page 3)',
          'Holding a UDID card issued by the Ministry or enrollment number of UDID card alongwith Disability Certificate with atleast 40% disability.'),
      },
      {
        id: 'adip-income', questionId: 'incomeBand', meets: ['upto_22500', 'from_22501_to_30000'], fails: ['above_30000'],
        plain: 'Monthly income from all sources must not exceed Rs 30,000 (parent or guardian income for dependants).',
        ...prov(ADIP_URL, ...ADIP_PUB, 'Section 6.0 Eligibility of the beneficiaries, items iv and v (page 4)',
          'Having monthly income from all sources not exceeding Rs.30,000/- per month.'),
        answerNotes: {
          upto_22500: { text: 'The scheme text gives "Full cost of aid/appliance" for income up to Rs 22,500 per month.', ...prov(ADIP_URL, ...ADIP_PUB, 'Section 7.01 table (page 6)', 'Upto Rs. 22,500/- per month i. Full cost of aid/appliance') },
          from_22501_to_30000: { text: 'The scheme text gives "50% of the cost of aid/appliance" for income from Rs 22,501 to Rs 30,000 per month.', ...prov(ADIP_URL, ...ADIP_PUB, 'Section 7.01 table (page 6)', 'Rs.22,501/- to Rs. 30,000/- ii. 50% of the cost of') },
        },
      },
      {
        id: 'adip-no-repeat', questionId: 'sameAidInLast3Years', meets: ['no'], fails: ['yes'],
        plain: 'The person must not have received assistance for the same purpose from any source in the last 3 years (1 year for children under 12).',
        ...prov(ADIP_URL, ...ADIP_PUB, 'Section 6.0 Eligibility of the beneficiaries, item vi (page 4)',
          'Not having received assistance during the last 3 years for the same purpose from any source.'),
      },
    ],
    facts: [
      {
        field: 'documentsNamedByScheme',
        value: 'The scheme text also lists an Aadhaar number or enrolment ID with other documents. This tool never asks for Aadhaar or any document; share these only with the implementing agency.',
        ...prov(ADIP_URL, ...ADIP_PUB, 'Section 6.0 Eligibility of the beneficiaries, item iii (page 4)', 'Aadhaar number or enrollment Id of Aadhaar Card'),
      },
    ],
    application: { route: 'Through the implementing agencies named in the scheme (for example ALIMCO, National Institutes, CRCs, DDRCs). The exact online or camp route was not read, so none is stated.', routeKnown: false },
  },
  {
    id: 'pmuy-lpg-connection',
    name: 'PM Ujjwala Yojana: new LPG connection',
    assetType: 'LPG connection',
    implementingBody: 'Ministry of Petroleum and Natural Gas, through oil marketing companies (IOCL, BPCL, HPCL)',
    financialYear: null,
    validThrough: null,
    periodNote: 'The page states no scheme period or application window. Whether new connections are being accepted now is not verified.',
    sourceUrl: PMUY_URL,
    reviewStatus: 'pending_review',
    version: 1,
    rules: [
      {
        id: 'pmuy-adult-woman', questionId: 'adultWoman', meets: ['yes'], fails: ['no'],
        plain: 'The applicant must be a woman aged 18 or more.',
        ...prov(PMUY_URL, ...PMUY_PUB, 'Section "Eligibility criteria to avail connection under PMUY Connection", first bullet',
          'The applicant must be a woman who has attained 18 years of age.'),
      },
      {
        id: 'pmuy-no-other-lpg', questionId: 'noOtherLpgInHousehold', meets: ['yes'], fails: ['no'],
        plain: 'There must be no other LPG connection from any oil marketing company in the household.',
        ...prov(PMUY_URL, ...PMUY_PUB, 'Section "Eligibility criteria to avail connection under PMUY Connection", second bullet',
          'There should be no other LPG connection from any Oil Marketing Company (OMC) within the same household.'),
      },
      {
        id: 'pmuy-deprivation', questionId: 'poorHouseholdDeclaration', meets: ['yes'], fails: ['no'],
        plain: 'The adult woman must belong to a poor household, shown by a deprivation declaration in the prescribed format. The page gives no income figure.',
        ...prov(PMUY_URL, ...PMUY_PUB, 'Section "Eligibility criteria to avail connection under PMUY Connection", third bullet',
          'The adult woman must belong to a poor household based on submission of a deprivation declaration'),
      },
    ],
    facts: [
      {
        field: 'howToApply',
        value: 'Apply to any distributor of choice, either at the distributor or by a request through the online portal.',
        ...prov(PMUY_URL, ...PMUY_PUB, 'Paragraph after the "Documents required" list',
          'Applicants may apply to any distributor of her choice either by submitting application at the distributor or by submitting a request through Online Portal'),
      },
      {
        field: 'documentsNamedByScheme',
        value: 'The page lists a KYC form, identity proof, ration card, Aadhaar copies, bank account details and a deprivation declaration. This tool never asks for any of these.',
        ...prov(PMUY_URL, ...PMUY_PUB, 'Section "Documents required"', 'Bank Account details (Passbook copy/Cancelled cheque)'),
      },
    ],
    application: { route: 'Distributor or online portal, as the page states. A direct form link is not given here because it was not confirmed as currently open.', routeKnown: true },
  },
  {
    id: 'pm-vishwakarma-toolkit',
    name: 'PM Vishwakarma: toolkit incentive for traditional artisans',
    assetType: 'toolkit (grant for tools)',
    implementingBody: 'Ministry of Micro, Small and Medium Enterprises (the page names MoMSME in its credit-support terms)',
    financialYear: null,
    validThrough: null,
    periodNote: 'The page states no scheme period or registration window. Whether registration is open now is not verified.',
    sourceUrl: PMV_URL,
    reviewStatus: 'pending_review',
    version: 1,
    rules: [
      {
        id: 'pmv-trade', questionId: 'inListedTradeSelfEmployed', meets: ['yes'], fails: ['no'],
        plain: 'The person must be a self-employed artisan or craftsperson in one of the 18 listed traditional trades, in the unorganized sector.',
        ...prov(PMV_URL, ...PMV_PUB, 'Section "Eligibility Criteria", item 1',
          'An artisan or craftsperson working with hands and tools and engaged in one of the 18 family-based traditional trades mentioned in the scheme'),
      },
      {
        id: 'pmv-age', questionId: 'age18OrMore', meets: ['yes'], fails: ['no'],
        plain: 'Minimum age is 18 years on the date of registration.',
        ...prov(PMV_URL, ...PMV_PUB, 'Section "Eligibility Criteria", item 2', 'The minimum age of the beneficiary should be 18 years on the date of registration.'),
      },
      {
        id: 'pmv-no-similar-loan', questionId: 'noSimilarLoanPast5Years', meets: ['yes'], fails: ['no'],
        plain: 'The person should not have taken a loan under a similar credit-based central or State scheme (for example PMEGP, PM SVANidhi, Mudra) in the past 5 years.',
        ...prov(PMV_URL, ...PMV_PUB, 'Section "Eligibility Criteria", item 3', 'should not have availed loans under similar credit-based schemes'),
      },
      {
        id: 'pmv-no-govt-service', questionId: 'noGovernmentServiceInFamily', meets: ['yes'], fails: ['no'],
        plain: 'A person in government service and their family members are not eligible under the scheme.',
        ...prov(PMV_URL, ...PMV_PUB, 'Section "Eligibility Criteria", item 5', 'A person in government service and their family members shall not be eligible under the Scheme.'),
      },
    ],
    facts: [
      {
        field: 'toolkitIncentive',
        value: 'The page lists a toolkit incentive of Rs 15,000 grant.',
        ...prov(PMV_URL, ...PMV_PUB, 'Section "Scheme Benefits", item 3', 'Toolkit Incentive: Rs 15,000 grant'),
      },
      {
        field: 'oneMemberPerFamily',
        value: 'Registration and benefits are restricted to one member of the family; the page defines the family as husband, wife and unmarried children.',
        ...prov(PMV_URL, ...PMV_PUB, 'Section "Eligibility Criteria", item 4', 'The registration and benefits under the Scheme shall be restricted to one member of the family.'),
      },
    ],
    application: { route: 'The page links a "How to Register" section that was not read, so the registration steps are not stated here.', routeKnown: false },
  },
  {
    id: 'pm-surya-ghar-rooftop-solar',
    name: 'PM Surya Ghar: Muft Bijli Yojana (residential rooftop solar)',
    assetType: 'rooftop solar system',
    implementingBody: 'Ministry of New and Renewable Energy (MNRE)',
    financialYear: null,
    validThrough: null,
    periodNote: 'The annexure is a 2024 document and states no end date. It is not verified that the scheme and its subsidy rates are unchanged today.',
    sourceUrl: SG_URL,
    reviewStatus: 'pending_review',
    version: 1,
    rules: [
      {
        id: 'psg-discom-consumer', questionId: 'residentialElectricityConnection', meets: ['yes'], fails: ['no'],
        plain: 'Any consumer tagged to a residential power connection of the local DISCOM can take the benefit, with the system on a roof, terrace, balcony or elevated structure.',
        ...prov(SG_URL, ...SG_PUB, 'Annexure I, item 1) PM - Surya Ghar: Muft Bijli Yojana, "Criteria"',
          'Any consumer tagged to a particular residential power connection of the local DISCOM, is eligible to take benefit under the scheme'),
      },
    ],
    facts: [],
    application: { route: 'The annexure states no application route, so none is stated here. Use the official scheme portal named by MNRE.', routeKnown: false },
  },
  {
    id: 'pm-kusum-component-b-solar-pump',
    name: 'PM-KUSUM Component B: stand-alone solar pump',
    assetType: 'stand-alone solar agriculture pump',
    implementingBody: 'Ministry of New and Renewable Energy (MNRE), with State agencies',
    financialYear: null,
    validThrough: null,
    periodNote: 'The annexure is a 2024 document and states no end date. It is not verified that PM-KUSUM is still accepting new pumps today.',
    sourceUrl: SG_URL,
    reviewStatus: 'pending_review',
    version: 1,
    rules: [
      {
        id: 'kusum-irrigation', questionId: 'solarPumpForIrrigation', meets: ['yes'], fails: ['no'],
        plain: 'The stand-alone solar pump should be installed for irrigation purpose.',
        ...prov(SG_URL, ...SG_PUB, 'Annexure I, item 2) PM-KUSUM, Component B, "Criteria"', 'Standalone solar pump should be installed for irrigation purpose.'),
      },
      {
        id: 'kusum-no-grid-pump', questionId: 'landHasNoGridConnectedPump', meets: ['yes'], fails: ['no'],
        plain: 'The land should not have a grid-connected agriculture pump.',
        ...prov(SG_URL, ...SG_PUB, 'Annexure I, item 2) PM-KUSUM, Component B, "Criteria"', 'should not have a grid connected agriculture pump.'),
      },
    ],
    facts: [
      {
        field: 'centralFinancialAssistance',
        value: 'Central financial assistance is 30% of the benchmark or tender cost (whichever is lower) of the pump; 50% in the north-eastern States, Sikkim, Jammu and Kashmir, Ladakh, Himachal Pradesh, Uttarakhand, Lakshadweep and the Andaman and Nicobar Islands.',
        ...prov(SG_URL, ...SG_PUB, 'Annexure I, item 2) PM-KUSUM, Component B, "Incentive"',
          'CFA of 30% of the benchmark cost or the tender cost, whichever is lower, of the stand-alone solar agriculture pump is provided.'),
      },
    ],
    application: { route: 'The annexure states no application route, so none is stated here.', routeKnown: false },
    stateRateRule: {
      states: ['Arunachal Pradesh', 'Assam', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Tripura', 'Sikkim', 'Jammu and Kashmir', 'Ladakh', 'Himachal Pradesh', 'Uttarakhand', 'Lakshadweep', 'Andaman and Nicobar Islands'],
      text: 'Your State or Union Territory is on the list for which the annexure states 50% central financial assistance instead of 30%.',
      ...prov(SG_URL, ...SG_PUB, 'Annexure I, item 2) PM-KUSUM, Component B, "Incentive"',
        'in North Eastern States, Sikkim, Jammu & Kashmir, Ladakh, Himachal Pradesh and Uttarakhand, Lakshadweep and A&N Islands, CFA of 50%'),
    },
  },
];
