/**
 * Official eligibility rule sets for the policy workflow (#2754), converted from the
 * source-grounded scheme records that are already in the repo. Nothing here is a new
 * fact: every condition, document and note points at a fact object in
 *
 *   - src/data/issue2490PmVishwakarmaEligibilityData.js  (PM Vishwakarma, #2490)
 *   - src/data/issue2514PmVishwakarmaTradeToolkitData.js (the 18 trades, #2514)
 *   - src/data/issue2499PmKusumEligibilityData.js        (PM-KUSUM, #2499)
 *   - src/data/issue2540SbmuIhhlData.js                  (SBM-Urban 2.0 household toilets, #2540)
 *
 * and copies its sourceUrl, locator, verbatim quote, date basis and lastVerifiedOn when
 * this module loads, so a citation cannot drift from the record it came from. Those
 * records are `pending_review`, so every package here is `needs_verification`: a
 * maintainer has to check each condition against the cited source before a version is
 * approved, and the workflow asks the approver to confirm that.
 *
 * Effective dates: the source records do not give a start date for any rule, so
 * `effectiveFrom` is the date the conditions were last read (2026-12-07) and says so in
 * `effectiveFromBasis`. An end date is set only where a source prints one.
 *
 * Fixtures are SYNTHETIC applicants used to test the rules before approval. They are
 * not real people and not real cases.
 *
 * Hindi text was written for this module and has not yet been reviewed by a native
 * speaker. Bengali and Tamil fall back to English for policy text.
 */
import { PM_VISHWAKARMA_RECORDS } from './issue2490PmVishwakarmaEligibilityData.js';
import { TRADE_TOOLKIT_RECORDS } from './issue2514PmVishwakarmaTradeToolkitData.js';
import { ELIGIBILITY_RECORDS as PM_KUSUM_RECORDS, NOT_FOUND_NOTE as PM_KUSUM_NOT_FOUND_NOTE } from './issue2499PmKusumEligibilityData.js';
import { SBMU_RECORDS, EXTRA_OFFICIAL_HOSTS as SBMU_EXTRA_HOSTS } from './issue2540SbmuIhhlData.js';

export const OFFICIAL_PACKAGES_READ_ON = '2026-12-07';

const NATIONAL = Object.freeze({ level: 'national', states: [], districts: [], localBody: '' });
const EFFECTIVE_FROM_BASIS =
  'The source records give no start date for these conditions. This is the date they were last read from the official source (2026-12-07). Replace it with the notified start date when it is confirmed.';

const DATASETS = Object.freeze({
  '#2490': PM_VISHWAKARMA_RECORDS,
  '#2514': TRADE_TOOLKIT_RECORDS,
  '#2499': PM_KUSUM_RECORDS,
  '#2540': SBMU_RECORDS,
});

/**
 * Citation for one fact of one record. Returns null when the record or fact is missing,
 * so the package fails validation (and its test) instead of carrying an empty source.
 */
export function citeFact(dataset, recordId, factKey) {
  const records = DATASETS[dataset];
  const record = Array.isArray(records) ? records.find((r) => r.id === recordId) : null;
  const fact = record && record.facts ? record.facts[factKey] : null;
  if (!fact || typeof fact.sourceUrl !== 'string') return null;
  return Object.freeze({
    sourceUrl: fact.sourceUrl,
    locator: fact.locator,
    quote: fact.quote,
    publishedOn: fact.publishedOn || null,
    dateBasis: fact.dateBasis || null,
    lastVerifiedOn: fact.lastVerifiedOn,
    factRef: `${dataset}:${recordId}:${factKey}`,
  });
}

// ---------------------------------------------------------------------------
// PM Vishwakarma: registration eligibility (#2490, #2514)
// ---------------------------------------------------------------------------

const PMV = 'pmv-eligibility-and-registration';
const pmv = (key) => citeFact('#2490', PMV, key);

/** The 18 trades of Para 2.3, Table 1, in guideline row order, from the #2514 records. */
export const PM_VISHWAKARMA_TRADES = Object.freeze(
  TRADE_TOOLKIT_RECORDS.filter((r) => Number.isInteger(r.guidelineRow))
    .sort((a, b) => a.guidelineRow - b.guidelineRow)
    .map((r) => Object.freeze({ value: r.id.replace(/^trade-toolkit-/, '').replace(/-/g, '_'), label: r.trade, citation: citeFact('#2514', r.id, 'trade') })),
);

const LOAN_OK = Object.freeze(['none', 'mudra_or_svanidhi_fully_repaid']);

