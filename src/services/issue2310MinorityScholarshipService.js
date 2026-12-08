/**
 * Minority-student scholarship explainer: legacy Ministry of Minority Affairs (MOMA) schemes and what changed (#2310).
 *
 * The explainer separates what official pages say has CLOSED or CHANGED from what is still listed by the Ministry.
 * No current guideline, income ceiling, rate or application date for the Ministry's scholarships could be read, and
 * the National Scholarship Portal listing for 2026-27 shows no Ministry of Minority Affairs scheme. Those facts are
 * therefore left unknown and the guide says so; nothing is written from memory.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';
const PIB_MAR_2023 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1909893';
const PIB_DEC_2022 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1881893';
const PIB_JUL_2024 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2039765';
const PIB_AUG_2024 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2042761';
const PIB_MAR_2025 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2114427';
const MANF_NOTICE = 'https://www.minorityaffairs.gov.in/WriteReadData/RTF1984/1736920570.pdf';
const MOMA_PRE_PAGE = 'https://www.minorityaffairs.gov.in/show_content.php?lang=1&level=1&ls_id=777&lid=825';
const MOMA_POST_PAGE = 'https://www.minorityaffairs.gov.in/show_content.php?lang=1&level=1&ls_id=776&lid=826';
const MOMA_MCM_PAGE = 'https://www.minorityaffairs.gov.in/show_content.php?lang=1&level=1&ls_id=775&lid=827';
const MOMA_MANF_PAGE = 'https://www.minorityaffairs.gov.in/show_content.php?lang=1&level=1&ls_id=625&lid=107';
const MOMA_PRE_OLD_GUIDELINE = 'https://www.minorityaffairs.gov.in/WriteReadData/RTF1984/1671796205.pdf';
const SANSAD_REPLY = 'https://eparlib.sansad.in/bitstream/123456789/979463/1/AU4664.pdf';

const answer = (v) => (v === true || v === false ? v : undefined);
const COVERED_ROUTES = ['class-9-10', 'post-matric', 'merit-cum-means'];
const CLOSED_ROUTES = ['class-1-8', 'manf-fellowship'];

/** What official pages say has closed or changed. Each entry names its sources; `replacedBy` is only what an official page states. */
export const LEGACY_MINORITY_SCHEMES = Object.freeze([
  {
    id: 'pre-matric-class-1-8',
    route: 'class-1-8',
    name: 'Pre-Matric Scholarship, Classes I to VIII',
    status: 'discontinued',
    effectiveFrom: '2022-23',
    whatChanged: 'Coverage of classes I to VIII was discontinued from 2022-23 and the scheme was harmonised with identical scholarship schemes of other Central Government Ministries. Only students in classes IX and X are covered.',
    reason: 'The Right to Education Act, 2009 provides free and compulsory elementary education (classes I to VIII) to every child.',
    replacedBy: [],
    replacementNote: 'The sources name no successor scheme. They point to free and compulsory elementary education under the RTE Act.',
    sources: Object.freeze([{ url: PIB_MAR_2023, label: 'Rajya Sabha reply, PIB 23 March 2023' }, { url: PIB_AUG_2024, label: 'Lok Sabha reply, PIB 7 August 2024' }]),
  },
  {
    id: 'maulana-azad-national-fellowship',
    route: 'manf-fellowship',
    name: 'Maulana Azad National Fellowship (MANF)',
    status: 'discontinued',
    effectiveFrom: '2022-23',
    whatChanged: 'The Government decided to discontinue the MANF scheme from 2022-23 onward. Existing MANF fellows continue to receive the fellowship till the end of their tenure, subject to the extant guidelines. Funds were reduced only to meet committed liabilities.',
    reason: 'The scheme overlaps with other fellowship schemes for higher education.',
    replacedBy: [
      'Junior Research Fellowship (JRF) scheme of UGC and CSIR, open to candidates of all social categories and communities including minorities',
      'National Fellowship Schemes for Scheduled Castes and OBCs of the Ministry of Social Justice and Empowerment',
      'National Fellowship Scheme for Scheduled Tribes of the Ministry of Tribal Affairs',
    ],
    replacementNote: 'These are the schemes the Ministry names as covering minority students after MANF closed. They have their own rules; this guide does not describe them.',
    sources: Object.freeze([
      { url: MANF_NOTICE, label: 'Ministry of Minority Affairs notice on discontinuation of MANF from 2022-23' },
      { url: PIB_JUL_2024, label: 'Lok Sabha reply, PIB 31 July 2024' },
      { url: PIB_AUG_2024, label: 'Lok Sabha reply, PIB 7 August 2024' },
      { url: PIB_DEC_2022, label: 'Lok Sabha reply, PIB 8 December 2022' },
    ]),
  },
  {
    id: 'technical-courses-moved-to-post-matric',
    route: 'merit-cum-means',
    name: 'Merit-cum-Means scholarship: reach narrowed to listed institutions',
    status: 'restructured',
    effectiveFrom: null,
    whatChanged: 'To rationalise courses and institutions, all technical and professional courses at UG and PG level, except at the listed institutes, were brought under the Post-Matric scheme. The Merit-cum-Means scholarship covers only the top listed institutions.',
    reason: 'Rationalisation of the distribution of courses and institutions, as stated in the reply.',
    replacedBy: ['Post-Matric Scholarship Scheme of the Ministry of Minority Affairs, for technical and professional courses outside the listed institutes'],
    replacementNote: 'The reply gives no effective year for this change.',
    sources: Object.freeze([{ url: PIB_AUG_2024, label: 'Lok Sabha reply, PIB 7 August 2024' }]),
  },
]);

