/**
 * @file courseModeScholarshipRules.js
 * @description Researched coverage records for issue #2340: what each official scheme document says about diploma, integrated
 * and lateral-entry students (eligibility, how the entry year is treated, continuation/renewal).
 *
 * Method: each source PDF was downloaded from the official https URL and its text read on 2026-12-05. A record states only what
 * the cited clause says. Where the document does not address a course mode the record is `ruleStatus: 'not-stated'`; nothing is
 * inferred from another scheme. `quote` is a short verbatim extract so a reviewer can check the clause without trusting the
 * paraphrase.
 *
 * Provenance fields (see issue2340CourseModeScholarshipGuide.js):
 *  - publishedOn / publishedOnBasis: 'printed' (day on the document), 'printed-month-only' (document shows only month and year;
 *    the 1st is used as a placeholder day) or 'not-printed' (the document carries no publication date; publishedOn is omitted
 *    and `academicYear` is what the document itself states).
 *  - documentTitle, clause (clause/section/question locator and PDF page), lastVerifiedOn (2026-12-05), status.
 *
 * Limits that apply to every record: the text was read, but whether a newer notice supersedes the document was only checked
 * where noted. Amounts are not recorded because they change by cycle and are not needed for course-mode eligibility.
 */

export const COURSE_MODE_RULES_VERIFIED_ON = '2026-12-05';

const V = COURSE_MODE_RULES_VERIFIED_ON;
const OFFICIAL = 'official-verified';

// ---- source documents (all https, official domains) ----
const SRC = Object.freeze({
  PRAGATI_DEGREE: {
    sourceUrl: 'https://www.aicte.gov.in/sites/default/files/stdc/Pragati/AICTE%20Pragati%20Scheme%20Guidelines_Degree.pdf',
    documentTitle: 'Guidelines for AICTE Pragati Scholarship Scheme for Girl Students (Degree), June 2021',
    publishedOn: '2021-06-01', publishedOnBasis: 'printed-month-only',
  },
  PRAGATI_DIPLOMA: {
    sourceUrl: 'https://www.aicte.gov.in/sites/default/files/stdc/Pragati/AICTE%20Pragati%20Scheme%20Guidelines_Diploma.pdf',
    documentTitle: 'Guidelines for AICTE Pragati Scholarship Scheme for Girl Students (Diploma), June 2021',
    publishedOn: '2021-06-01', publishedOnBasis: 'printed-month-only',
  },
  PRAGATI_FAQ: {
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_2010_F.pdf',
    documentTitle: 'Pragati Scholarship Scheme Frequently Asked Questions (appendix forms name academic year 2021-22)',
    publishedOnBasis: 'not-printed',
  },
  SAKSHAM_DEGREE: {
    sourceUrl: 'https://www.aicte.gov.in/sites/default/files/stdc/AICTE%20Saksham%20Scheme%20Guidelines_Degree.pdf',
    documentTitle: 'Guidelines for AICTE Saksham Scholarship Scheme for Specially-Abled Student (Degree), July 2021',
    publishedOn: '2021-07-01', publishedOnBasis: 'printed-month-only',
  },
  SAKSHAM_DIPLOMA: {
    sourceUrl: 'https://www.aicte.gov.in/sites/default/files/stdc/AICTE%20Saksham%20Scheme%20Guidelines_Diploma.pdf',
    documentTitle: 'Guidelines for AICTE Saksham Scholarship Scheme for Specially-Abled Student (Diploma), July 2021',
    publishedOn: '2021-07-01', publishedOnBasis: 'printed-month-only',
  },
  SWANATH: {
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_3038_G.pdf',
    documentTitle: 'Guidelines for AICTE Swanath Scholarship Scheme for Students, May 2025',
    publishedOn: '2025-05-01', publishedOnBasis: 'printed-month-only',
  },
  PMSS: {
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/warb/G_1197_3001.pdf',
    documentTitle: 'PM Scholarship Scheme for wards of CAPFs, Assam Rifles and State/UT Police, Ministry of Home Affairs: revised guidelines for academic year 2022-23',
    publishedOnBasis: 'not-printed',
  },
  PMS_SC: {
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/Manipur_state_scheme/manipur_3032_G.pdf',
    documentTitle: 'Guidelines, Post Matric Scholarships to Students belonging to Scheduled Castes for Studies in India (2020-21 to 2025-26), March 2021',
    publishedOn: '2021-03-01', publishedOnBasis: 'printed-month-only',
  },
  DEPD: {
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/DEPDGuidelines_1.pdf',
    documentTitle: 'Revised guidelines, Central Sector Umbrella Scheme "Scholarships for Students with Disabilities", Office Memorandum dated 25 September 2024',
    publishedOn: '2024-09-25', publishedOnBasis: 'printed',
  },
  CSSS: {
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/CSSS_GUIDLINES_07022024_updated.pdf',
    documentTitle: 'PM-USP Yojana guidelines, Central Sector Scheme of Scholarship for College and University Students (applicable for academic year 2022-23 onwards)',
    publishedOnBasis: 'not-printed',
  },
  INSPIRE_SHE: {
    sourceUrl: 'https://www.online-inspire.gov.in/Content/SHEPostofferImplementationGuidelines2024.pdf',
    documentTitle: 'INSPIRE-SHE Post-Offer Implementation Guidelines for Scholarship Holders (file name carries 2024)',
    publishedOnBasis: 'not-printed',
  },
  MCM: {
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/MoMA_MCM_2018-20.pdf',
    documentTitle: "Scheme of 'Merit cum Means based Scholarship' for students belonging to minority communities (scheme period 2017-18 to 2019-20)",
    publishedOnBasis: 'not-printed',
  },
});

