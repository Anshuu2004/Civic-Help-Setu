/**
 * @file issue2505LivestockInsuranceData.js
 * @description Source-grounded records for the Livestock Insurance activity of the National Livestock Mission (NLM): who can insure,
 * how much of the premium the farmer pays, tagging and valuation rules, and what is recorded for specific states/UTs (#2505).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * official documents named in sourceUrl. `publishedOn: null` means no publication date is printed; `dateBasis` then says what the
 * document does print. `quote` is a short verbatim phrase machine-checked against the fetched text. Anything not read from an
 * official document is absent, not guessed. All records are `pending_review`.
 *
 * Reading notes (2026-12-07): the dahd.gov.in guideline PDF was read through its `static/uploads` URL. The dahd.gov.in pages are
 * script-rendered and the older `sites/default/files` file paths returned errors, so the DAHD "schemes" pages, any 2026 DAHD circular
 * on LIS and any live DAHD insurance portal page were NOT read. Insurer policy wording (exclusions) was not read either.
 */

import { BENEFIT_TYPES } from './issue2535HandloomHandicraftSupportData.js';

const VERIFIED = '2026-12-07';

const NLM_GUIDE = 'https://www.dahd.gov.in/static/uploads/2026/04/646d8392917491a43e1ce4686613d661.pdf';
const NLM_BASIS = 'No dated notice line. The cover prints "JANAUARY 2025" (sic); the file sits under a 2026/04 upload folder.';
const PIB_FEB_2024 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2007874';
const PIB_AUG_2024 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2042171';
const LS_2579 = 'https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AU2579_owNrz4.pdf';
const PDY_GAZETTE = 'https://styandptg.py.gov.in/2026/APRIL/EXTRAORDINARYPART-II/1/28-PART-II%20dated%2015-04-2026.pdf';
const TN_RATES = 'https://tnlda.tn.gov.in/assets/pdf/NLM_LIS_Premium_Rates_2023-24.pdf';

const nlm = (value, locator, quote) => ({ value, sourceUrl: NLM_GUIDE, publishedOn: null, dateBasis: NLM_BASIS, locator, quote, lastVerifiedOn: VERIFIED });
const pib = (url, printed, iso) => (value, locator, quote) => ({
  value, sourceUrl: url, publishedOn: iso, dateBasis: `Printed on the page: "Posted On: ${printed} by PIB Delhi".`, locator, quote, lastVerifiedOn: VERIFIED,
});
const pibFeb24 = pib(PIB_FEB_2024, '21 FEB 2024 10:35PM', '2024-02-21');
const pibAug24 = pib(PIB_AUG_2024, '06 AUG 2024 5:18PM', '2024-08-06');
const ls2579 = (value, locator, quote) => ({
  value, sourceUrl: LS_2579, publishedOn: '2026-08-04', dateBasis: 'Printed: "ANSWERED ON 4TH AUGUST, 2026" (Lok Sabha Unstarred Question No. 2579).', locator, quote, lastVerifiedOn: VERIFIED,
});
const pdy = (value, locator, quote) => ({
  value, sourceUrl: PDY_GAZETTE, publishedOn: '2026-04-15', dateBasis: 'Gazette of Puducherry, Part II Extraordinary, No. 28, 15 April 2026; the notification is G.O. Ms. No. 13/AH dated 12 March 2026.', locator, quote, lastVerifiedOn: VERIFIED,
});

export { BENEFIT_TYPES };

export const SAFETY_WARNINGS = Object.freeze([
  'Agents are not needed. Do not pay anyone to "get" livestock insurance or a claim; the farmer share is paid to the insurer or its authorised agent for a receipt.',
  'No official office asks for OTPs, passwords or bank PINs. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. "Pashu Aadhaar" in the guidelines is the animal ear-tag number, not a person\'s Aadhaar.',
  'Nobody can promise that a claim will be settled. Settlement depends on the policy terms and the insurer.',
]);

/** Plain-language names for the part of the country a record covers. */
export const COVERAGE = Object.freeze({ central: 'central', state: 'state' });