const pmVishwakarma = {
  ruleSet: {
    id: 'pmv-registration',
    service: 'pm-vishwakarma',
    version: 1,
    effectiveFrom: '2026-12-07',
    title: 'PM Vishwakarma: who may register',
    appealPath:
      'You can appeal in this app and an officer who did not make the decision reviews it. Scheme grievances go to the District Implementation Committee (Guidelines Para 8.3 (xi)).',
    evidenceLabels: {},
    rule: {
      all: [
        { id: 'age-18-plus', field: 'age', op: 'gte', value: 18, text: 'You are at least 18 years old on the date you register.' },
        { id: 'listed-trade', field: 'trade', op: 'in', value: PM_VISHWAKARMA_TRADES.map((t) => t.value), text: 'You work with your hands and tools in one of the 18 family-based traditional trades listed in the guidelines.' },
        { id: 'self-employed-unorganised', field: 'selfEmployedUnorganised', op: 'eq', value: true, text: 'You work in the unorganised sector on a self-employment basis.' },
        { id: 'no-similar-loan', field: 'similarCreditLoan', op: 'in', value: LOAN_OK.slice(), text: 'In the last 5 years you have not taken a loan under PMEGP, PM SVANidhi, MUDRA or a similar scheme, unless a MUDRA or PM SVANidhi loan is fully repaid.' },
        { id: 'one-member-per-family', field: 'familyMemberRegistered', op: 'eq', value: false, text: 'No one else in your family (husband, wife and unmarried children) has registered.' },
        { id: 'no-government-service', field: 'governmentServiceInFamily', op: 'eq', value: false, text: 'Neither you nor a member of your family is in government service.' },
      ],
    },
  },
  provenance: {
    kind: 'official',
    scheme: 'PM Vishwakarma',
    administeringBody: 'Ministry of Micro, Small and Medium Enterprises (nodal)',
    jurisdiction: NATIONAL,
    jurisdictionNote: 'Nationwide. Registration is verified locally by the Gram Panchayat or Urban Local Body, then the district committee and the State screening committee.',
    effectiveFromBasis: EFFECTIVE_FROM_BASIS,
    effectiveToBasis: 'Not set. The guidelines say the scheme runs "up to 2027-28" (Para 1.6) but print no end date; set one when the notified end date is confirmed.',
    lastVerifiedOn: OFFICIAL_PACKAGES_READ_ON,
    verificationStatus: 'needs_verification',
    linkedRecords: [
      { dataset: '#2490', recordId: PMV },
      { dataset: '#2514', recordId: 'pmv-trade-toolkit-common' },
    ],
    catalogueServiceId: null,
    criteria: {
      'age-18-plus': pmv('minimumAge'),
      'listed-trade': pmv('eligibleApplicant'),
      'self-employed-unorganised': pmv('eligibleApplicant'),
      'no-similar-loan': pmv('priorLoanRestriction'),
      'one-member-per-family': pmv('oneMemberPerFamily'),
      'no-government-service': pmv('governmentService'),
    },
    questions: {
      age: { kind: 'number', min: 0, max: 120, label: 'Your age in completed years', help: 'Age on the date you plan to register.' },
      trade: {
        kind: 'choice',
        label: 'Your trade',
        help: 'The 18 trades are listed in the guidelines, Para 2.3, Table 1.',
        options: [...PM_VISHWAKARMA_TRADES.map((t) => ({ value: t.value, label: t.label })), { value: 'other', label: 'Another trade' }],
      },
      selfEmployedUnorganised: { kind: 'boolean', label: 'Do you work for yourself (self-employed) in the unorganised sector?' },
      similarCreditLoan: {
        kind: 'choice',
        label: 'In the last 5 years, have you taken a loan under PMEGP, PM SVANidhi, MUDRA or a similar Central or State self-employment scheme?',
        help: 'The 5 years count from the date the loan was sanctioned.',
        options: [
          { value: 'none', label: 'No such loan' },
          { value: 'mudra_or_svanidhi_fully_repaid', label: 'Yes, MUDRA or PM SVANidhi, fully repaid' },
          { value: 'mudra_or_svanidhi_outstanding', label: 'Yes, MUDRA or PM SVANidhi, not fully repaid' },
          { value: 'pmegp', label: 'Yes, PMEGP' },
          { value: 'other_similar_scheme', label: 'Yes, another similar scheme' },
        ],
      },
      familyMemberRegistered: { kind: 'boolean', label: 'Has anyone else in your family (husband, wife or unmarried children) already registered under PM Vishwakarma?' },
      governmentServiceInFamily: { kind: 'boolean', label: 'Are you, or is a member of your family, in government service?' },
    },
    documents: [
      { id: 'aadhaar_card', label: 'Aadhaar (shown at the Common Service Centre; this app never asks for the number)', citation: pmv('documentsNamed') },
      { id: 'mobile_number', label: 'A mobile number (given at the Common Service Centre, not here)', citation: pmv('documentsNamed') },
      { id: 'bank_details', label: 'Bank account details (the Common Service Centre helps open an account if you have none)', citation: pmv('documentsNamed') },
      { id: 'ration_card', label: 'Ration card (without one, Aadhaar of all family members is asked)', citation: pmv('documentsNamed') },
    ],
    notes: [
      { id: 'no-fee', text: 'Registration is free. Do not pay anyone to register you.', citation: pmv('noFee') },
      { id: 'three-stage-check', text: 'People decide: the Gram Panchayat or Urban Local Body checks first, then the District Implementation Committee, then the State screening committee gives final approval.', citation: pmv('finalApproval') },
      { id: 'route-conflict', text: 'The guidelines allow self-registration on the portal, but a September 2026 PIB note says applications go through Common Service Centres only. Ask a Common Service Centre which route applies.', citation: pmv('routeInPib2026') },
      { id: 'target-achieved', text: 'The portal says the 30 lakh registration target was reached in September 2025. It does not say whether new registrations are accepted.', citation: pmv('registrationTarget') },
    ],
    fixtures: [
      { name: 'synthetic-meets-all', applicant: { age: 35, trade: 'carpenter', selfEmployedUnorganised: true, similarCreditLoan: 'none', familyMemberRegistered: false, governmentServiceInFamily: false }, expected: 'meets_criteria' },
      { name: 'synthetic-repaid-mudra', applicant: { age: 52, trade: 'potter', selfEmployedUnorganised: true, similarCreditLoan: 'mudra_or_svanidhi_fully_repaid', familyMemberRegistered: false, governmentServiceInFamily: false }, expected: 'meets_criteria' },
      { name: 'synthetic-age-17', applicant: { age: 17, trade: 'tailor', selfEmployedUnorganised: true, similarCreditLoan: 'none', familyMemberRegistered: false, governmentServiceInFamily: false }, expected: 'does_not_meet_criteria' },
      { name: 'synthetic-pmegp-loan', applicant: { age: 40, trade: 'blacksmith', selfEmployedUnorganised: true, similarCreditLoan: 'pmegp', familyMemberRegistered: false, governmentServiceInFamily: false }, expected: 'does_not_meet_criteria' },
      { name: 'synthetic-family-unknown', applicant: { age: 30, trade: 'barber', selfEmployedUnorganised: true, similarCreditLoan: 'none', governmentServiceInFamily: false }, expected: 'needs_information' },
    ],
    translations: {
      hi: {
        title: 'पीएम विश्वकर्मा: कौन पंजीकरण कर सकता है',
        criteria: {
          'age-18-plus': 'पंजीकरण की तारीख को आपकी आयु कम से कम 18 वर्ष है।',
          'listed-trade': 'आप दिशानिर्देशों में दिए गए 18 पारिवारिक पारंपरिक व्यवसायों में से किसी एक में हाथ और औज़ारों से काम करते हैं।',
          'self-employed-unorganised': 'आप असंगठित क्षेत्र में स्वरोज़गार के आधार पर काम करते हैं।',
          'no-similar-loan': 'पिछले 5 वर्षों में आपने PMEGP, पीएम स्वनिधि, मुद्रा या किसी समान योजना से ऋण नहीं लिया है, जब तक कि मुद्रा या पीएम स्वनिधि ऋण पूरा चुका न दिया गया हो।',
          'one-member-per-family': 'आपके परिवार (पति, पत्नी और अविवाहित बच्चे) में किसी और ने पंजीकरण नहीं कराया है।',
          'no-government-service': 'न आप और न ही आपके परिवार का कोई सदस्य सरकारी सेवा में है।',
        },
        questions: {
          age: { label: 'पूरे वर्षों में आपकी आयु', help: 'जिस तारीख को आप पंजीकरण करना चाहते हैं, उस दिन की आयु।' },
          trade: { label: 'आपका व्यवसाय', help: '18 व्यवसाय दिशानिर्देशों के पैरा 2.3, तालिका 1 में दिए गए हैं।', options: { other: 'कोई अन्य व्यवसाय' } },
          selfEmployedUnorganised: { label: 'क्या आप असंगठित क्षेत्र में अपना काम (स्वरोज़गार) करते हैं?' },
          similarCreditLoan: {
            label: 'पिछले 5 वर्षों में क्या आपने PMEGP, पीएम स्वनिधि, मुद्रा या किसी समान केंद्रीय या राज्य स्वरोज़गार योजना से ऋण लिया है?',
            help: '5 वर्ष ऋण स्वीकृत होने की तारीख से गिने जाते हैं।',
            options: {
              none: 'ऐसा कोई ऋण नहीं',
              mudra_or_svanidhi_fully_repaid: 'हाँ, मुद्रा या पीएम स्वनिधि, पूरा चुका दिया',
              mudra_or_svanidhi_outstanding: 'हाँ, मुद्रा या पीएम स्वनिधि, पूरा नहीं चुकाया',
              pmegp: 'हाँ, PMEGP',
              other_similar_scheme: 'हाँ, कोई अन्य समान योजना',
            },
          },
          familyMemberRegistered: { label: 'क्या आपके परिवार (पति, पत्नी या अविवाहित बच्चे) में किसी और ने पहले से पीएम विश्वकर्मा में पंजीकरण कराया है?' },
          governmentServiceInFamily: { label: 'क्या आप या आपके परिवार का कोई सदस्य सरकारी सेवा में है?' },
        },
        documents: {
          aadhaar_card: 'आधार (कॉमन सर्विस सेंटर पर दिखाया जाता है; यह ऐप कभी नंबर नहीं माँगता)',
          mobile_number: 'मोबाइल नंबर (कॉमन सर्विस सेंटर पर दिया जाता है, यहाँ नहीं)',
          bank_details: 'बैंक खाते का विवरण (खाता न हो तो कॉमन सर्विस सेंटर खुलवाने में मदद करता है)',
          ration_card: 'राशन कार्ड (न हो तो परिवार के सभी सदस्यों का आधार माँगा जाता है)',
        },
        notes: {
          'no-fee': 'पंजीकरण निःशुल्क है। पंजीकरण के लिए किसी को पैसे न दें।',
          'three-stage-check': 'निर्णय लोग लेते हैं: पहले ग्राम पंचायत या नगर निकाय जाँच करता है, फिर ज़िला कार्यान्वयन समिति, फिर राज्य स्क्रीनिंग समिति अंतिम मंज़ूरी देती है।',
          'route-conflict': 'दिशानिर्देश पोर्टल पर स्वयं पंजीकरण की अनुमति देते हैं, पर सितंबर 2026 की PIB सूचना कहती है कि आवेदन केवल कॉमन सर्विस सेंटर से होते हैं। कॉमन सर्विस सेंटर से पूछें कि कौन-सा तरीका लागू है।',
          'target-achieved': 'पोर्टल के अनुसार 30 लाख पंजीकरण का लक्ष्य सितंबर 2025 में पूरा हो गया। यह नहीं बताया गया कि नए पंजीकरण लिए जा रहे हैं या नहीं।',
        },
      },
    },
  },
};