/** Still named by official pages, but with no current guideline, rate or date read. */
export const LISTED_MINORITY_SCHEMES = Object.freeze([
  { id: 'pre-matric-class-9-10', route: 'class-9-10', name: 'Pre-Matric Scholarship Scheme (classes IX and X only)', status: 'listed, current-year status not confirmed' },
  { id: 'post-matric', route: 'post-matric', name: 'Post-Matric Scholarship Scheme', status: 'listed, current-year status not confirmed' },
  { id: 'merit-cum-means', route: 'merit-cum-means', name: 'Merit-cum-Means based Scholarship Scheme (listed institutions)', status: 'listed, current-year status not confirmed' },
]);

export const MINORITY_SCHEME = Object.freeze({
  id: 'moma-minority-scholarships',
  name: 'Ministry of Minority Affairs scholarships for notified minority communities (Pre-Matric classes IX and X, Post-Matric, Merit-cum-Means)',
  version: 1,
  administeredBy: 'Ministry of Minority Affairs. The Ministry\'s pages describe schemes for the six centrally notified minority communities, run through the State and Union Territory governments',
  portal: 'National Scholarship Portal (scholarships.gov.in) and the Ministry of Minority Affairs pages',
  applyOn: 'the official portal named in a current notice',
  decidedBy: 'the Ministry of Minority Affairs, which works through State and Union Territory governments',
  applyStep: 'Open status for these schemes was not confirmed from any current notice, so do not apply anywhere yet. Read the Ministry of Minority Affairs scheme page for a current notice and use only the portal that notice names.',
  renewStep: 'No current renewal procedure was read. Read the Ministry of Minority Affairs scheme page for a current notice and use only the portal that notice names.',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'Only the guidelines the Ministry itself labels "(old)" are on its pages; no current guideline was read',
  guidelineIsCurrent: false,
  cycle: null,
  sources: Object.freeze([
    { label: 'Ministry of Minority Affairs: Pre-Matric Scholarship Scheme page', url: MOMA_PRE_PAGE, readOn: '2026-12-05' },
    { label: 'Ministry of Minority Affairs: Post-Matric Scholarship Scheme page', url: MOMA_POST_PAGE, readOn: '2026-12-05' },
    { label: 'Ministry of Minority Affairs: Merit-cum-Means Scholarship Scheme page', url: MOMA_MCM_PAGE, readOn: '2026-12-05' },
    { label: 'Ministry of Minority Affairs: Maulana Azad National Fellowship page', url: MOMA_MANF_PAGE, readOn: '2026-12-05' },
    { label: 'Ministry notice discontinuing MANF from 2022-23', url: MANF_NOTICE, readOn: '2026-12-05' },
    { label: 'PIB, 23 March 2023: Pre-Matric classes I to VIII and MANF discontinued', url: PIB_MAR_2023, readOn: '2026-12-05' },
    { label: 'PIB, 7 August 2024: Pre-Matric only classes IX and X; technical courses and Merit-cum-Means', url: PIB_AUG_2024, readOn: '2026-12-05' },
    { label: 'PIB, 24 March 2025: Pre-Matric, Post-Matric and Merit-cum-Means listed under the Prime Minister\'s New 15 Point Programme', url: PIB_MAR_2025, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal (no Ministry of Minority Affairs scheme in the 2026-27 listing)', url: NSP_LISTING, readOn: '2026-12-05' },
    { label: 'Old Pre-Matric guideline on the Ministry page (undated, labelled old)', url: MOMA_PRE_OLD_GUIDELINE, readOn: '2026-12-05' },
    { label: 'Lok Sabha reply on minority scholarships (could not be opened)', url: SANSAD_REPLY, readOn: null },
  ]),
  criteria: Object.freeze([
    {
      id: 'stage-still-covered',
      label: 'The student is at a stage the Ministry still lists: class IX or X, post-matric study, or a listed institution under Merit-cum-Means',
      test: (p) => (COVERED_ROUTES.includes(p.route) ? true : CLOSED_ROUTES.includes(p.route) ? false : undefined),
      source: `${PIB_AUG_2024}; ${PIB_MAR_2023}; ${MANF_NOTICE}`,
      whenNotMet: 'Classes I to VIII and the Maulana Azad National Fellowship are discontinued. See the legacy list for what the Ministry says covers these students now.',
      whenUnknown: 'Choose the stage: classes IX and X, post-matric, Merit-cum-Means, classes I to VIII, or fellowship.',
    },
    {
      id: 'notified-community',
      label: 'The student belongs to a minority community notified by the Government (check the notified list)',
      test: (p) => answer(p.inNotifiedCommunity),
      source: `${PIB_AUG_2024}; ${MOMA_PRE_OLD_GUIDELINE} section 5`,
      whenNotMet: 'These schemes are for the six centrally notified minority communities only.',
      whenUnknown: 'The old guideline names Muslims, Sikhs, Christians, Buddhists, Jains and Zoroastrians (Parsis), notified under Section 2 (c) of the National Commission for Minorities Act, 1992. The guide does not ask which one and keeps no certificate.',
    },
    {
      id: 'listed-institution',
      label: 'For Merit-cum-Means only: the institution is one of the listed institutions',
      test: (p) => (p.route === 'merit-cum-means' ? answer(p.institutionListed) : COVERED_ROUTES.includes(p.route) ? true : undefined),
      source: PIB_AUG_2024,
      whenNotMet: 'Merit-cum-Means covers only the top listed institutions. Technical and professional UG and PG courses elsewhere were brought under the Post-Matric scheme.',
      whenUnknown: 'Check the list of institutions on the Ministry page.',
    },
    {
      id: 'income-ceiling',
      label: 'Family income is within the ceiling in the current guideline (not confirmed)',
      test: () => undefined,
      source: MOMA_PRE_PAGE,
      whenNotMet: 'Not used.',
      whenUnknown: 'No current guideline was read, so no ceiling is shown. The guidelines on the Ministry pages are labelled old. Check the current notice before relying on any figure.',
    },
    {
      id: 'marks-condition',
      label: 'The minimum marks in the previous examination, if the current guideline sets one (not confirmed)',
      test: () => undefined,
      source: MOMA_POST_PAGE,
      whenNotMet: 'Not used.',
      whenUnknown: 'No current guideline was read, so no marks rule is shown. Check the current notice.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'unlisted', label: 'No current document checklist was read. Use the checklist on the official application form', issuedBy: null, source: MOMA_POST_PAGE },
    ],
    renewal: [
      { id: 'unlisted', label: 'No current renewal procedure was read. Use the renewal form on the official portal', issuedBy: null, source: MOMA_POST_PAGE },
    ],
  }),
  warnings: Object.freeze([
    'The National Scholarship Portal listing for 2026-27, read on 2026-12-05, shows no scheme of the Ministry of Minority Affairs. Whether these scholarships are open this year is not confirmed from any page read.',
    'The guidelines on the Ministry\'s own pages are labelled "(old)". No current income ceiling, marks rule, rate or date is shown because none was read.',
    'The Prime Minister\'s New 15 Point Programme list of March 2025 still names the Pre-Matric, Post-Matric and Merit-cum-Means scholarships. That list is not an application notice.',
    'Apply only through the official portal named in a current notice. Never share a password or an OTP, and never pay an agent.',
    'No guide can tell you if you will receive a scholarship. The number of scholarships is limited and decided by the authorities.',
  ]),
  award() {
    return {
      components: [],
      amountPerYearRupees: null,
      maxYears: null,
      note: 'No amounts are shown. The rates on the Ministry pages are in guidelines labelled old, and no current rates were read.',
      source: MOMA_POST_PAGE,
    };
  },
  supersedes: Object.freeze(LEGACY_MINORITY_SCHEMES.map((s) => ({ name: s.name, note: s.whatChanged, source: s.sources[0].url }))),
  history: Object.freeze([]),
});

/** The legacy explainer: what closed or changed, and what is still only listed. */
export function explainMinorityScholarships() {
  return {
    asOf: MINORITY_SCHEME.lastVerifiedOn,
    legacy: LEGACY_MINORITY_SCHEMES,
    stillListed: LISTED_MINORITY_SCHEMES,
    caveat: 'Current-year rules, rates and dates for the listed schemes were not found in any official document read. Nothing here is a decision.',
    sources: MINORITY_SCHEME.sources,
  };
}

/** What the sources say about a closed or changed route, or null for a route that is still listed or unknown. */
export function legacyFor(route) {
  return LEGACY_MINORITY_SCHEMES.find((s) => s.route === route && s.status === 'discontinued') ?? null;
}

export function guideMinority(profile, options) {
  const journey = guideJourney(MINORITY_SCHEME, profile, options);
  return { ...journey, legacy: legacyFor(profile?.route) };
}

export { portalFallback, printableChecklist };