let n = 0;
function rec(schemeId, schemeName, courseMode, entryPoint, ruleStatus, src, academicYear, clause, statement, extra = {}) {
  n += 1;
  const { quote, continuationNote, corroboration, limitations, benefitKind = 'scholarship' } = extra;
  const { sourceUrl, documentTitle, publishedOn, publishedOnBasis } = src;
  const provenance = { sourceUrl, documentTitle, clause, publishedOnBasis, lastVerifiedOn: V, status: OFFICIAL };
  if (publishedOn) provenance.publishedOn = publishedOn;
  return Object.freeze({
    id: `r${String(n).padStart(2, '0')}:${schemeId}:${courseMode}:${entryPoint}`,
    schemeId, schemeName, courseMode, entryPoint, ruleStatus, benefitKind, statement,
    ...(continuationNote ? { continuationNote } : {}),
    ...(quote ? { quote } : {}),
    ...(corroboration ? { corroboration } : {}),
    ...(limitations ? { limitations } : {}),
    academicYear, provenance: Object.freeze(provenance), version: 1, changeLog: Object.freeze([]),
  });
}

const PRAGATI = 'aicte_pragati';
const PRAGATI_N = 'AICTE Pragati Scholarship Scheme (girl students)';
const SAKSHAM = 'aicte_saksham';
const SAKSHAM_N = 'AICTE Saksham Scholarship Scheme (specially-abled students)';
const SWANATH = 'aicte_swanath';
const SWANATH_N = 'AICTE Swanath Scholarship Scheme';
const PMSS = 'pmss_capf';
const PMSS_N = 'Prime Minister\'s Scholarship Scheme for wards of CAPFs, Assam Rifles and State/UT Police (MHA)';
const SC = 'sch_post_matric_sc_st';
const SC_N = 'Post Matric Scholarship for Scheduled Castes (PMS-SC)';
const PWD = 'depd_post_matric_pwd';
const PWD_N = 'Post Matric Scholarship for Students with Disabilities (DEPwD umbrella scheme)';
const CSSS = 'pmusp_csss';
const CSSS_N = 'PM-USP Central Sector Scheme of Scholarship for College and University Students';
const SHE = 'sch_inspire_dst';
const SHE_N = 'INSPIRE Scholarship for Higher Education (SHE)';
const MCM = 'sch_merit_cum_means_minorities';
const MCM_N = 'Merit-cum-Means Scholarship for minority students (Ministry of Minority Affairs)';