// ---------------------------------------------------------------------------
// PM-KUSUM Component B: stand-alone solar pump (#2499)
// ---------------------------------------------------------------------------

const KB = 'elig-b-standalone-pump';
const KP = 'elig-priority-and-exclusions';
const kb = (key) => citeFact('#2499', KB, key);
const kp = (key) => citeFact('#2499', KP, key);

const pmKusumB = {
  ruleSet: {
    id: 'pmkusum-b-standalone-pump',
    service: 'pm-kusum-component-b',
    version: 1,
    effectiveFrom: '2026-12-07',
    effectiveTo: '2027-04-01',
    title: 'PM-KUSUM Component B: stand-alone solar pump',
    appealPath:
      'You can appeal in this app and an officer who did not make the decision reviews it. Pumps are sanctioned by your State implementing agency, not by this app.',
    evidenceLabels: {},
    rule: {
      all: [
        { id: 'eligible-applicant-type', field: 'applicantType', op: 'in', value: ['individual_farmer', 'water_user_association', 'community_cluster_irrigation'], text: 'You are an individual farmer, a Water User Association, or a community or cluster-based irrigation system.' },
        { id: 'irrigation-purpose', field: 'forIrrigation', op: 'eq', value: true, text: 'The pump will be installed for irrigation.' },
        { id: 'no-grid-pump', field: 'gridPumpOnLand', op: 'eq', value: false, text: 'The land where the pump will go does not have a grid-connected agriculture pump.' },
        { id: 'not-pre-installed', field: 'systemAlreadyInstalled', op: 'eq', value: false, text: 'The solar pump has not already been installed or started before sanction.' },
        {
          any: [
            {
              all: [
                { id: 'plan-new-pump', field: 'pumpPlan', op: 'eq', value: 'new_pump', text: 'You plan a new pump.' },
                { id: 'new-pump-outside-dark-zone', field: 'inDarkZone', op: 'eq', value: false, text: 'A new pump is outside a dark zone. New stand-alone pumps are not allowed in a dark zone.' },
              ],
            },
            {
              all: [
                { id: 'plan-replace-diesel', field: 'pumpPlan', op: 'eq', value: 'replace_diesel', text: 'You plan to replace an existing diesel pump.' },
                {
                  any: [
                    { id: 'diesel-outside-dark-zone', field: 'inDarkZone', op: 'eq', value: false, text: 'The diesel pump is outside a dark zone.' },
                    { id: 'dark-zone-micro-irrigation', field: 'usesMicroIrrigation', op: 'eq', value: true, text: 'In a dark zone, a diesel pump may be converted only if you use micro-irrigation.' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  },
  provenance: {
    kind: 'official',
    scheme: 'PM-KUSUM',
    administeringBody: 'Ministry of New and Renewable Energy, through the State implementing agency',
    jurisdiction: NATIONAL,
    jurisdictionNote: 'Central scheme run by State implementing agencies in the States that take part. A State may add stricter conditions.',
    effectiveFromBasis: EFFECTIVE_FROM_BASIS,
    effectiveToBasis: 'A Lok Sabha answer of 29 July 2026 says the scheme timeline is extended till 31.03.2027, so these rules stop on 1 April 2027 (the end date is exclusive).',
    effectiveToCitation: kb('period'),
    lastVerifiedOn: OFFICIAL_PACKAGES_READ_ON,
    verificationStatus: 'needs_verification',
    linkedRecords: [
      { dataset: '#2499', recordId: KB },
      { dataset: '#2499', recordId: KP },
    ],
    catalogueServiceId: null,
    criteria: {
      'eligible-applicant-type': kb('who'),
      'irrigation-purpose': kb('purpose'),
      'no-grid-pump': kb('landCondition'),
      'not-pre-installed': kp('preInstalled'),
      'plan-new-pump': kb('pumpCondition'),
      'new-pump-outside-dark-zone': kb('darkZone'),
      'plan-replace-diesel': kb('pumpCondition'),
      'diesel-outside-dark-zone': kb('darkZone'),
      'dark-zone-micro-irrigation': kb('darkZone'),
    },
    questions: {
      applicantType: {
        kind: 'choice',
        label: 'Who is applying?',
        options: [
          { value: 'individual_farmer', label: 'An individual farmer' },
          { value: 'water_user_association', label: 'A Water User Association' },
          { value: 'community_cluster_irrigation', label: 'A community or cluster-based irrigation system' },
          { value: 'other', label: 'Someone else' },
        ],
      },
      forIrrigation: { kind: 'boolean', label: 'Is the pump for irrigation?' },
      gridPumpOnLand: { kind: 'boolean', label: 'Is there already a grid-connected agriculture pump on this land?' },
      systemAlreadyInstalled: { kind: 'boolean', label: 'Has the solar pump already been installed, or has installation started?' },
      pumpPlan: {
        kind: 'choice',
        label: 'What do you plan?',
        options: [
          { value: 'replace_diesel', label: 'Replace an existing diesel pump' },
          { value: 'new_pump', label: 'A new pump' },
        ],
      },
      inDarkZone: { kind: 'boolean', label: 'Is the land in an area declared a dark zone (over-used groundwater)?', help: 'The documents read do not define a dark zone or say who declares it. Choose "I do not know" if you are not sure; the agency will check.' },
      usesMicroIrrigation: { kind: 'boolean', label: 'Do you use micro-irrigation (drip or sprinkler)?' },
    },
    documents: [],
    documentsNote: 'The documents read do not list application documents. Ask your State implementing agency what to bring.',
    notes: [
      { id: 'capacity', text: 'Pumps up to 7.5 HP are the norm. A bigger pump may be allowed, but central assistance stays at the 7.5 HP level.', citation: kb('capacity') },
      { id: 'small-farmer-priority', text: 'Small and marginal farmers get priority when there are too many applicants. Priority is not a condition.', citation: kp('smallFarmerPriority') },
      { id: 'no-other-conditions-found', text: PM_KUSUM_NOT_FOUND_NOTE, citation: null },
      { id: 'sanction-first', text: 'Do not buy or install a pump before the State agency sanctions it. Systems already installed are not considered.', citation: kp('preInstalled') },
    ],
    fixtures: [
      { name: 'synthetic-diesel-outside-dark-zone', applicant: { applicantType: 'individual_farmer', forIrrigation: true, gridPumpOnLand: false, systemAlreadyInstalled: false, pumpPlan: 'replace_diesel', inDarkZone: false }, expected: 'meets_criteria' },
      { name: 'synthetic-diesel-dark-zone-drip', applicant: { applicantType: 'individual_farmer', forIrrigation: true, gridPumpOnLand: false, systemAlreadyInstalled: false, pumpPlan: 'replace_diesel', inDarkZone: true, usesMicroIrrigation: true }, expected: 'meets_criteria' },
      { name: 'synthetic-new-pump-dark-zone', applicant: { applicantType: 'water_user_association', forIrrigation: true, gridPumpOnLand: false, systemAlreadyInstalled: false, pumpPlan: 'new_pump', inDarkZone: true }, expected: 'does_not_meet_criteria' },
      { name: 'synthetic-grid-pump-on-land', applicant: { applicantType: 'individual_farmer', forIrrigation: true, gridPumpOnLand: true, systemAlreadyInstalled: false, pumpPlan: 'new_pump', inDarkZone: false }, expected: 'does_not_meet_criteria' },
      { name: 'synthetic-dark-zone-unknown', applicant: { applicantType: 'individual_farmer', forIrrigation: true, gridPumpOnLand: false, systemAlreadyInstalled: false, pumpPlan: 'new_pump' }, expected: 'needs_information' },
    ],
    translations: {
      hi: {
        title: 'पीएम-कुसुम घटक बी: स्टैंड-अलोन सौर पंप',
        criteria: {
          'eligible-applicant-type': 'आप एक व्यक्तिगत किसान, जल उपयोगकर्ता संघ, या सामुदायिक या क्लस्टर आधारित सिंचाई व्यवस्था हैं।',
          'irrigation-purpose': 'पंप सिंचाई के लिए लगाया जाएगा।',
          'no-grid-pump': 'जिस ज़मीन पर पंप लगेगा, वहाँ ग्रिड से जुड़ा कृषि पंप नहीं है।',
          'not-pre-installed': 'सौर पंप मंज़ूरी से पहले लगाया या लगाना शुरू नहीं किया गया है।',
          'plan-new-pump': 'आप नया पंप लगाना चाहते हैं।',
          'new-pump-outside-dark-zone': 'नया पंप डार्क ज़ोन के बाहर है। डार्क ज़ोन में नए स्टैंड-अलोन पंप की अनुमति नहीं है।',
          'plan-replace-diesel': 'आप मौजूदा डीज़ल पंप बदलना चाहते हैं।',
          'diesel-outside-dark-zone': 'डीज़ल पंप डार्क ज़ोन के बाहर है।',
          'dark-zone-micro-irrigation': 'डार्क ज़ोन में डीज़ल पंप तभी बदला जा सकता है जब आप सूक्ष्म सिंचाई का उपयोग करें।',
        },
        questions: {
          applicantType: {
            label: 'आवेदन कौन कर रहा है?',
            options: {
              individual_farmer: 'एक व्यक्तिगत किसान',
              water_user_association: 'जल उपयोगकर्ता संघ',
              community_cluster_irrigation: 'सामुदायिक या क्लस्टर आधारित सिंचाई व्यवस्था',
              other: 'कोई और',
            },
          },
          forIrrigation: { label: 'क्या पंप सिंचाई के लिए है?' },
          gridPumpOnLand: { label: 'क्या इस ज़मीन पर पहले से ग्रिड से जुड़ा कृषि पंप है?' },
          systemAlreadyInstalled: { label: 'क्या सौर पंप पहले ही लग चुका है, या लगाना शुरू हो गया है?' },
          pumpPlan: { label: 'आपकी योजना क्या है?', options: { replace_diesel: 'मौजूदा डीज़ल पंप बदलना', new_pump: 'नया पंप' } },
          inDarkZone: { label: 'क्या ज़मीन डार्क ज़ोन (भूजल का अधिक दोहन) घोषित क्षेत्र में है?', help: 'पढ़े गए दस्तावेज़ डार्क ज़ोन की परिभाषा नहीं देते। पक्का न हो तो "मुझे नहीं पता" चुनें; एजेंसी जाँच करेगी।' },
          usesMicroIrrigation: { label: 'क्या आप सूक्ष्म सिंचाई (ड्रिप या स्प्रिंकलर) का उपयोग करते हैं?' },
        },
        documentsNote: 'पढ़े गए दस्तावेज़ों में आवेदन के दस्तावेज़ों की सूची नहीं है। अपनी राज्य कार्यान्वयन एजेंसी से पूछें।',
        notes: {
          capacity: '7.5 HP तक के पंप सामान्य हैं। बड़ा पंप लग सकता है, पर केंद्रीय सहायता 7.5 HP के स्तर तक ही रहती है।',
          'small-farmer-priority': 'आवेदक अधिक होने पर छोटे और सीमांत किसानों को प्राथमिकता मिलती है। प्राथमिकता कोई शर्त नहीं है।',
          'no-other-conditions-found': 'पढ़े गए दस्तावेज़ों में कोई आय सीमा, जाति या वर्ग की शर्त, आयु सीमा या ज़मीन के आकार की सीमा नहीं मिली। राज्य अपनी शर्तें जोड़ सकते हैं, इसलिए अपनी राज्य एजेंसी से पूछें।',
          'sanction-first': 'राज्य एजेंसी की मंज़ूरी से पहले पंप न खरीदें और न लगाएँ। पहले से लगे सिस्टम पर विचार नहीं होता।',
        },
      },
    },
  },
};

// ---------------------------------------------------------------------------
// SBM-Urban 2.0: individual household toilet (#2540)
// ---------------------------------------------------------------------------

const SE = 'sbmu-ihhl-eligibility-and-construction';
const SA = 'sbmu-ihhl-application-verification-payment';
const SS = 'sbmu-status-and-grievance';
const se = (key) => citeFact('#2540', SE, key);
const sa = (key) => citeFact('#2540', SA, key);
const ss = (key) => citeFact('#2540', SS, key);

const sbmUrbanIhhl = {
  ruleSet: {
    id: 'sbmu-household-toilet',
    service: 'sbm-urban-household-toilet',
    version: 1,
    effectiveFrom: '2026-12-07',
    title: 'SBM-Urban 2.0: household toilet support',
    appealPath:
      'You can appeal in this app and an officer who did not make the decision reviews it. Your Urban Local Body verifies applications (Guidelines Section 5.1.5.4).',
    evidenceLabels: {},
    rule: {
      all: [
        { id: 'target-group', field: 'householdSituation', op: 'in', value: ['new_independent_household', 'migrated_new_household', 'uses_community_toilet', 'insanitary_latrine'], text: 'Your household is in the target group: a new independent household, a new household that moved to the town, a household that uses a community toilet and wants its own, or a household with an insanitary latrine.' },
        { id: 'no-earlier-toilet-funds', field: 'receivedToiletFundsBefore', op: 'eq', value: false, text: 'Your family has not received funds for a household toilet under an earlier scheme.' },
      ],
    },
  },
  provenance: {
    kind: 'official',
    scheme: 'Swachh Bharat Mission-Urban 2.0',
    administeringBody: 'Urban Local Bodies (municipalities), with States, UTs and the Ministry of Housing and Urban Affairs',
    jurisdiction: NATIONAL,
    jurisdictionNote: 'Urban Local Body (municipal) areas in every State and UT. The Urban Local Body selects households after its own gap analysis.',
    effectiveFromBasis: EFFECTIVE_FROM_BASIS,
    effectiveToBasis: 'Not set. The Cabinet approved the mission until 2025-26 (PIB, 12 Oct 2021). May and June 2026 PIB releases show it still being implemented, but no extension order was read. Confirm the mission period before approval.',
    effectiveToCitation: ss('cabinet'),
    lastVerifiedOn: OFFICIAL_PACKAGES_READ_ON,
    verificationStatus: 'needs_verification',
    extraOfficialHosts: { ...SBMU_EXTRA_HOSTS },
    linkedRecords: [
      { dataset: '#2540', recordId: SE },
      { dataset: '#2540', recordId: SA },
      { dataset: '#2540', recordId: SS },
    ],
    catalogueServiceId: null,
    criteria: {
      'target-group': se('targetGroup'),
      'no-earlier-toilet-funds': se('priorFunds'),
    },
    questions: {
      householdSituation: {
        kind: 'choice',
        label: 'Which describes your household?',
        options: [
          { value: 'new_independent_household', label: 'A new independent household' },
          { value: 'migrated_new_household', label: 'A new household that moved to this town or city' },
          { value: 'uses_community_toilet', label: 'We use a community toilet and want our own' },
          { value: 'insanitary_latrine', label: 'We have an insanitary latrine' },
          { value: 'has_own_sanitary_toilet', label: 'We already have our own sanitary toilet' },
          { value: 'other', label: 'None of these' },
        ],
      },
      receivedToiletFundsBefore: { kind: 'boolean', label: 'Has your family received money for a household toilet under any earlier scheme?' },
    },
    documents: [
      { id: 'aadhaar_linked_bank_account', label: 'A bank account linked to Aadhaar, for the incentive payment (this app never asks for account or Aadhaar numbers)', citation: sa('aadhaarSeeding') },
    ],
    documentsNote: 'The guideline does not list application documents. Ask your Urban Local Body.',
    notes: [
      { id: 'tenure', text: 'A land title is not a condition: households in authorised or unauthorised colonies and notified or non-notified slums are covered.', citation: se('tenure') },
      { id: 'ulb-selects', text: 'The Urban Local Body works out how many household toilets are needed and selects households.', citation: se('gapAnalysis') },
      { id: 'verification-time', text: 'The Urban Local Body should verify an application within 7 working days.', citation: sa('verification') },
      { id: 'apply-route', text: 'Apply through the UMANG app or the mSBM app, or ask the Urban Local Body office.', citation: sa('apply') },
      { id: 'mission-period', text: 'The mission was approved until 2025-26. 2026 government releases show it continuing, but no extension order was read. Ask your Urban Local Body whether applications are open.', citation: ss('review') },
    ],
    fixtures: [
      { name: 'synthetic-insanitary-latrine', applicant: { householdSituation: 'insanitary_latrine', receivedToiletFundsBefore: false }, expected: 'meets_criteria' },
      { name: 'synthetic-community-toilet-user', applicant: { householdSituation: 'uses_community_toilet', receivedToiletFundsBefore: false }, expected: 'meets_criteria' },
      { name: 'synthetic-funded-before', applicant: { householdSituation: 'migrated_new_household', receivedToiletFundsBefore: true }, expected: 'does_not_meet_criteria' },
      { name: 'synthetic-has-own-toilet', applicant: { householdSituation: 'has_own_sanitary_toilet', receivedToiletFundsBefore: false }, expected: 'does_not_meet_criteria' },
      { name: 'synthetic-funding-unknown', applicant: { householdSituation: 'new_independent_household' }, expected: 'needs_information' },
    ],
    translations: {
      hi: {
        title: 'स्वच्छ भारत मिशन-शहरी 2.0: घरेलू शौचालय सहायता',
        criteria: {
          'target-group': 'आपका परिवार लक्ष्य समूह में है: नया स्वतंत्र परिवार, शहर में आया नया परिवार, सामुदायिक शौचालय इस्तेमाल करने वाला परिवार जो अपना शौचालय चाहता है, या अस्वच्छ शौचालय वाला परिवार।',
          'no-earlier-toilet-funds': 'आपके परिवार को किसी पिछली योजना में घरेलू शौचालय के लिए पैसा नहीं मिला है।',
        },
        questions: {
          householdSituation: {
            label: 'आपके परिवार की स्थिति क्या है?',
            options: {
              new_independent_household: 'एक नया स्वतंत्र परिवार',
              migrated_new_household: 'इस शहर में आया एक नया परिवार',
              uses_community_toilet: 'हम सामुदायिक शौचालय इस्तेमाल करते हैं और अपना चाहते हैं',
              insanitary_latrine: 'हमारे पास अस्वच्छ शौचालय है',
              has_own_sanitary_toilet: 'हमारे पास पहले से अपना स्वच्छ शौचालय है',
              other: 'इनमें से कोई नहीं',
            },
          },
          receivedToiletFundsBefore: { label: 'क्या आपके परिवार को किसी पिछली योजना में घरेलू शौचालय के लिए पैसा मिला है?' },
        },
        documents: {
          aadhaar_linked_bank_account: 'प्रोत्साहन राशि के लिए आधार से जुड़ा बैंक खाता (यह ऐप कभी खाता या आधार नंबर नहीं माँगता)',
        },
        documentsNote: 'दिशानिर्देश में आवेदन के दस्तावेज़ों की सूची नहीं है। अपने नगर निकाय से पूछें।',
        notes: {
          tenure: 'ज़मीन का मालिकाना हक शर्त नहीं है: अधिकृत या अनधिकृत कॉलोनियों और अधिसूचित या गैर-अधिसूचित झुग्गियों के परिवार शामिल हैं।',
          'ulb-selects': 'नगर निकाय तय करता है कि कितने घरेलू शौचालय चाहिए और परिवारों का चयन करता है।',
          'verification-time': 'नगर निकाय को आवेदन की जाँच 7 कार्य दिवसों में करनी चाहिए।',
          'apply-route': 'UMANG ऐप या mSBM ऐप से आवेदन करें, या नगर निकाय कार्यालय से पूछें।',
          'mission-period': 'मिशन 2025-26 तक मंज़ूर था। 2026 की सरकारी विज्ञप्तियाँ इसे जारी दिखाती हैं, पर विस्तार का कोई आदेश नहीं पढ़ा गया। अपने नगर निकाय से पूछें कि आवेदन खुले हैं या नहीं।',
        },
      },
    },
  },
};

const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

/** The three converted packages. Each is { ruleSet, provenance }. */
export const OFFICIAL_POLICY_PACKAGES = deepFreeze([pmVishwakarma, pmKusumB, sbmUrbanIhhl]);

export function getOfficialPackage(service) {
  return OFFICIAL_POLICY_PACKAGES.find((p) => p.ruleSet.service === service) || null;
}
