/**
 * @file displacedStudentsGuideData.js
 * @description Source records for the displaced-students scholarship guide (#2353). Versioned, editor-maintained.
 *
 * Honesty rules for this file:
 *  - A record only says what a cited official page was seen to say. Nothing here is a scheme rule, amount, deadline or contact
 *    that was not read from the cited source.
 *  - `verification` is `read_in_full` only when the cited document itself was read. `listing_only` means the page or a search
 *    listing was seen but the document text was not read; such records are never shown as current.
 *  - `sourcePublishedOn` / `lastVerifiedOn` are null when the page carries no date or the check was not made.
 *  - No programme in this file is called a cash scholarship. No benefit amounts or deadlines are recorded: they are not announced
 *    in anything verified here, and the guide reports "not announced" for them.
 */

export const GUIDE_DATA_VERSION = 1;

export const DISPLACED_STUDENT_FACTS = [
  {
    id: 'imphal-west-migration-certificates-2023',
    topic: 'document_replacement',
    scope: 'Manipur displacement, 2023 (event-specific)',
    statement: 'The Imphal West District Administration listed a document titled "Issue of Migration Certificates to displaced students". Its contents were not read, so no rule is stated.',
    programmeOwner: 'Imphal West District Administration, Government of Manipur',
    sourceUrl: 'https://imphalwest.nic.in/document/issue-of-migration-certificates-to-displaced-students/',
    sourcePublishedOn: '2023-07-18',
    lastVerifiedOn: '2026-12-05',
    verification: 'listing_only',
    inForce: 'unknown',
    validUntil: null,
    changeHistory: [{ version: 1, on: '2026-12-05', note: 'Listing page seen; PDF text not read.' }],
  },
  {
    id: 'cohsem-2023-09-06-displaced-students-steps',
    topic: 'continuation',
    scope: 'Manipur displacement, 2023 (event-specific)',
    statement: 'Notification No.3(I)/129/2020-HSC/8085 of 6 September 2023 says any displaced student who wishes can move from one institution to another (Class XI to XII, or Class XII to XII); if the subject is not offered at the new institution the student can opt for any one subject offered there. It also says a displaced student can apply to the Council for a duplicate mark sheet or duplicate certificate and obtain it without paying any fees.',
    programmeOwner: 'Council of Higher Secondary Education, Manipur',
    sourceUrl: 'https://www.cohsem.nic.in/docs/Notice/not_6-sep.pdf',
    sourcePublishedOn: '2023-09-06',
    lastVerifiedOn: '2026-12-05',
    verification: 'read_in_full',
    inForce: 'unknown',
    validUntil: null,
    changeHistory: [{ version: 1, on: '2026-12-05', note: 'Scanned notice read in full. No end date is stated in it; whether it is still in force was not checked.' }],
  },
  {
    id: 'cohsem-2023-09-13-fee-exemption-displaced',
    topic: 'relaxed_rule',
    scope: 'Manipur displacement, 2023 (event-specific)',
    statement: 'Notification No.3(II)/1/10-HSC(Vol.-I)/8091 of 13 September 2023 says enrolment and registration fees of displaced students are exempted. A displaced student must give the head of the institution any one of: an identity card issued by the Nodal Officer; a certified document issued by a Relief Camp; a certified document issued by a Zonal Education Officer. The head of institution encloses it with the registration forms sent to the Council.',
    programmeOwner: 'Council of Higher Secondary Education, Manipur',
    sourceUrl: 'https://www.cohsem.nic.in/docs/Notice/Erolfee4Displaced.pdf',
    sourcePublishedOn: '2023-09-13',
    lastVerifiedOn: '2026-12-05',
    verification: 'read_in_full',
    inForce: 'unknown',
    validUntil: null,
    changeHistory: [{ version: 1, on: '2026-12-05', note: 'Scanned notice read in full. No end date is stated in it; whether it is still in force was not checked.' }],
  },
  {
    id: 'cohsem-2023-07-19-migration-certificate',
    topic: 'document_replacement',
    scope: 'Manipur violence-affected students, 2023 (event-specific, window closed)',
    statement: 'Notification No.3(3)/58/2023-HSC of 19 July 2023 let students affected by the recent violence apply to the Council for a Class XI/XII Migration Certificate using a special application form valid up to 30 November 2023; the certificate was to be issued within 2 days of submission; the notice stated a fee of Rs.1,600. The application window in the notice was 20 July 2023 to 30 November 2023.',
    programmeOwner: 'Council of Higher Secondary Education, Manipur',
    sourceUrl: 'https://www.cohsem.nic.in/docs/Notice/cohsemnotice.pdf',
    sourcePublishedOn: '2023-07-19',
    lastVerifiedOn: '2026-12-05',
    verification: 'read_in_full',
    inForce: 'ended',
    validUntil: '2023-11-30',
    changeHistory: [{ version: 1, on: '2026-12-05', note: 'Notice read in full. Window closed on the stated date; bank and helpdesk details in the notice are deliberately not copied here.' }],
  },
  {
    id: 'sss-jkl-2025-26-scheme-specifications',
    topic: 'support_scheme',
    scope: 'Regional scholarship for J&K and Ladakh students, academic year 2025-26. It is NOT a disaster or displacement scheme; it is listed so students do not confuse it with one.',
    statement: 'Ministry of Education (Department of Higher Education) specifications for the Special Scholarship Scheme for students of Jammu & Kashmir and Ladakh under PM-USP Yojana, 2025-26: for UT domiciles who passed Class XII from JKBOSE or a CBSE school in the UTs, with family income of Rs.8.00 lakh or less per annum, admitted outside the UTs through the AICTE counselling process. Benefit components are separate: an academic fee paid to the institution (upper limit Rs.30,000 general, Rs.1.25 lakh professional/engineering, Rs.3.00 lakh medical) and a fixed maintenance allowance of up to Rs.1.00 lakh per annum. Applicants must register on the AICTE portal and verify documents at a Facilitation Centre. Renewal is stated to depend on good conduct and attendance; a student who fails twice forfeits the scholarship. Students availing any other scholarship are excluded. The portal asks for Aadhaar and bank details; this guide never collects them.',
    programmeOwner: 'Scholarships Division, Department of Higher Education, Ministry of Education; AICTE portal',
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/AICTE/PM_USPY(SSSJKL)SchemeSpecifications.pdf',
    academicYear: '2025-26',
    sourcePublishedOn: null,
    lastVerifiedOn: '2026-12-05',
    verification: 'read_in_full',
    inForce: 'unknown',
    validUntil: null,
    changeHistory: [{ version: 1, on: '2026-12-05', note: 'Specification PDF read in full. The PDF prints no issue date (file metadata suggests June 2025 only), so no publication date is recorded; later-year versions were not checked.' }],
  },
  {
    id: 'cbse-duplicate-documents-lost-or-destroyed',
    topic: 'document_replacement',
    scope: 'General CBSE process',
    statement: 'CBSE guidance on duplicates says a duplicate certificate is issued only if the Controller of Examinations is satisfied, with documentary evidence, that the original was lost or destroyed. Seen in a search summary; page returned an access error when fetched.',
    programmeOwner: 'Central Board of Secondary Education',
    sourceUrl: 'https://www.cbse.gov.in/newsite_old/dup.html',
    sourcePublishedOn: null,
    lastVerifiedOn: null,
    verification: 'listing_only',
    inForce: 'unknown',
    validUntil: null,
    changeHistory: [{ version: 1, on: '2026-12-05', note: 'Search summary only; fetch blocked (HTTP 403).' }],
  },
  {
    id: 'cbse-digital-migration-certificate-2024',
    topic: 'document_replacement',
    scope: 'General CBSE process',
    statement: 'A CBSE circular dated 4 September 2024 (date taken from the file name) concerns doing away with hard-copy migration certificates for Class X and XII in favour of digital copies, with a request route through the Duplicate Academic Document System. Circular text was not read.',
    programmeOwner: 'Central Board of Secondary Education',
    sourceUrl: 'https://www.cbse.gov.in/cbsenew/documents/Doing_away_Migration_Certificate_X_XII_DADS_04092024.pdf',
    sourcePublishedOn: '2024-09-04',
    lastVerifiedOn: null,
    verification: 'listing_only',
    inForce: 'unknown',
    validUntil: null,
    changeHistory: [{ version: 1, on: '2026-12-05', note: 'Search summary only; fetch blocked (HTTP 403).' }],
  },
  {
    id: 'cbse-kerala-floods-2018-precedent',
    topic: 'relaxed_rule',
    scope: 'Kerala floods, 2018 (historical precedent, not a current rule)',
    statement: 'In 2018 a Press Information Bureau release reported CBSE arrangements to re-issue digital marksheets, migration and pass certificates for flood-hit Kerala students. This is a past, event-specific measure and says nothing about any later disaster.',
    programmeOwner: 'Central Board of Secondary Education (via Press Information Bureau)',
    sourceUrl: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1544108&reg=48&lang=2',
    sourcePublishedOn: null,
    lastVerifiedOn: null,
    verification: 'listing_only',
    inForce: 'unknown',
    validUntil: '2018-12-31',
    changeHistory: [{ version: 1, on: '2026-12-05', note: 'Search summary only; fetch blocked (HTTP 403). Publication date not confirmed.' }],
  },
];

/** What the guide reports for facts nobody has verified. */
export const NOT_ANNOUNCED = Object.freeze({
  deadline: 'Not announced in any verified source. Check the official portal.',
  benefitAmount: 'Not stated in any verified source. Do not rely on figures from messages or agents.',
  eligibilityRelaxation: 'No currently verified relaxation. Ask your institution or board and read the notice itself.',
});
