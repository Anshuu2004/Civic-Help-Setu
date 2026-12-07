/**
 * @file issue2525CattleInsuranceClaimGuideData.js
 * @description Source-grounded records for the claim side of Livestock Insurance under the National Livestock Mission: what must be in
 * place before a claim, the documents, the waiting period, the settlement time, what to do if a claim is delayed or rejected, and the
 * short premium-support summary that frames it (#2525).
 *
 * This is the claim-journey companion to the premium-rules guide (#2505); it keeps its own small copy of the few premium facts it needs
 * so that it stands alone, and adds the claim facts. Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote,
 * lastVerifiedOn }, read on 2026-12-07 from the official documents named in sourceUrl. `publishedOn: null` means no date is printed;
 * `dateBasis` then says what the document does print. `quote` is a short verbatim phrase machine-checked against the fetched text.
 * Anything not read is absent, not guessed. All records are `pending_review`.
 *
 * Reading notes (2026-12-07): the NLM guideline was read through its dahd.gov.in `static/uploads` URL. DAHD scheme pages, any live DAHD
 * insurance or claim portal page, and the insurer's policy wording (exclusions, exact claim form) were NOT read.
 */

import { BENEFIT_TYPES } from './issue2535HandloomHandicraftSupportData.js';

const VERIFIED = '2026-12-07';

const NLM_GUIDE = 'https://www.dahd.gov.in/static/uploads/2026/04/646d8392917491a43e1ce4686613d661.pdf';
const NLM_BASIS = 'No dated notice line. The cover prints "JANAUARY 2025" (sic); the file sits under a 2026/04 upload folder.';
const PIB_AUG_2024 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2042171';
const LS_2579 = 'https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AU2579_owNrz4.pdf';
const PDY_GAZETTE = 'https://styandptg.py.gov.in/2026/APRIL/EXTRAORDINARYPART-II/1/28-PART-II%20dated%2015-04-2026.pdf';

const nlm = (value, locator, quote) => ({ value, sourceUrl: NLM_GUIDE, publishedOn: null, dateBasis: NLM_BASIS, locator, quote, lastVerifiedOn: VERIFIED });
const pibAug24 = (value, locator, quote) => ({
  value, sourceUrl: PIB_AUG_2024, publishedOn: '2024-08-06', dateBasis: 'Printed on the page: "Posted On: 06 AUG 2024 5:18PM by PIB Delhi".', locator, quote, lastVerifiedOn: VERIFIED,
});
const ls2579 = (value, locator, quote) => ({
  value, sourceUrl: LS_2579, publishedOn: '2026-08-04', dateBasis: 'Printed: "ANSWERED ON 4TH AUGUST, 2026" (Lok Sabha Unstarred Question No. 2579).', locator, quote, lastVerifiedOn: VERIFIED,
});
const pdy = (value, locator, quote) => ({
  value, sourceUrl: PDY_GAZETTE, publishedOn: '2026-04-15', dateBasis: 'Gazette of Puducherry, Part II Extraordinary, No. 28, 15 April 2026; the notification is G.O. Ms. No. 13/AH dated 12 March 2026.', locator, quote, lastVerifiedOn: VERIFIED,
});

export { BENEFIT_TYPES };

export const SAFETY_WARNINGS = Object.freeze([
  'Nobody can promise that a claim will be settled. Settlement depends on the policy terms and the insurer.',
  'Agents are not needed to file a claim. Do not pay anyone to "approve" or speed up a claim.',
  'No official office or insurer asks for OTPs, passwords or bank PINs. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs, photographs or original documents. Give documents only to the insurer or the veterinary officer.',
  '"Pashu Aadhaar" and the 12-digit tag number in the guideline are the animal\'s ID, not a person\'s Aadhaar.',
]);

const NO_WINDOW = { selfRegistration: 'not_found', status: 'not_announced' };
const CENTRAL_PROGRAMME = { period: null, periodEndsOn: null, continuation: null };

