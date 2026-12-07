/**
 * @file issue2440PmayGData.js
 * @description Versioned, source-grounded records for PMAY-G (Pradhan Mantri Awaas Yojana - Gramin) rural house assistance (#2440).
 *
 * Every fact is { value, quote, locator, sourceUrl, publishedOn, publicationBasis, lastVerifiedOn, caveat? }. Facts were read from
 * the official documents and pages named in sourceUrl on 2026-12-07:
 *  - "Framework for Implementation of PMAY-G (2022)" (Ministry of Rural Development), the guidelines PDF linked from pmayg.dord.gov.in.
 *    Printed page = PDF page - 13. The cover prints only the year, so the publication date is "not printed".
 *  - "SOP for conducting Self Survey and Assisted Survey on the Awaas+ 2024 mobile application", MoRD letter dated 27 Dec 2024.
 *  - two PIB releases of the Ministry of Rural Development (19 Nov 2024 and 1 Apr 2025).
 *  - the PMAY-G portal home page (prints "Last Updated: 26/11/2026"), its Contact Us page and its "Am I Eligible?" page (no date).
 * A fact whose wording in the 2022 Framework has since been revised carries a `caveat` and is shown as history, never as the current rule.
 * `publishedOn` is a calendar day or null when the source prints no date; a date is never guessed. State top-up amounts, per-State
 * instalment amounts and the status of each State's survey are not in any source read and are listed as unverified gaps.
 * Records are `pending_review`: a maintainer must approve them before any application window can be shown as open.
 */

export const VERIFIED_ON = '2026-12-07';