export const LIVESTOCK_INSURANCE_RECORDS = [
  {
    id: 'lis-central-premium-subsidy',
    name: 'Livestock Insurance under the National Livestock Mission: premium subsidy, animals covered, tagging and valuation',
    scope: 'central',
    state: null,
    scheme: 'National Livestock Mission (NLM), Sub-Mission on Innovation and Extension, Activity III: Livestock Insurance',
    benefitType: 'subsidy',
    assetTypes: ['premium-subsidy', 'tagging', 'valuation'],
    administeringBody: 'Department of Animal Husbandry and Dairying (DAHD), Ministry of Fisheries, Animal Husbandry and Dairying; implemented through State Animal Husbandry Departments and a State Implementation Agency that picks the insurance company',
    geographicCoverage: 'All districts of the country, per the guideline. Each State/UT picks its own insurer by tender, so the rate and the insurer differ by place.',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'office_mediated',
      selfRegistration: 'not_found',
      status: 'not_announced',
      note: 'The farmer goes to the State Animal Husbandry Department or a veterinary practitioner linked to the selected insurer. The guideline says the insurance application "should be submitted through the portal developed by the DAHD after it is functional"; no live DAHD portal page was read, so no public self-registration link is given. No dated application window was read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      implementer: nlm(
        'The chief executive of the State Implementation Agency decides which insurance company and which terms apply for the State/UT, through a tender.',
        'Appendix VI, 1. Engagement of Insurance Company',
        'Chief Executive Officer (CEO) of the State Implementation Agency will be empowered to decide upon the Insurance company(s)',
      ),
      coverage: nlm(
        'The component is meant to run in every district of the country.',
        'Activity III: Livestock Insurance, row 1 Objectives',
        'implemented in all the Districts of the Country including those carved out in future',
      ),
      eligibleAnimals: nlm(
        'Indigenous and crossbred milch animals, pack animals (horses, donkeys, mules, camels, ponies and male cattle/buffalo) and other livestock (goat, sheep, pigs, rabbit, yak, mithun) are within the component.',
        'Activity III: Livestock Insurance, row 1 Objectives',
        'pack animals (Horses, Donkey, Mules, Camels, Ponies and Cattle/Buffalo Male)',
      ),
      subsidyCap: pibAug24(
        'Subsidy covers up to 10 cattle units per household. For pigs and rabbits the limit stays at 5 cattle units. One cattle unit is 10 small animals such as sheep, goat, pig or rabbit.',
        'Item iii',
        '10 cattle unit per household for all animals except for pig and rabbit for which the number',
      ),
      farmerShare: pibAug24(
        'The farmer pays 15% of the premium for all categories and areas. This is a premium subsidy, not a free policy and not a cash grant.',
        'Item i',
        'The beneficiary share of premium for all categories and areas has been reduced to 15%',
      ),
      governmentShare: pibAug24(
        'The remaining 85% is shared by the Centre and the State as 60:40 (States other than Himalayan and North-Eastern), 90:10 (Himalayan and North-Eastern States) and 100% Centre for Union Territories.',
        'Item ii',
        '90:10 (for Himalayan / NER states) and 100% (for UTs)',
      ),
      fullPremiumAboveCap: nlm(
        'A person may insure more animals than the subsidy cap by paying the full premium for the extra animals, without the subsidy.',
        'Activity III: Livestock Insurance, row 3 Funding Pattern',
        'However, a beneficiary may insure more than 10 animals by paying the full premium',
      ),
      premiumCeiling: nlm(
        'The guideline sets a maximum premium the insurer may charge: 4.5% (normal areas) and 5.5% (North-Eastern and Himalayan States) of the sum insured for a one-year policy; 8% and 9% for two years; 11% and 11.5% for three years. These are ceilings in the January 2025 guideline, not the rate in a given State, which is set by the State tender.',
        'Appendix VI, 1. Engagement of Insurance Company',
        'Under no circumstances, the rate of premium should exceed 4.5% in Normal Area',
      ),
      longerPolicy: nlm(
        'The guideline asks States to try to insure animals for at least three years instead of one.',
        'Activity III: Livestock Insurance, row 3 Funding Pattern',
        'Efforts should be made to insure the animals for at least three',
      ),
      coverStartsWhen: nlm(
        'Cover takes effect once the animal is identified, examined by a veterinary practitioner, valued and tagged and the owner has paid the premium to the insurer or its agent.',
        'Appendix VI, 2. Process for Insuring Animals',
        'the policy cover should take effect once the basic formalities like identification of animal',
      ),
      valuation: nlm(
        'The animal is insured at its current market price, assessed jointly by the owner and the insurer in front of a veterinary officer.',
        'Appendix VI, 2. Process for Insuring Animals',
        'An animal shall be insured for its current market price.',
      ),
      veterinaryExam: nlm(
        'The examination before the policy is issued is done by a veterinary practitioner registered with the Veterinary Council of India.',
        'Appendix VI, 2. Process for Insuring Animals',
        'carried out by the veterinary practitioners registered with the Veterinary Council of India',
      ),
      tagging: nlm(
        'The insured animal must be tagged and uniquely identified at the time of insurance. An animal already tagged under another programme keeps its existing tag number.',
        'Appendix VI, 2. Process for Insuring Animals',
        'The animal insured to be properly tagged and uniquely identified at the time of insurance.',
      ),
      tagNumber: nlm(
        'The ear tag carries a 12-digit unique animal ID generated by NDDB. Two photographs go with the proposal: the animal with its owner and the animal with the ear tag visible.',
        'Appendix VI, 2. Process for Insuring Animals',
        'The ear tagging should be with 12-digit unique animal ID Number generated by NDDB.',
      ),
      applicationRoute: nlm(
        'Insurance applications are to go through a DAHD portal "after it is functional". Whether that portal is live for the public was not confirmed.',
        'Appendix VI, 2. Process for Insuring Animals, last paragraph',
        'The application for insurance of animals should be submitted through the portal developed by the DAHD after it is functional.',
      ),
      continuation: ls2579(
        'A written Lok Sabha answer of 4 August 2026 says the National Livestock Mission is under implementation. It gives no new approval period for the Livestock Insurance activity.',
        'Answer to parts (a) and (b), first sentence',
        'The National Livestock Mission (NLM) is under implementation in the country.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NLM comprehensive operational guidelines (January 2025), PIB 6 Aug 2024 and Lok Sabha answer of 4 Aug 2026.' }],
  },
  {
    id: 'lis-central-2024-simplification',
    name: 'Livestock Insurance: what changed in 2024 (farmer share cut to 15%, cap raised to 10 cattle units, RFID accepted)',
    scope: 'central',
    state: null,
    scheme: 'National Livestock Mission, Livestock Insurance activity',
    benefitType: 'subsidy',
    assetTypes: ['premium-subsidy', 'tagging'],
    administeringBody: 'Department of Animal Husbandry and Dairying (DAHD), Ministry of Fisheries, Animal Husbandry and Dairying',
    geographicCoverage: 'Central rule change. States apply it through their own notifications.',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: { route: 'office_mediated', selfRegistration: 'not_found', status: 'not_announced', note: 'Not an application; it records a rule change. See the main record for the route.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      cabinetChange: pibFeb24(
        'A Cabinet decision announced on 21 February 2024 simplified Livestock Insurance: farmer share cut to 15% and the insurable animals raised from 5 to 10 cattle units.',
        'Bullet "The Livestock Insurance programme has been simplified."',
        'The Livestock Insurance programme has been simplified.',
      ),
      oldShares: pibFeb24(
        'The farmer share before the change was 20%, 30%, 40% or 50%. These are OLD rates. If someone quotes them today, the information is out of date.',
        'Bullet "The Livestock Insurance programme has been simplified."',
        'as against the current beneficiary share of 20%,30%, 40% and 50%',
      ),
      rfid: pibAug24(
        'RFID was approved as animal identification in addition to the existing identification system.',
        'Item iv',
        'Radio Frequency Identification Device (RFID) has been approved as identification for',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB releases of 21 Feb 2024 and 6 Aug 2024.' }],
  },
  {
    id: 'lis-puducherry-ut',
    name: 'Livestock Insurance in Puducherry: 10 cattle units, three-year cover, 85% Centre and 15% farmer',
    scope: 'state',
    state: 'Puducherry',
    scheme: 'National Livestock Mission - Risk Management and Insurance Scheme (Puducherry guidelines)',
    benefitType: 'subsidy',
    assetTypes: ['premium-subsidy'],
    administeringBody: 'Chief Secretariat (Animal Husbandry), Government of Puducherry',
    geographicCoverage: 'Union Territory of Puducherry only.',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'office_mediated',
      selfRegistration: 'not_found',
      status: 'not_announced',
      note: 'The notification amends the 2015 scheme guidelines and does not state an application window or a registration link. Ask the Department of Animal Husbandry, Puducherry.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      scope: pdy(
        'Premium subsidy for a maximum of 10 cattle units per farmer for insurance for a period of three years.',
        'Amendment para 1, C. Scope',
        'for maximum of 10 cattle units per farmer',
      ),
      repeatGap: pdy(
        'A farmer can insure all 10 cattle units in one year or in later years, and is considered afresh only after a gap of three years from the date of insuring the 10th animal.',
        'Amendment para 1, D. Eligibility (3)',
        'will be considered afresh only after a lag period of three years',
      ),
      share: pdy(
        'For both APL and BPL farmers: Centre 85%, State nil, farmer 15% of the premium.',
        'Amendment para 1, I. Pattern of Assistance (iii)',
        '85% Nil 15%',
      ),
      payment: pdy(
        'The subsidy is paid straight to the selected insurance company so that cover starts as soon as the farmer pays the farmer share.',
        'Amendment para 1, I. Pattern of Assistance (iv)',
        'so that the insurance cover',
      ),
      inForce: pdy(
        'The amendment came into force with immediate effect; all other conditions of the 2015 notification stay as they were.',
        'Amendment para 2',
        'The Amendment shall come into force with immediate effect.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Puducherry Gazette of 15 April 2026.' }],
  },
  {
    id: 'lis-tamil-nadu-ratesheet-2023-24',
    name: 'Livestock Insurance in Tamil Nadu: a premium-rate sheet exists only for 2023-24',
    scope: 'state',
    state: 'Tamil Nadu',
    scheme: 'National Livestock Mission Livestock Insurance Scheme (Tamil Nadu premium rates)',
    benefitType: 'subsidy',
    assetTypes: ['premium-subsidy'],
    administeringBody: 'Department of Animal Husbandry, Dairying and Fisheries, Government of Tamil Nadu (page published on tnlda.tn.gov.in)',
    geographicCoverage: 'Tamil Nadu. The sheet separates "normal areas" from the Nilgiris district.',
    programme: { period: '2023-24', periodEndsOn: '2024-03-31', continuation: null },
    application: { route: 'office_mediated', selfRegistration: 'not_found', status: 'not_announced', note: 'No application route was read on this sheet.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      sheet: {
        value: 'The only Tamil Nadu premium sheet read is titled for 2023-24. Its rates are NOT reproduced here because the year is over and a newer sheet was not found; ask the State department for the current rate.',
        sourceUrl: TN_RATES,
        publishedOn: null,
        dateBasis: 'No date line printed; the title names the year 2023-24.',
        locator: 'Sheet title',
        quote: 'Premium Rates for Livestock Insurance Scheme 2023-24 under National Livestock Mission',
        lastVerifiedOn: VERIFIED,
      },
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record: stale year, rates deliberately withheld.' }],
  },
];

/** The 36 States and Union Territories, used for the state-wise lookup. A State with no record shows "no state record read". */
export const STATES_AND_UTS = Object.freeze([
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal',
]);

/** States and UTs where the 90:10 rule applies. The PIB text says "Himalayan / NER states" without a list, so no list is guessed here. */
export const REGION_SPLITS = Object.freeze({
  normal: { central: 60, state: 40, label: 'State other than Himalayan or North-Eastern' },
  ner_himalayan: { central: 90, state: 10, label: 'Himalayan or North-Eastern State' },
  ut: { central: 100, state: 0, label: 'Union Territory' },
});

export const NOT_READ = Object.freeze([
  'DAHD scheme pages and any 2026 DAHD circular on Livestock Insurance (pages are script-rendered and could not be read).',
  'Any live DAHD insurance portal page, so no public application or status link is given.',
  'Insurer policy wording, so policy exclusions are not listed.',
  'State notifications for States other than Puducherry; Tamil Nadu has only a 2023-24 rate sheet.',
]);