/** Fixed document ids used by the checklist. The guideline names exactly these four. */
export const CLAIM_DOCUMENTS = Object.freeze([
  { id: 'intimation', label: 'Intimation to the insurance company' },
  { id: 'policy-paper', label: 'Insurance policy paper' },
  { id: 'claim-form', label: 'Claim form' },
  { id: 'post-mortem-report', label: 'Post-mortem report' },
]);

export const CLAIM_RECORDS = [
  {
    id: 'lis-claim-before-you-claim',
    name: 'Cattle insurance: what must be in place before a claim (tag, valuation, vet check, policy start)',
    scope: 'central',
    state: null,
    scheme: 'National Livestock Mission, Livestock Insurance activity, Appendix VI',
    benefitType: 'subsidy',
    assetTypes: ['pre-claim'],
    administeringBody: 'Department of Animal Husbandry and Dairying (DAHD); State Implementation Agency and the insurance company chosen by the State',
    geographicCoverage: 'Central guideline; each State/UT picks its own insurer by tender.',
    programme: { ...CENTRAL_PROGRAMME, continuation: null },
    application: {
      route: 'office_mediated',
      ...NO_WINDOW,
      note: 'Policy issue goes through the insurer or its agent with a veterinary officer. The guideline says applications go through a DAHD portal "after it is functional"; no live portal page was read, so no public link is given.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      coverStarts: nlm(
        'Cover takes effect once the animal is identified, examined by a veterinary practitioner, valued and tagged and the owner has paid the premium to the insurer or its agent.',
        'Appendix VI, 2. Process for Insuring Animals',
        'the policy cover should take effect once the basic formalities like identification of animal',
      ),
      valuation: nlm(
        'The animal is insured at its current market price, assessed jointly by the owner and the insurer in front of a veterinary officer. The sum insured is what a claim is measured against, so check it on the policy paper.',
        'Appendix VI, 2. Process for Insuring Animals',
        'An animal shall be insured for its current market price.',
      ),
      tagAndPhotos: nlm(
        'The animal must be tagged at insurance; two photographs go with the proposal, one with the owner and one with the ear tag visible.',
        'Appendix VI, 2. Process for Insuring Animals',
        '2 photographs should be attached',
      ),
      tagCare: nlm(
        'Veterinary practitioners are to tell owners that the tag matters for settling a claim, so the owner should keep it in good condition.',
        'Appendix VI, 2. Process for Insuring Animals',
        'so that they take proper care for maintenance of the tags',
      ),
      saleTransfer: nlm(
        'If the animal is sold before the policy ends, the policy benefit for the rest of the period has to be transferred to the new owner. How, and any fee, is set in the insurer\'s contract, which was not read.',
        'Appendix VI, 2. Process for Insuring Animals, after the tagging paragraph',
        'authority of beneficiary for the remaining period of policy will have to be transferred to the new owner',
      ),
      localLanguageForms: nlm(
        'All forms for insuring and for claims must be available in the local language or English.',
        'Appendix VI, 3. Settlement of Claim',
        'All documents/forms for insuring as well as settling the claims should be made available',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NLM comprehensive operational guidelines (January 2025), Appendix VI.' }],
  },
  {
    id: 'lis-claim-documents-and-timeline',
    name: 'Cattle insurance claim: the four documents, the 21-day waiting period and the settlement time',
    scope: 'central',
    state: null,
    scheme: 'National Livestock Mission, Livestock Insurance activity, Appendix VI, 3. Settlement of Claim',
    benefitType: 'service',
    assetTypes: ['documents', 'timeline'],
    administeringBody: 'The insurance company chosen by the State; the State Implementation Agency and District Monitoring Committee monitor',
    geographicCoverage: 'Central guideline; the insurer\'s contract with each State sets the exact procedure.',
    programme: CENTRAL_PROGRAMME,
    application: {
      route: 'insurer_mediated',
      ...NO_WINDOW,
      note: 'A claim is made to the insurer, with the post-mortem report of a veterinary practitioner. The guideline says claims should go through a DAHD portal "after it is functional"; no live claim portal page was read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      fourDocuments: nlm(
        'Only four documents are required for a claim: intimation to the insurer, the policy paper, the claim form and the post-mortem report.',
        'Appendix VI, 3. Settlement of Claim',
        'Only four documents would be required by insurance companies for settling the claims',
      ),
      waitingPeriod: nlm(
        'No claim is considered before 21 days from the date the policy is issued.',
        'Appendix VI, 3. Settlement of Claim',
        'No claim should be considered before 21 days from the date of issuance of the Policy.',
      ),
      duplicatePolicy: nlm(
        'If the farmer\'s copy of the policy paper is lost, the insurer issues a duplicate immediately.',
        'Appendix VI, 3. Settlement of Claim',
        'the Insurance Company would immediately issue a duplicate Insurance Policy paper',
      ),
      settlementTime21to25: nlm(
        'Payment of the insured amount should be made within 21 to 25 days after the required documents are submitted.',
        'Appendix VI, 3. Settlement of Claim, first settlement-time sentence',
        'should be made within 21-25 days positively after submission of requisite documents',
      ),
      settlementTime15: nlm(
        'The same section also prints a shorter period: payment within 15 days after the documents are submitted. The two periods differ in the text read; the insurer\'s contract with the State decides which applies, so ask the insurer for the date in writing.',
        'Appendix VI, 3. Settlement of Claim, second settlement-time sentence',
        'should be made within 15 days positively after submission of requisite documents',
      ),
      latePenalty: nlm(
        'If the insurer fails to settle within the period, it is liable to pay 12% compound interest a year to the beneficiary.',
        'Appendix VI, 3. Settlement of Claim',
        'a penalty of 12% compound interest per annum to the beneficiary',
      ),
      fullSumOnDeath: nlm(
        'The beneficiary should get full payment of the sum insured if the animal dies. This describes the aim of the guideline, not a promise that any given claim is payable under the policy terms.',
        'Appendix VI, 3. Settlement of Claim',
        'The beneficiary should get full payment of the sum insured in case of death of animals.',
      ),
      rejectionOrDelay: nlm(
        'A delay or rejection must be fully justified by the insurer to the claimant, with a copy to the District Monitoring Committee and the State Implementation Agency.',
        'Appendix VI, 3. Settlement of Claim',
        'it must be fully justified by the concerned insurance company to the claimant',
      ),
      claimPortal: nlm(
        'Claim applications are to be submitted through a DAHD portal "after it is functional". Whether a live public claim portal exists was not confirmed.',
        'Appendix VI, 3. Settlement of Claim, last sentence',
        'should be submitted through the',
      ),
      postMortem: nlm(
        'A veterinary practitioner gives the post-mortem certificate. The guideline sets an honorarium of Rs 125 per animal for it, which the Central Government funds through the State agencies; the guideline does not say the farmer pays it.',
        'Appendix VI, 4. Payment of Honorarium to the Veterinarian',
        'Rs. 125/- per animal at the stage of',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NLM comprehensive operational guidelines (January 2025), Appendix VI.' }],
  },
  {
    id: 'lis-claim-grievance',
    name: 'Cattle insurance: what to do when a claim is delayed or rejected',
    scope: 'central',
    state: null,
    scheme: 'National Livestock Mission, Livestock Insurance activity, Appendix VI Note and Monitoring',
    benefitType: 'service',
    assetTypes: ['grievance'],
    administeringBody: 'Insurance company; District Monitoring Committee; State Implementation Agency; DAHD; IRDA as the regulator',
    geographicCoverage: 'Central guideline.',
    programme: CENTRAL_PROGRAMME,
    application: {
      route: 'insurer_mediated',
      ...NO_WINDOW,
      note: 'The guideline names the escalation bodies but gives no phone numbers or web forms. Ask the insurer, the State Animal Husbandry Department or the District Monitoring Committee for contacts; none are given here because none were read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      escalation: nlm(
        'Default in settling a claim or any deficiency in service by the insurer should immediately be brought to the notice of IRDA (the insurance regulator), with a copy to the District Monitoring Committee and DAHD.',
        'Appendix VI, Note after 4. Payment of Honorarium',
        'should immediately be brought to the notice of the Insurance Regulatory and Development Authority',
      ),
      stateRole: nlm(
        'The State agency\'s chief executive must make sure the claim procedure and the list of required documents are given to beneficiaries along with the policy documents.',
        'Appendix VI, 3. Settlement of Claim',
        'clear cut procedures are put in place for settlement of claims and the required documents are',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NLM comprehensive operational guidelines (January 2025), Appendix VI.' }],
  },
  {
    id: 'lis-premium-support-summary',
    name: 'Livestock insurance premium support in brief (15% farmer share, 10 cattle unit cap)',
    scope: 'central',
    state: null,
    scheme: 'National Livestock Mission, Livestock Insurance activity',
    benefitType: 'subsidy',
    assetTypes: ['premium-subsidy'],
    administeringBody: 'Department of Animal Husbandry and Dairying (DAHD), Ministry of Fisheries, Animal Husbandry and Dairying',
    geographicCoverage: 'Central rule; States apply it through their own notifications.',
    programme: CENTRAL_PROGRAMME,
    application: { route: 'office_mediated', ...NO_WINDOW, note: 'See the premium-rules guide (#2505) for the full premium record; this is the short version needed to read a claim.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      farmerShare: pibAug24(
        'The farmer pays 15% of the premium for all categories and areas. This is a premium subsidy, not a free policy.',
        'Item i',
        'The beneficiary share of premium for all categories and areas has been reduced to 15%',
      ),
      cap: pibAug24(
        'Subsidy covers up to 10 cattle units per household; pigs and rabbits 5 cattle units.',
        'Item iii',
        '10 cattle unit per household for all animals except for pig and rabbit for which the number',
      ),
      continuation: ls2579(
        'A written Lok Sabha answer of 4 August 2026 says the National Livestock Mission is under implementation. It gives no new approval period for the Livestock Insurance activity.',
        'Answer to parts (a) and (b), first sentence',
        'The National Livestock Mission (NLM) is under implementation in the country.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB 6 Aug 2024 and the Lok Sabha answer of 4 Aug 2026.' }],
  },
  {
    id: 'lis-claim-puducherry',
    name: 'Livestock insurance in Puducherry: 85% Centre / 15% farmer, payment direct to the insurer',
    scope: 'state',
    state: 'Puducherry',
    scheme: 'National Livestock Mission - Risk Management and Insurance Scheme (Puducherry guidelines)',
    benefitType: 'subsidy',
    assetTypes: ['premium-subsidy'],
    administeringBody: 'Chief Secretariat (Animal Husbandry), Government of Puducherry',
    geographicCoverage: 'Union Territory of Puducherry only.',
    programme: CENTRAL_PROGRAMME,
    application: { route: 'office_mediated', ...NO_WINDOW, note: 'The notification states no application window or registration link; ask the Department of Animal Husbandry, Puducherry. Claim steps for Puducherry beyond the central guideline were not read.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      share: pdy(
        'For both APL and BPL farmers: Centre 85%, State nil, farmer 15% of the premium.',
        'Amendment para 1, I. Pattern of Assistance (iii)',
        '85% Nil 15%',
      ),
      directPayment: pdy(
        'The subsidy is paid directly to the selected insurance company so that cover starts as soon as the farmer pays the farmer share.',
        'Amendment para 1, I. Pattern of Assistance (iv)',
        'Payment will be made against the eligible beneficiaries',
      ),
      repeatGap: pdy(
        'A farmer is considered afresh only after a gap of three years from the date of insuring the 10th animal.',
        'Amendment para 1, D. Eligibility (3)',
        'will be considered afresh only after a lag period of three years',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Puducherry Gazette of 15 April 2026.' }],
  },
];

/** The 36 States and Union Territories, used for the state-wise lookup. */
export const STATES_AND_UTS = Object.freeze([
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal',
]);

export const NOT_READ = Object.freeze([
  'The insurer\'s policy wording, so exclusions and the exact claim form are not listed.',
  'Any live DAHD insurance or claim portal page, so no public claim link is given.',
  'Phone numbers or web forms for the insurer, District Monitoring Committee or State agency; the guideline names them but gives no contact.',
  'State claim rules other than the Puducherry premium notification.',
]);