const AICTE_LIMIT = 'The aicte.gov.in notification of 19.06.2026 for A.Y. 2026-27 points students to the scheme guidelines on the AICTE website. This document is the version hosted there, but the notification\'s own text does not state that these clauses are unchanged for 2026-27.';

export const COURSE_MODE_SCHOLARSHIP_RULES = Object.freeze([
  // ===================== AICTE Pragati =====================
  rec(PRAGATI, PRAGATI_N, 'lateral_entry', 'lateral_second_year', 'stated', SRC.PRAGATI_DEGREE, '2021-22',
    'Cl. 2.0(1), 4.0(1), 10.0, PDF pp. 2-3',
    'A girl admitted to the second year of a Degree level course through lateral entry in an AICTE-approved institution is eligible. The scholarship runs for a maximum of 3 years for second-year lateral entrants (4 years for first-year admits). It is renewed each year on a promotion or passing certificate through the National Scholarship Portal; a student who fails to be promoted forfeits it.',
    { quote: 'Second year of Degree level course through lateral entry in any of the AICTE approved Institution of respective year.',
      continuationNote: 'Renewal (cl. 10.0): passing certificate or marksheet with a letter from the Head of the Institution, submitted on the portal. Failing to get promoted to the next class/level forfeits the scholarship.',
      corroboration: [{ sourceUrl: SRC.PRAGATI_FAQ.sourceUrl, clause: 'FAQ Q.22 and Appendix-IV: a diploma certificate and marksheet are uploaded for lateral entry to Degree level; the promotion certificate form names "2nd year/ 3rd year (Lateral Entry)"' }],
      limitations: AICTE_LIMIT }),
  rec(PRAGATI, PRAGATI_N, 'lateral_entry', 'lateral_second_year', 'stated', SRC.PRAGATI_DIPLOMA, '2021-22',
    'Cl. 2.0(1), 4.0(1), 10.0, PDF pp. 2-3',
    'A girl admitted to the second year of a Diploma level course through lateral entry in an AICTE-approved institution is eligible. The scholarship runs for a maximum of 2 years for second-year lateral entrants (3 years for first-year admits). Renewal is yearly on a passing certificate or marksheet; failing to be promoted forfeits it.',
    { quote: 'Second year of Diploma level course through lateral entry in any of the AICTE approved Institution of respective year.',
      continuationNote: 'Renewal (cl. 10.0): passing certificate or marksheet with a letter from the Head of the Institution. Failing to get promoted forfeits the scholarship.',
      corroboration: [{ sourceUrl: SRC.PRAGATI_FAQ.sourceUrl, clause: 'FAQ Q.22: an ITI certificate and marksheet are uploaded for lateral entry to Diploma level' }],
      limitations: AICTE_LIMIT }),
  rec(PRAGATI, PRAGATI_N, 'diploma', 'first_year', 'stated', SRC.PRAGATI_DIPLOMA, '2021-22',
    'Cl. 2.0(1), 4.0(1), 7.0(1), 10.0, PDF pp. 2-3',
    'A girl admitted to the first year of a Diploma level course in an AICTE-approved institution is eligible, selected on percentage in the 10th or equivalent examination. The scholarship runs for a maximum of 3 years and is renewed yearly on a passing certificate; failing to be promoted forfeits it.',
    { quote: 'The girl candidate should be admitted to First year of Diploma level course',
      limitations: AICTE_LIMIT }),
  rec(PRAGATI, PRAGATI_N, 'diploma', 'later_year', 'stated', SRC.PRAGATI_FAQ, '2021-22 (as printed in the FAQ appendices)',
    'FAQ Q.3, PDF p. 1',
    'The FAQ answers "No, you are not eligible" to a student already in the 3rd year of a Diploma or Degree course who asks about a Pragati scholarship. Eligible entry is the first year, or the second year through lateral entry.',
    { quote: 'I am studying in 3rd year of Diploma/ Degree Course. Will I get Pragati Scholarship? Ans No, you are not eligible.',
      limitations: 'The FAQ prints no publication date; its forms name academic year 2021-22. The guideline cl. 2.0(1) (June 2021) is consistent with it.' }),
  rec(PRAGATI, PRAGATI_N, 'integrated', 'any', 'not-stated', SRC.PRAGATI_DEGREE, '2021-22',
    'Whole document (5 pp.), cl. 2.0 to 11.0',
    'The Degree guidelines do not mention integrated courses. Eligibility is worded as "First year of Degree level course" or second year through lateral entry. Whether a 5-year integrated programme counts, and how its later years are treated, is not stated.',
    { continuationNote: 'The separate FAQ (undated; forms name 2021-22) lists "Student admitted in duel degree courses" among reasons for direct rejection (Q.18). It does not define the term or mention integrated courses, so no conclusion about integrated courses is drawn.',
      limitations: AICTE_LIMIT }),

  // ===================== AICTE Saksham =====================
  rec(SAKSHAM, SAKSHAM_N, 'lateral_entry', 'lateral_second_year', 'stated', SRC.SAKSHAM_DEGREE, '2021-22',
    'Cl. 2.0(1), 3.0, 4.0(1), 7.0, PDF pp. 2-3',
    'A specially-abled student (disability of not less than 40%) admitted to the second year of a Degree level course through lateral entry in an AICTE-approved institution is eligible. The scholarship runs for a maximum of 3 years for lateral entrants (4 years for first-year admits). It is renewed yearly on a passing certificate; failing to be promoted forfeits it.',
    { quote: 'Second year of Degree level course through lateral entry in any of the AICTE approved Institution of respective year.',
      continuationNote: 'Renewal (cl. 7.0): passing certificate or marksheet with a letter from the Head of the Institution; failing to be promoted forfeits the scholarship.',
      limitations: AICTE_LIMIT }),
  rec(SAKSHAM, SAKSHAM_N, 'lateral_entry', 'lateral_second_year', 'stated', SRC.SAKSHAM_DIPLOMA, '2021-22',
    'Cl. 2.0(1), 3.0, 4.0(1), 7.0, PDF pp. 2-3',
    'A specially-abled student (disability of not less than 40%) admitted to the second year of a Diploma level course through lateral entry in an AICTE-approved institution is eligible. The scholarship runs for a maximum of 2 years for lateral entrants (3 years for first-year admits). Renewal is yearly; failing to be promoted forfeits it.',
    { quote: 'Second year of Diploma level course through lateral entry in any of the AICTE approved Institution of respective year.',
      continuationNote: 'Renewal (cl. 7.0): passing certificate or marksheet with a letter from the Head of the Institution; failing to be promoted forfeits the scholarship.',
      limitations: AICTE_LIMIT }),
  rec(SAKSHAM, SAKSHAM_N, 'diploma', 'first_year', 'stated', SRC.SAKSHAM_DIPLOMA, '2021-22',
    'Cl. 2.0(1), 4.0(1), 7.0, PDF pp. 2-3',
    'A specially-abled student (disability of not less than 40%) admitted to the first year of a Diploma level course in an AICTE-approved institution is eligible, for a maximum of 3 years, renewed yearly on a passing certificate.',
    { quote: 'The candidate should be admitted to First year of Diploma level course',
      limitations: AICTE_LIMIT }),
  rec(SAKSHAM, SAKSHAM_N, 'integrated', 'any', 'not-stated', SRC.SAKSHAM_DEGREE, '2021-22',
    'Whole document (5 pp.), cl. 1.0 to 8.0',
    'The Degree guidelines do not mention integrated courses. Eligibility is worded as the first year of a Degree level course or the second year through lateral entry. How a 5-year integrated programme is treated is not stated.',
    { limitations: AICTE_LIMIT }),

  // ===================== AICTE Swanath =====================
  rec(SWANATH, SWANATH_N, 'diploma', 'first_year', 'stated', SRC.SWANATH, '2025-26 (guideline dated May 2025)',
    'Cl. 2.0(3), 4.0, 8.0',
    'A student currently studying in a regular-mode Diploma course at an AICTE-approved institution (cl. 2.0(3) says 1st/2nd/3rd/4th year) can apply if in one of the listed categories (orphan, parent died of Covid-19, ward of a martyred armed forces or central paramilitary personnel, or parent critically ill or severely disabled) and family income is within Rs 8 lakh. Duration is a maximum of 3 years for Diploma students. Renewal is yearly on a promotion certificate and bonafide certificate; failing promotion or not applying in time forfeits it.',
    { quote: 'maximum 3 years for Diploma Students',
      continuationNote: 'Renewal (cl. 8.0): promotion certificate with bonafide certificate from the Head of the Institution on the NSP portal. Failing to be promoted, or not applying in time, forfeits the scholarship.' }),
  rec(SWANATH, SWANATH_N, 'diploma', 'later_year', 'stated', SRC.SWANATH, '2025-26 (guideline dated May 2025)',
    'Cl. 4.0',
    'For a student currently in the 2nd or 3rd year of a Diploma course, the duration of the scholarship is reduced to 2 or 1 year respectively. For Degree, a student in the 2nd/3rd/4th year gets 3/2/1 year.',
    { quote: 'for students currently studying in the 2nd /3rd year at diploma level the duration of the scholarship will be reduced to 2/1 year respectively.',
      corroboration: [{ sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_3039_F.pdf', clause: 'FAQ Q.3-Q.4: a student in the 3rd year of a Diploma course gets the scholarship "for 1 year only"' }] }),
  rec(SWANATH, SWANATH_N, 'lateral_entry', 'lateral_second_year', 'not-stated', SRC.SWANATH, '2025-26 (guideline dated May 2025)',
    'Whole document, cl. 2.0 to 10.0',
    'The Swanath guidelines never use the term lateral entry. Eligibility (cl. 2.0(3)) is any student currently in years 1 to 4 of an AICTE-approved Degree or Diploma course, and the duration is cut according to the current year of study (cl. 4.0). How a lateral entrant\'s entry year or total duration is treated is not stated.' ),
  rec(SWANATH, SWANATH_N, 'integrated', 'any', 'not-stated', SRC.SWANATH, '2025-26 (guideline dated May 2025)',
    'Whole document, cl. 2.0 to 10.0',
    'The Swanath guidelines do not mention integrated courses. Duration is set only for Degree (4 years) and Diploma (3 years) levels. How a 5-year integrated programme is treated is not stated.' ),

  // ===================== PM Scholarship Scheme (MHA) =====================
  rec(PMSS, PMSS_N, 'lateral_entry', 'lateral_second_year', 'stated', SRC.PMSS, '2022-23',
    'Cl. 8(A) Note, PDF p. 4',
    'Wards admitted in the 2nd year of a technical or professional Bachelor Degree course (BE/B.Tech etc.) through lateral entry after completing a Diploma course are eligible for PMSS. The minimum entry qualification for BE/B.Tech is 10+2 or Diploma, with at least 60% marks.',
    { quote: 'Wards admitted in 2nd year of technical/professional Bachelor Degree Course (BE/B. Tech etc) through lateral entry after completion of Diploma courses are eligible for PMSS.',
      limitations: 'The document names academic year 2022-23 and prints no publication date. Renewal and duration for lateral entrants are not stated in this clause.' }),
  rec(PMSS, PMSS_N, 'integrated', 'any', 'stated', SRC.PMSS, '2022-23',
    'Cl. 8(C) and Appendix "Integrated Courses" table, PDF pp. 5 and 14',
    'PMSS is restricted to first professional degree courses. It applies to B.Ed but not to BA+B.Ed. For integrated ME/M.Tech/M.Pharma the scholarship is given for the initial three or four years as the case may be. For dual-degree courses whose first degree is non-professional, only the professional component is funded, for the duration the appendix table lists (for example 3 years for B.Com+LLB, 2 years for BA+MBA).',
    { quote: 'In case of integrated ME/M.Tech/ M.Pharma, the scholarship will be given for initial three/four years as the case may be.',
      limitations: 'The appendix table was read from extracted text whose columns are interleaved; only the headline rule and the two pairs quoted here are relied on.' }),
  rec(PMSS, PMSS_N, 'diploma', 'first_year', 'stated', SRC.PMSS, '2022-23',
    'Cl. 10 Exclusions, PDF p. 7',
    'Applicants pursuing courses such as Diploma courses that do not lead to a degree are not eligible. A Diploma is accepted as a minimum entry qualification for admission to BE/B.Tech (cl. 8(A)), not as an eligible course.',
    { quote: 'Applicants pursuing courses, such as Diploma courses, not leading to award of a degree',
      limitations: 'Prints no publication date; the document names academic year 2022-23.' }),

  // ===================== Post Matric Scholarship for SC =====================
  rec(SC, SC_N, 'diploma', 'any', 'stated', SRC.PMS_SC, '2020-21 to 2025-26 (scheme period printed on the document)',
    'Cl. 4.2 and Cl. 3(b), 3(d), PDF pp. 2-4',
    'Scholarships are given for recognised post-matriculation courses including Diploma. Cl. 3(d) places 3-year polytechnic diploma courses (entry after Class X) in Group 4, and cl. 3(b) places polytechnic courses with Class XII entry in Group 2. The Group lists are described as indicative, and States/UTs may add courses.',
    { quote: 'ITI courses, 3 year diploma courses in Polytechnics, etc.',
      continuationNote: 'Cl. 12.1: once made, the award is payable to the completion of the course, subject to satisfactory academic performance and 75% attendance in every academic year. Cl. 12.3 treats promotion and one repeat year.',
      limitations: 'The document states a scheme period ending 2025-26. This verification did not find a source that extends the same rules to 2026-27, so the academic year is shown as printed. The directory link socialjustice.gov.in/schemes/post-matric-sc was not re-verified.' }),
  rec(SC, SC_N, 'integrated', 'any', 'stated', SRC.PMS_SC, '2020-21 to 2025-26 (scheme period printed on the document)',
    'Cl. 3(a)(v), 12.1, PDF pp. 2 and 12',
    'Integrated LL.B is listed among Group 1 professional courses (cl. 3(a)(v)). No other integrated programme is named in the definitions. The award is payable up to completion of the course subject to academic performance and 75% attendance (cl. 12.1).',
    { quote: 'L.L.B, Integrated L.L.B, L.L.M',
      limitations: 'Only Integrated LL.B is named. Other integrated degrees (for example integrated B.Ed or M.Sc) are not mentioned, so the document is silent on them. Scheme period printed as ending 2025-26.' }),
  rec(SC, SC_N, 'lateral_entry', 'lateral_second_year', 'not-stated', SRC.PMS_SC, '2020-21 to 2025-26 (scheme period printed on the document)',
    'Whole document (18 pp.)',
    'The guidelines do not mention lateral entry. Cl. 12.1 makes the award payable up to completion of the course, but how a lateral entrant\'s start year is treated is not stated.',
    { limitations: 'Scheme period printed as ending 2025-26.' }),

  // ===================== Disability post-matric =====================
  rec(PWD, PWD_N, 'diploma', 'any', 'stated', SRC.DEPD, '2024 revision (Office Memorandum dated 25 September 2024)',
    'Cl. 3 table row 2 (PDF p. 6), cl. 8(i)-(iv) (PDF p. 11)',
    'Post-Matric covers Class XI and XII, post-matriculation Diploma and Certificates, Bachelor\'s Degree or Diploma in India, and Master\'s Degree/Diploma from a UGC/AICTE recognised university. The award runs from the stage it is given to the completion of the course and is renewed yearly if the scholar is promoted to the next class.',
    { quote: 'It will be renewed from year to year provided that, within the total duration of the course ... the scholar secures promotion to the next higher class',
      continuationNote: 'Cl. 8(ii): a student with benchmark disability who fails for the first time may have the award renewed; later failures are at the student\'s own expense until promotion.' }),
  rec(PWD, PWD_N, 'lateral_entry', 'lateral_second_year', 'not-stated', SRC.DEPD, '2024 revision (Office Memorandum dated 25 September 2024)',
    'Whole document (60 pp.), searched for "lateral"',
    'The revised guidelines do not mention lateral entry. Cl. 8(i) says the award is effective from the stage at which it is given to completion of the course; how a lateral entrant is treated is not stated.' ),
  rec(PWD, PWD_N, 'integrated', 'any', 'not-stated', SRC.DEPD, '2024 revision (Office Memorandum dated 25 September 2024)',
    'Whole document, Post-Matric component',
    'The Post-Matric component does not address integrated courses. The only mention of an integrated programme is integrated M.Phil & Ph.D. in the fellowship component (maximum tenure 5 years), which is a different benefit.',
    { limitations: 'Fellowship tenure is not a Post-Matric rule and is not applied to it.' }),

  // ===================== PM-USP CSSS =====================
  rec(CSSS, CSSS_N, 'diploma', 'any', 'stated', SRC.CSSS, '2022-23 onwards (as printed)',
    'Cl. 4(ii), PDF p. 2',
    'Students pursuing Diploma courses are not eligible. Eligibility requires a regular degree course (not correspondence or distance mode).',
    { quote: 'Pursuing regular degree courses and not correspondence or distance mode or pursuing Diploma courses;',
      corroboration: [{ sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/FAQ_DOHE_CSSS.pdf', clause: 'FAQ 2025-26, Q.1: "Diploma students are not eligible under the scheme."' }],
      limitations: 'The guideline prints no publication date (its file name contains 07022024, which is not treated as a date). The FAQ is headed 2025-26.' }),
  rec(CSSS, CSSS_N, 'integrated', 'any', 'stated', SRC.CSSS, '2022-23 onwards (as printed)',
    'Cl. 7, PDF p. 3; FAQ Q.5',
    'For professional courses of five years, or integrated courses, the rate is Rs 20,000 a year in the 4th and 5th year (Rs 12,000 in the first three years). B.Tech/B.Engg. technical courses get scholarship only up to graduation level (4th year at Rs 20,000). A student is eligible for a total duration not exceeding 5 years, renewable yearly with at least 50% marks and 75% attendance.',
    { quote: 'in case, where the duration of course is five (5) years/Integrated course will get 20,000/-per annum in the 4th and 5th year.',
      continuationNote: 'FAQ 2025-26 Q.5: total duration not exceeding 5 years; renewable year to year up to Post Graduate level (except technical courses leading to a degree at graduation level); at least 50% marks and 75% attendance. Cl. 4(vi): a student changing college keeps the scholarship if the course and institution have a valid AISHE code.',
      corroboration: [{ sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/FAQ_DOHE_CSSS.pdf', clause: 'FAQ 2025-26, Q.5, PDF p. 2' }],
      limitations: 'The guideline prints no publication date. Rates are quoted only to show how the 4th/5th year is treated.' }),
  rec(CSSS, CSSS_N, 'lateral_entry', 'lateral_second_year', 'not-stated', SRC.CSSS, '2022-23 onwards (as printed)',
    'Whole guideline; FAQ 2025-26 Q.10(a), PDF p. 3',
    'Neither the guidelines nor the 2025-26 FAQ mention lateral entry. The FAQ (Q.10(a)) describes fresh applicants as students who completed Class XII in the last academic year and got admission in the 1st year of a regular graduation course, and (Q.1) says students who took a drop after Class XII are not eligible. How a student entering at the second year would be treated is not stated.',
    { corroboration: [{ sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/FAQ_DOHE_CSSS.pdf', clause: 'FAQ 2025-26, Q.1 and Q.10(a)' }],
      limitations: 'Absence of a mention is not a statement that lateral entrants are excluded.' }),

  // ===================== INSPIRE SHE =====================
  rec(SHE, SHE_N, 'integrated', 'first_year', 'stated', SRC.INSPIRE_SHE, '2025 (FAQ names the 2025 pass-out batch)',
    'Post-Offer Guidelines cl. 6(e), PDF p. 4; FAQ 2025 Q.2, Q.5',
    'Int. M.Sc./Int. M.S. courses are eligible. The maximum tenure is five years from the first year, or until course completion if earlier. For an Integrated M.Sc./M.S. the scholarship runs on without the break that other routes have: for other courses PG-level support starts only after the 3-year B.Sc. or 4-year B.S. is completed. Continuation needs a pass in all subjects at the first attempt with at least 60% or 7.0 CGPA.',
    { quote: 'Except Integrated M.Sc. or Integrated M.S. course, the scholarship shall continue at PG level only after successful completion of 3 years B.Sc. or 4 years B.S. course',
      continuationNote: 'FAQ Q.20: continuation requires passing all subjects at first attempt with at least 60% (or 7.0 CGPA) in the annual examinations.',
      corroboration: [{ sourceUrl: 'https://www.online-inspire.gov.in/Content/SHEFAQs2025.pdf', clause: 'FAQ 2025, Q.2 (eligible levels) and Q.5 (tenure of five years from 1st year B.Sc./B.S./Int. M.Sc./Integrated M.S.)' }],
      limitations: 'Neither document prints a publication date. The eligibility route (top 1% Class XII, JEE/NEET rank or NTSE/olympiad) is not restated here.' }),
  rec(SHE, SHE_N, 'diploma', 'any', 'not-stated', SRC.INSPIRE_SHE, '2025 (FAQ names the 2025 pass-out batch)',
    'FAQ 2025 Q.2-Q.3 and Post-Offer Guidelines',
    'The eligible courses are named as B.Sc., B.S., B.Sc. with Research (4 years) and Int. M.Sc./M.S. Diploma courses are not mentioned either as eligible or as excluded.' ),
  rec(SHE, SHE_N, 'lateral_entry', 'lateral_second_year', 'not-stated', SRC.INSPIRE_SHE, '2025 (FAQ names the 2025 pass-out batch)',
    'FAQ 2025 and Post-Offer Guidelines, searched for "lateral"',
    'Neither document mentions lateral entry. The tenure is counted "starting from the 1st year" of the course (FAQ Q.5), and how a lateral entrant would be treated is not stated.' ),

  // ===================== Merit-cum-Means (minorities) =====================
  rec(MCM, MCM_N, 'diploma', 'any', 'not-stated', SRC.MCM, '2017-18 to 2019-20 (scheme period printed on the document)',
    'Cl. 2 (scope), 3, 12, PDF pp. 1-5',
    'The scheme document covers "technical and professional courses at undergraduate and post graduate level" with the list of courses in Appendix-E. The appendices are not part of the PDF fetched, and the word Diploma does not occur in its text, so diploma eligibility is not stated here.',
    { limitations: 'This is the 2017-20 scheme text. A later notice may supersede it; none was located in this verification.' }),
  rec(MCM, MCM_N, 'integrated', 'any', 'not-stated', SRC.MCM, '2017-18 to 2019-20 (scheme period printed on the document)',
    'Cl. 2, 7, 12, PDF pp. 1-5',
    'The scheme document does not mention integrated courses; the course list is in Appendix-E, which is not in the PDF fetched. Cl. 7 says the scholarship is provided "for the entire academic year/course"; renewal (cl. 12) needs 50% marks in the previous year in the same course and institute.',
    { limitations: 'This is the 2017-20 scheme text. A later notice may supersede it; none was located in this verification.' }),
  rec(MCM, MCM_N, 'lateral_entry', 'lateral_second_year', 'not-stated', SRC.MCM, '2017-18 to 2019-20 (scheme period printed on the document)',
    'Whole document (6 pp.), searched for "lateral"',
    'The scheme document does not mention lateral entry. Renewal (cl. 12) requires 50% marks in the previous year in the same course and institute; how a lateral entrant is treated is not stated.',
    { limitations: 'This is the 2017-20 scheme text. A later notice may supersede it; none was located in this verification.' }),
]);