const SOURCES = Object.freeze({
  ffi: {
    url: 'https://pmayg.dord.gov.in/netiayHome/Uploaded/Guidelines-English_Book_Final.pdf',
    publishedOn: null,
    basis: 'Cover reads "(2022)"; no day or month is printed.',
  },
  sop: {
    url: 'https://dashboard.pmayg.dord.gov.in/netiay/awaasplus2.0_Doc/SOP_AwaasPlus2024.pdf',
    publishedOn: '2024-12-27',
    basis: 'Covering letter of Rural Housing Division is dated 27th December 2024.',
  },
  pib2024: {
    url: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2074713',
    publishedOn: '2024-11-19',
    basis: 'PIB release page prints "Posted On: 19 NOV 2024".',
  },
  pib2025: {
    url: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2117394',
    publishedOn: '2025-04-01',
    basis: 'PIB release page prints "Posted On: 01 APR 2025".',
  },
  home: {
    url: 'https://pmayg.dord.gov.in/',
    publishedOn: '2026-11-26',
    basis: 'Page footer prints "Last Updated: 26/11/2026"; individual blocks (circular titles) carry their own printed dates.',
  },
  contact: {
    url: 'https://pmayg.dord.gov.in/netiayHome/contact.aspx',
    publishedOn: null,
    basis: 'Contact Us page shows no publication or update date.',
  },
  eligibility: {
    url: 'https://pmayg.dord.gov.in/netiayHome/questions.html',
    publishedOn: null,
    basis: 'Page "PMAY-G Eligibility Questionnaire" shows no publication or update date.',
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
/** Framework fact. printed = printed page number; PDF page = printed + 13. */
const G = (value, quote, para, printed, extra) => make(SOURCES.ffi, value, quote, `${para}, printed p. ${printed} (PDF p. ${printed + 13})`, extra);
/** SOP fact with PDF page; body pages are printed 2 lower than the PDF page, the covering letter is PDF p. 1-2. */
const S = (value, quote, para, pdfPage) =>
  make(SOURCES.sop, value, quote, pdfPage >= 4 ? `${para}, printed p. ${pdfPage - 2} (PDF p. ${pdfPage})` : `${para}, PDF p. ${pdfPage}`);
const P24 = (value, quote, where) => make(SOURCES.pib2024, value, quote, where);
const P25 = (value, quote, where) => make(SOURCES.pib2025, value, quote, where);
const H = (value, quote, where) => make(SOURCES.home, value, quote, where);
const C = (value, quote, where) => make(SOURCES.contact, value, quote, where);
const E = (value, quote, where) => make(SOURCES.eligibility, value, quote, where);

const SUPERSEDED_EXCLUSION =
  'The Framework is dated 2022. The Ministry later reduced the exclusion criteria from 13 to 10 and raised the income limit to Rs 15,000 a month (PIB, 19 Nov 2024). Use the revised criteria for current checks; this 2022 list is shown for history only.';

/**
 * PMAY-G is a list-and-survey based scheme. No source read gives an application window, a deadline or an "applications open" notice,
 * and the portal does not describe a public first-come application. All records therefore report `not_announced`.
 */
const SCHEME_APPLICATION = Object.freeze({
  status: 'not_announced',
  opensOn: null,
  closesOn: null,
  noticeUrl: null,
  noticeDate: null,
  note:
    'PMAY-G is not a first-come application. Households are identified from the SECC 2011 / Awaas+ 2018 lists and the Awaas+ 2024 survey, verified by the Gram Sabha and an appellate committee. No source read states a deadline or an "applications open" notice. The portal home page (updated 26/11/2026) says survey enumeration is concluded, while portal circulars dated 10/09/2026 and 23/09/2026 give additional time for the Awaas+ 2024 survey in some States, so whether a survey is still running depends on the State: ask the Gram Panchayat or Block office.',
});

export const PMAY_G_RECORDS = [
  {
    id: 'pmay-g-scheme',
    name: 'PMAY-G (Pradhan Mantri Awaas Yojana - Gramin): who it is for and what it gives',
    kind: 'scheme',
    administeringBody: 'Ministry of Rural Development (Department of Rural Development), Government of India, with State/UT governments',
    academicYear: null,
    phase: { label: '2024-25 to 2028-29 (extension)', basis: 'PIB release of 1 Apr 2025 states the extension for FY 2024-25 to 2028-29.' },
    sourceUrl: SOURCES.ffi.url,
    publishedOn: null,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: null,
    benefitType: 'Government grant (unit assistance) paid in instalments by direct benefit transfer to the beneficiary\'s account for building a pucca house; plus convergence benefits. Not a loan.',
    application: SCHEME_APPLICATION,
    facts: {
      extension: P25(
        'The Union Cabinet approved extending PMAY-G for 5 more years (FY 2024-25 to 2028-29) to assist construction of 2 crore additional rural houses.',
        'extension of PMAY-G for 5 more years (FY 2024-25 to 2028-29)',
        'PIB 1 Apr 2025, first paragraph',
      ),
      notFirstCome: G(
        'Households are identified from housing-deprivation data (SECC 2011 and Awaas+ lists) and then verified by the Gram Sabha; this is not an open application for a house grant.',
        'housing deprivation parameters in the SECC 2011 data and Awaas+ lists will be used for identifying households and then verified by the Gram Sabhas',
        'Para 4.0',
        12,
      ),
      universe: G(
        'Eligible universe: all houseless households and households living in zero, one or two rooms with kutcha wall and kutcha roof, per SECC data, subject to the exclusion process; more can be drawn from the Awaas+ list.',
        'all the houseless and households living in zero, one or two room with kutcha wall and kutcha roof',
        'Para 4.1.1',
        12,
      ),
      automaticInclusion: G(
        'Automatic (compulsory) inclusion groups: households without shelter, destitute households living on alms, manual scavengers, Primitive Tribal Groups, legally released bonded labourers.',
        'CRITERIA FOR AUTOMATIC INCLUSION',
        'Annexure I',
        79,
      ),
      priorityOrder: G(
        'Priority within the eligible universe is by housing deprivation: houseless first, then zero, one and two rooms in that order, separately for SC/ST and Others. Compulsory-inclusion households rank first within each group.',
        'households will be prioritized based on houselessness, followed by the number of rooms',
        'Paras 4.2.1 and 4.2.2',
        12,
      ),
      deprivationScore: G(
        'Ties are broken by an equal-weight deprivation score: no adult aged 16-59; female-headed with no adult male aged 16-59; no literate adult above 25; a member with disability and no able-bodied adult; landless households living on manual casual labour.',
        'Households with no adult member between age 16 to 59',
        'Para 4.2.2 (list i-v)',
        13,
      ),
      tieBreak: G(
        'If scores tie, the Gram Sabha ranks households with: widows and next-of-kin of personnel killed in action; a member with leprosy, cancer or HIV; a single girl child; Forest Rights Act beneficiaries; transgender persons. This is a priority within the list, not a separate route in.',
        'Households with a single girl child.',
        'Para 4.4.2 (list i-v)',
        15,
      ),
      exclusionsRevised: P24(
        'Revised exclusion: the criteria were reduced from 13 to 10; ownership of a fishing boat or motorised two-wheeler was removed. Excluded: Kisan Credit Card limit Rs 50,000 or above; government employee or registered non-agricultural enterprise; monthly income above Rs 15,000 or paying income tax; owning a refrigerator, a landline phone or irrigated land above 2.5 acres.',
        'the exclusion criteria have been reduced from 13 to 10',
        'PIB 19 Nov 2024, section "Exclusion Criteria"',
      ),
      incomeThreshold: P24(
        'The monthly income threshold in the exclusion criteria was raised to Rs 15,000.',
        'the income threshold has been raised to ₹15,000 per month',
        'PIB 19 Nov 2024, section "Exclusion Criteria"',
      ),
      exclusionsFramework2022: G(
        'The 2022 Framework excluded: pucca roof/wall or more than 2 rooms (step 1), then any of 13 parameters: motorised vehicle or fishing boat; mechanised agricultural equipment; KCC of Rs 50,000+; a government employee; registered non-agricultural enterprise; a member earning over Rs 10,000 a month; income tax; professional tax; refrigerator; landline phone; and three irrigated-land tests.',
        'fulfilling any one of the 13 parameters listed below are automatically excluded',
        'Annexure I, Step 2',
        79,
        { caveat: SUPERSEDED_EXCLUSION, historical: true },
      ),
      portalSelfCheck: E(
        'The portal\'s own "Am I Eligible?" questionnaire asks about vulnerable conditions, rural residence, owning a pucca house, kutcha/houseless, vehicles, farm equipment, Kisan Credit Card, government job, registered enterprise, income above Rs 15,000 a month, income tax, professional tax, irrigated land (2.5 acres) and unirrigated land (5 acres). A pass only means the initial criteria are met and the portal redirects to its self-survey; it is not an approval.',
        'Is any member of your household earning more than ₹15,000 per month?',
        '"PMAY-G Eligibility Questionnaire", Q11; result messages at end of page',
      ),
      alreadyHousedRemoved: G(
        'Households that have since built a pucca house or got a house under another government scheme are ineligible and are removed from the waiting list through the Remand Module.',
        'Such households are ineligible for availing PMAY-G assistance',
        'Para 4.6.1',
        16,
      ),
      urbanBoundary: G(
        'A household in an area that has become urban (notified planning/development area) is eligible under PMAY-G only if its house was sanctioned before the area changed from rural to urban. Otherwise see PMAY-U 2.0 (issue #2441 records).',
        'only if the house has been sanctioned before the change in status of the area from rural to urban',
        'Para 4.6.3',
        17,
      ),
      unitAssistanceFramework: G(
        'Unit assistance in the 2022 Framework: Rs 1.20 lakh in plain areas and Rs 1.30 lakh in Hill States, North-Eastern States, Difficult Areas and IAP districts, for a pucca house.',
        'unit assistance of Rs.1.20 lakh in plain areas and 1.30 lakh in Hill states',
        'Para 5.1.1',
        18,
      ),
      unitAssistanceCurrent: P25(
        'Current as stated by the Ministry on 1 Apr 2025: Rs 1.20 lakh in plain areas and Rs 1.30 lakh in North-Eastern and hilly States (including the UTs of J&K and Ladakh).',
        'at present the unit assistance of Rs. 1.20 lakh in plain areas and Rs. 1.30 lakh',
        'PIB 1 Apr 2025, Awaas+ 2024 paragraph',
      ),
      fundingPattern: P25(
        'Centre-State funding is 60:40, 90:10 for North-Eastern and Himalayan States, and 100% Centre for UTs without legislature. This is how the cost is shared; the household receives the unit assistance amount.',
        'the rest of the States is 60:40',
        'PIB 1 Apr 2025, Awaas+ 2024 paragraph',
      ),
      stateTopUp: P25(
        'Some States/UTs add a top-up over the unit assistance. The release names no State and no amount, so any top-up amount is unverified here; ask the Block office or the State rural development department.',
        'Some of the States/UTs are also providing top-up financial support over and above unit assistance',
        'PIB 1 Apr 2025, Awaas+ 2024 paragraph',
      ),
      mgnrega: G(
        'In addition, up to 90/95 person-days of unskilled labour under MGNREGS during house construction.',
        'up to 90/95 persondays of unskilled labour during house construction is provided for under Mahatma Gandhi NREGS',
        'Para 5.1.2',
        18,
      ),
      toilet: G(
        'Houses sanctioned are also eligible for Rs 12,000 for a toilet from Swachh Bharat Mission (G), MGNREGS or another dedicated source.',
        'assistance of Rs. 12,000/- for the construction of a toilet',
        'Para 5.1.3',
        19,
      ),
      houseSpec: G(
        'Minimum house size is 25 square metres including a dedicated hygienic cooking area. A pucca house is one able to withstand normal wear for at least 30 years.',
        'The minimum size of a house is to be 25 square meter, including a dedicated area for hygienic cooking.',
        'Paras 5.1.4 and 5.1.1(d)',
        19,
      ),
      loanOption: G(
        'A beneficiary who wishes may be facilitated to take institutional finance of up to Rs 70,000. It is optional and is not part of the unit assistance.',
        'should be facilitated to avail institutional finance of up to Rs.70,000',
        'Para 6.2.6.1',
        29,
      ),
      houseTitle: G(
        'The house is allotted in the name of the woman or jointly in the husband\'s and wife\'s names, except for a widower, unmarried, separated or transgender person. A person selected under the disability quota gets it in their own name.',
        'Allotment of house shall be made in the name of the woman or jointly in the name of the husband and wife',
        'Para 5.3.2',
        20,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the PMAY-G Framework for Implementation (2022), the Awaas+ 2024 SOP, two PIB releases and the PMAY-G portal.' }],
  },
  {
    id: 'pmay-g-selection',
    name: 'PMAY-G beneficiary identification, Awaas+ 2024 survey, Gram Sabha verification and appeal',
    kind: 'process',
    administeringBody: 'Ministry of Rural Development; Gram Panchayat, Block Development Officer and State/UT governments',
    academicYear: null,
    sourceUrl: SOURCES.sop.url,
    publishedOn: '2024-12-27',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: null,
    application: SCHEME_APPLICATION,
    facts: {
      surveyPurpose: S(
        'The Awaas+ mobile app (launched 17 Sep 2024) is used to identify additional eligible rural households under the revised exclusion criteria. Fresh surveys are run by States/UTs to update the list.',
        'The list shall be updated after conducting fresh survey by the States/UTs.',
        'Covering letter, para 1',
        1,
      ),
      surveyChannels: S(
        'Surveys are done by pre-registered surveyors mapped to Gram Panchayats, and citizens can also do a self-survey with Aadhaar-based eKYC inside the official app.',
        'enables citizens to perform Aadhaar-based eKYC',
        'Covering letter, para 3',
        1,
      ),
      appRequirements: S(
        'The app works on Android phones only; any citizen with a valid Aadhaar can log in for a self-survey; only one self-survey can be done from one device.',
        'Only one self-survey can be done from one device.',
        'Para 2.1.2-2.1.3',
        6,
      ),
      selfSurveyAccess: S(
        'A member of the household or an authorised representative can do the self-survey; face-authentication eKYC using Aadhaar is the only way to log in. The survey is done in the village where the household lives.',
        'Self-survey to be done in the village where beneficiary is residing.',
        'Paras 2.2 and 2.3.3',
        6,
      ),
      beneficiaryChoice: S(
        'If the family has female members, a female member must be selected as the potential beneficiary; otherwise any member may be chosen.',
        'the female family member must be selected as the beneficiary',
        'Para 2.4.2',
        6,
      ),
      photos: S(
        'Photos of the existing house and the proposed site are captured geo-tagged and time-stamped, and are analysed with AI models to assess eligibility; the proposed site later sets a geo-fence.',
        'These photos are geo-tagged and timestamped to record their exact location and time',
        'Paras 2.7.2-2.7.4',
        7,
      ),
      declaration: S(
        'The household confirms a declaration of truth; if information is later found incorrect the household may be held responsible and face administrative action. Once finalised and uploaded, a survey cannot be changed.',
        'Once the survey is finalized and uploaded to the server, no further modifications can be made.',
        'Paras 2.9.1-2.9.3',
        8,
      ),
      incompleteEkyc: S(
        'A survey without completed beneficiary eKYC is "incomplete". e-KYC can be completed later through camp mode, a visit to the office or banking services.',
        'camp mode, beneficiary visits to the office, using banking services',
        'Paras 2.10 and 3.12.5',
        12,
      ),
      corroboration: S(
        'Every self-survey case must be corroborated by a designated Gram Panchayat surveyor, who cannot reject it. The outcome is sent to the applicant by SMS and shown in the app.',
        'All Self-Survey cases must be corroborated by a designated surveyor of the Gram Panchayat.',
        'Paras 2.12.1-2.12.5',
        8,
      ),
      checks: S(
        'Cases are randomly verified by a checker (10%), the BDO (5%) and a district official (2%); where corroboration deviates, 100% by the checker. Job-card details are validated before the list goes to the Gram Sabha.',
        'must randomly verify 10% of the cases',
        'Paras 2.13-2.14',
        9,
      ),
      finalApproval: S(
        'After Gram Sabha verification the list is reviewed by the appellate committee; final approval only follows its vetting.',
        'The final approval of the list will only be granted after it has been vetted by the appellate committee.',
        'Para 2.15.1',
        9,
      ),
      priorityLists: G(
        'Separate priority lists for SC, ST and Others are generated per Gram Panchayat from the programme MIS (AwaasSoft) and sent to the Gram Panchayat for Gram Sabha verification.',
        'Separate priority lists',
        'Para 4.3.1',
        13,
      ),
      gramSabhaVerification: G(
        'The Gram Sabha verifies the facts on which each household was found eligible and deletes households with wrong facts, a pucca house, a house under another scheme, permanent migration or death without a successor. Deleted names and reasons go in the minutes.',
        'will verify the facts based on which the household has been identified as eligible',
        'Para 4.4.1',
        14,
      ),
      listPublicity: G(
        'The Block Development Officer (Competent Authority) ensures the verified list is publicised in the Gram Panchayat for at least seven days.',
        'widely publicized within the Gram Panchayat for a minimum period of seven days',
        'Para 4.5.1',
        15,
      ),
      complaintWindow: G(
        'After publicity a fifteen-day window is given for complaints about deletion or change in ranking made without due procedure. Complaints may go through a village-level functionary or directly to the Competent Authority.',
        'a window period of fifteen days would be provided for submission of complaints regarding deletion or change in ranking',
        'Para 4.5.2',
        15,
      ),
      appellateCommittee: G(
        'A three-member Appellate Committee at district level (headed by the District Magistrate/Collector or nominee, with one non-official member) resolves complaints; procedure and timelines are set by each State.',
        'three-member Appellate Committee at the District level',
        'Para 4.5.3',
        16,
      ),
      permanentWaitList: G(
        'After appeals, the final Permanent Wait List with a distinct rank per household is put on the Gram Panchayat notice board and on the PMAY-G website.',
        'The list will be published on the notice board of the Gram Panchayat and advertised widely.',
        'Para 4.5.4',
        16,
      ),
      annualSelectList: G(
        'Each year\'s Annual Select List starts from the top of the approved Permanent Wait List and is limited to the target given to the Gram Panchayat. Being on the wait list does not guarantee a sanction in a given year.',
        'The Annual Select List shall begin with the top households in the approved Permanent Wait List',
        'Para 4.7.1',
        17,
      ),
      portalFlow: H(
        'The portal says that as survey enumeration is concluded, citizens can check eligibility, track their registration and verification status in the Permanent Wait List, and view sanction and payment outcomes.',
        'As survey enumeration is concluded, citizens can directly verify eligibility, track registered application status, and view payment outcomes.',
        'Home page, "Citizen Services & Progressive Journey" block',
      ),
      surveyCircular: H(
        'The home page lists a circular "Additional time to complete the Awaas+ 2024 household Survey" dated 23/09/2026 and another for "the State" dated 10/09/2026. The circulars\' text was not read, so which States are covered is unverified.',
        'Additional time to complete the Awaas+ 2024 household Survey',
        'Home page, "Circulars & Notifications" list',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial selection and survey record.' }],
  },
  {
    id: 'pmay-g-construction',
    name: 'PMAY-G sanction, instalments, geo-tagging and construction stages',
    kind: 'process',
    administeringBody: 'Block Development Officer / State rural development department with the Ministry of Rural Development',
    academicYear: null,
    sourceUrl: SOURCES.ffi.url,
    publishedOn: null,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: null,
    application: SCHEME_APPLICATION,
    facts: {
      siteTagging: G(
        'Before the sanction order, the BDO or block official captures through the AwaasApp a geo-referenced photo of the current house and a geo-tagged photo of the vacant land where the house is proposed.',
        'geo-tagged photograph of the vacant land on which the beneficiary proposes to construct the house',
        'Para 5.2.1',
        19,
      ),
      landless: G(
        'A landless beneficiary is to be provided land by the State (government or public land) with basic infrastructure such as road, water and electricity. This is a State action, not an automatic right to a plot.',
        'the State shall ensure that the beneficiary is provided land from the government land or any other land',
        'Para 5.2.2',
        19,
      ),
      registrationDetails: G(
        'When a household is registered from the select list, the bank account details, the nominee\'s name and the MGNREGS job card number must be entered; mobile number and Aadhaar are seeded with the beneficiary\'s consent where available. Enter them only through the official system.',
        'the details of bank account, name of the nominee, MGNREGS Job Card number have to be mandatorily entered',
        'Para 5.3.1',
        20,
      ),
      sanctionOrder: G(
        'After bank-account validation a sanction order with a distinct PMAY-G ID and QR code is generated, communicated by SMS; it can be collected from the Block Office or downloaded from the PMAY-G website using the PMAY-G ID.',
        'The beneficiary can either collect the sanction order from the Block Office or download it from the PMAY-G website',
        'Para 5.3.2',
        20,
      ),
      firstInstalment: G(
        'The first instalment is paid electronically to the registered bank or post office account within seven working days of the sanction order, with an SMS on transfer.',
        'within a week (7 working days) from the date of issue of sanction order',
        'Para 5.4.1',
        21,
      ),
      selfBuild: G(
        'The beneficiary builds the house or has it built under their supervision. No contractor should be engaged by the State; a Government department may not build it unless specially authorised.',
        'No contractor should be engaged by the State in construction of houses.',
        'Para 5.5.1',
        21,
      ),
      oldOrDisabled: G(
        'If the beneficiary is old, infirm or a person with disability and cannot build, the house is taken up under the rural mason training programme or with help from the Gram Panchayat or a ground functionary.',
        'taken up as a part of the rural mason training program',
        'Para 5.5.2',
        21,
      ),
      completionTime: G(
        'Construction should be completed within 12 months from the date of sanction.',
        'should be completed within 12 months from the date of sanction',
        'Para 5.6.2',
        22,
      ),
      stages: G(
        'The States/UTs decide the number of instalments (minimum 3) and the amount in each. Only seven stages exist: sanction, foundation, plinth, windowsill, lintel, roof cast, completed. The first instalment is paid at sanction.',
        'House construction can have only the following 7 stages/levels',
        'Paras 5.7.1-5.7.2',
        22,
      ),
      instalmentMapping: G(
        'The second instalment is mapped to the foundation or plinth stage and the third to the windowsill, lintel or roof-cast stage. The rupee amount of each instalment is set by the State each year and is not stated in the Framework.',
        'mapped to either Foundation or Plinth Level',
        'Para 5.7.3',
        22,
      ),
      stageProof: G(
        'Stage-wise construction progress is verified through geo-referenced, date- and time-stamped photographs captured by inspectors or by beneficiaries in the AwaasApp and uploaded to AwaasSoft.',
        'geo-referenced, date and time stamped',
        'Para 9.3.1.2',
        44,
      ),
      paymentTracking: H(
        'The portal lets a citizen track instalment payments sent to the bank account through DBT Fund Transfer Orders (FTO) and view the sanction outcome.',
        'Track instalment payments sent directly to your bank account via Direct Benefit Transfer (DBT) Fund Transfer Orders (FTO).',
        'Home page, "Citizen Services & Progressive Journey" step 3',
      ),
      aadhaarPayments: P25(
        'The Ministry states that payments are 100% Aadhaar-based and transferred directly to beneficiaries\' accounts. Aadhaar is entered only in the official app or portal, never on a third-party site.',
        '100% Aadhaar-Based Payments: Directly transferred to beneficiaries\' accounts.',
        'PIB 1 Apr 2025, Awaas+ 2024 paragraph',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial construction and instalment record.' }],
  },
  {
    id: 'pmay-g-help',
    name: 'PMAY-G help, corrections and grievance route',
    kind: 'help',
    administeringBody: 'Ministry of Rural Development; Gram Panchayat, Block and District grievance officers',
    academicYear: null,
    sourceUrl: SOURCES.contact.url,
    publishedOn: null,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: null,
    application: SCHEME_APPLICATION,
    facts: {
      grievanceLevels: G(
        'A grievance mechanism exists at Gram Panchayat, Block, District and State level, with a designated State official at each level. The official must dispose of a grievance within 15 days of receipt.',
        'for disposing off the grievance / complaint within a period of 15 days',
        'Paras 12.1-12.2',
        61,
      ),
      displayed: G(
        'The names, phone numbers and addresses of the grievance officials, the filing procedure and the escalation route are to be displayed in each Panchayat; people are to be made aware of CPGRAMS (pgportal.gov.in).',
        'should be clearly displayed in each Panchayat',
        'Para 12.3',
        61,
      ),
      cpgrams: G(
        'Complaints sent to the Ministry through CPGRAMS are forwarded to the State; the officers must send an Action Taken Report within one month, with intimation to the complainant.',
        'within one month of receipt of the complaint',
        'Para 12.4',
        61,
      ),
      ombudsperson: G(
        'States/UTs should use the MGNREGA Ombudsperson to dispose of grievances and irregularities reported under PMAY-G.',
        'Ombudsperson under MGNREGA to dispose of grievances',
        'Para 12.5',
        61,
      ),
      selectionAppeal: G(
        'For deletion or wrong ranking in the list, use the 15-day complaint window to the BDO (Competent Authority) and the district Appellate Committee (see the selection record).',
        'complaints regarding deletion or change in ranking',
        'Para 4.5.2',
        15,
      ),
      publicGrievanceLink: H(
        'The portal\'s "Public Grievance" link opens the central grievance portal https://pgportal.gov.in/ (CPGRAMS).',
        'Public Grievance',
        'Home page, top navigation',
      ),
      helpline: H(
        'PMAY-G helpdesk printed on the home page: toll-free 1800-11-6446 (Mon-Fri, 9:30 AM - 6:00 PM IST); direct phone 011-23063284; email support-pmayg@gov.in. The Contact Us page gives the same toll-free number for software, mobile app and registration issues.',
        'Toll-Free Helpline: 1800-11-6446',
        'Home page footer "Citizen Helpdesk & Support"; Contact Us page "PMAY-G Support"',
      ),
      pfmsSupport: C(
        'For bank validation, FTO processing and electronic payment issues the Contact Us page names PFMS support at helpdesk-pfms[at]gov[dot]in (written with [at] and [dot] on the page).',
        'For bank validation, FTO processing, and electronic payment issues.',
        'Contact Us page, "PFMS Support"',
      ),
      officialsDirectory: C(
        'The Contact Us page links a State/District officials directory for nodal contacts of all States and UTs. Individual office-holder numbers are not reproduced here because they change.',
        'Access nodal contact details across all States/UTs.',
        'Contact Us page, "State & District Officials"',
      ),
      eligibilityPageHelp: E(
        'If the portal self-check says a household does not appear eligible, it advises reviewing the official framework or contacting the Gram Panchayat / Block Development Office for clarification.',
        'contact your Gram Panchayat / Block Development Office for clarification',
        '"PMAY-G Eligibility Questionnaire", "Notice of Ineligibility"',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial help and grievance record.' }],
  },
];

/**
 * Ordered citizen journey. Each step lists the facts (recordId + field) it rests on; the service resolves them and withholds a step
 * whose facts are stale or unsourced. `where` says whether the step happens at an official office or in the official app.
 */
export const JOURNEY = [
  { order: 1, id: 'understand', title: 'Understand that this is a list-based scheme', where: 'read', refs: [['pmay-g-scheme', 'notFirstCome'], ['pmay-g-scheme', 'universe']] },
  { order: 2, id: 'self-check', title: 'Do the portal\'s own eligibility check (not an approval)', where: 'official portal', refs: [['pmay-g-scheme', 'portalSelfCheck'], ['pmay-g-scheme', 'exclusionsRevised']] },
  { order: 3, id: 'ask-gp', title: 'Ask the Gram Panchayat or Block office whether your State\'s survey is open and whether you are listed', where: 'Gram Panchayat / Block office', refs: [['pmay-g-selection', 'surveyCircular'], ['pmay-g-selection', 'portalFlow']] },
  { order: 4, id: 'survey', title: 'Self-survey on the official Awaas+ 2024 app or assisted survey by the Gram Panchayat surveyor', where: 'official app', refs: [['pmay-g-selection', 'surveyChannels'], ['pmay-g-selection', 'appRequirements'], ['pmay-g-selection', 'declaration']] },
  { order: 5, id: 'verification', title: 'Surveyor corroboration, checks and Gram Sabha verification', where: 'Gram Panchayat', refs: [['pmay-g-selection', 'corroboration'], ['pmay-g-selection', 'gramSabhaVerification']] },
  { order: 6, id: 'appeal', title: 'Use the 15-day complaint window if you were wrongly left out', where: 'BDO / Appellate Committee', refs: [['pmay-g-selection', 'complaintWindow'], ['pmay-g-selection', 'appellateCommittee']] },
  { order: 7, id: 'list', title: 'Permanent Wait List and Annual Select List', where: 'Gram Panchayat notice board / portal', refs: [['pmay-g-selection', 'permanentWaitList'], ['pmay-g-selection', 'annualSelectList']] },
  { order: 8, id: 'sanction', title: 'Registration, bank validation and sanction order', where: 'Block office / portal', refs: [['pmay-g-construction', 'registrationDetails'], ['pmay-g-construction', 'sanctionOrder']] },
  { order: 9, id: 'build', title: 'Build the house, geo-tag stages and receive instalments', where: 'your site / official app', refs: [['pmay-g-construction', 'stages'], ['pmay-g-construction', 'instalmentMapping'], ['pmay-g-construction', 'firstInstalment'], ['pmay-g-construction', 'completionTime']] },
  { order: 10, id: 'track', title: 'Track payments and seek help if stuck', where: 'official portal / helpline', refs: [['pmay-g-construction', 'paymentTracking'], ['pmay-g-help', 'helpline']] },
];

/** What each help topic points to. Routes only; nothing is submitted. */
export const HELP_ROUTES = {
  not_in_list: ['pmay-g-selection:portalFlow', 'pmay-g-selection:complaintWindow', 'pmay-g-help:displayed'],
  wrongly_deleted: ['pmay-g-selection:complaintWindow', 'pmay-g-selection:appellateCommittee', 'pmay-g-scheme:alreadyHousedRemoved'],
  survey_ekyc_problem: ['pmay-g-selection:incompleteEkyc', 'pmay-g-help:helpline'],
  sanction_not_received: ['pmay-g-construction:sanctionOrder', 'pmay-g-help:grievanceLevels', 'pmay-g-help:publicGrievanceLink'],
  instalment_not_received: ['pmay-g-construction:paymentTracking', 'pmay-g-help:pfmsSupport', 'pmay-g-help:grievanceLevels'],
  contractor_or_payment_demand: ['pmay-g-construction:selfBuild', 'pmay-g-help:cpgrams', 'pmay-g-help:ombudsperson'],
  grievance_unresolved: ['pmay-g-help:grievanceLevels', 'pmay-g-help:cpgrams', 'pmay-g-help:publicGrievanceLink'],
};

/**
 * Items the sources name as needed, and items no source names. `onlyIn` says where it may be entered; the guide never collects any of
 * these. `status: 'unverified'` means no source read lists the item, so it is never shown as a requirement.
 */
export const DOCUMENTS = [
  { item: 'Details of all household members (names, mobile numbers, socio-economic details; Aadhaar numbers entered by the household in the app)', stage: 'survey', onlyIn: 'official Awaas+ 2024 app', ref: 'pmay-g-selection:surveyChannels', status: 'named_in_source', note: 'SOP para 2.4.1 says the first part of the survey gathers these for all household members.' },
  { item: 'Aadhaar-based face authentication (eKYC) of the potential beneficiary', stage: 'survey', onlyIn: 'official Awaas+ 2024 app', ref: 'pmay-g-selection:incompleteEkyc', status: 'named_in_source', note: 'If eKYC fails, the SOP routes the household to camps, the office or banking services.' },
  { item: 'Geo-tagged photos of the existing house and the proposed site', stage: 'survey', onlyIn: 'official Awaas+ 2024 app', ref: 'pmay-g-selection:photos', status: 'named_in_source', note: 'Captured by the app, not scanned documents.' },
  { item: 'Bank or post office account for payment', stage: 'sanction', onlyIn: 'official portal / Block office', ref: 'pmay-g-construction:registrationDetails', status: 'named_in_source', note: 'Entry at survey stage is optional per SOP para 2.6.1; it is validated before the sanction order.' },
  { item: 'Name of a nominee', stage: 'sanction', onlyIn: 'official portal / Block office', ref: 'pmay-g-construction:registrationDetails', status: 'named_in_source', note: '' },
  { item: 'MGNREGS job card number', stage: 'sanction', onlyIn: 'official portal / Block office', ref: 'pmay-g-construction:registrationDetails', status: 'named_in_source', note: 'The SOP says job-card details are validated before the Gram Sabha list.' },
  { item: 'Land ownership or site documents', stage: 'sanction', onlyIn: 'Block office', ref: null, status: 'unverified', note: 'The sources read name a geo-tagged photo of the site and land provision for the landless, but no land-document list. Ask the Block office; no document is shown as required.' },
  { item: 'Income certificate or BPL card', stage: 'survey', onlyIn: null, ref: null, status: 'unverified', note: 'Selection is by housing-deprivation data and exclusion criteria; no source read asks for an income certificate.' },
];

/** Warning text shown wherever the guide is shown. */
export const FRAUD_WARNING =
  'Civic Help Setu does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee, and cannot apply for you or approve anything. Use only the official PMAY-G portal (pmayg.dord.gov.in), the official Awaas+ 2024 app and your Gram Panchayat or Block office. No agent, sarpanch or cyber cafe can sell a house or a place on the list; report any demand for money.';
