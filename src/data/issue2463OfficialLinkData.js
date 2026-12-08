/**
 * @file issue2463OfficialLinkData.js
 * @description Link-health records observed on 2026-12-07 for the official-link verifier (#2463).
 *
 * Each URL below was requested once through an automated page fetch on 2026-12-07 and the result is recorded as seen. This is one
 * observation from one tool, not a monitoring history: 403 and 404 answers may be caused by the fetch tool or by the site's bot
 * protection, so they are recorded as `unverified` or `broken` with `reviewStatus: 'pending_review'` and the note says what was seen.
 * No registration form is seeded: no direct application URL was confirmed, so none is claimed. Nothing is invented.
 */

const D = '2026-12-07';
const base = { lastCheckedOn: D, reviewStatus: 'pending_review', formExpiresOn: null, consecutiveFailures: 0, pendingReview: null, history: [] };

export const OFFICIAL_LINK_RECORDS = Object.freeze([
  { ...base, id: 'nsp-home', url: 'https://scholarships.gov.in/', title: 'National Scholarship Portal home', department: 'National Scholarship Portal', purpose: 'portal_home', state: 'ok', note: 'Loaded. Shows Academic Year 2026-27 announcements.' },
  { ...base, id: 'myscheme-home', url: 'https://www.myscheme.gov.in/', title: 'myScheme national scheme discovery platform', department: 'Digital India Corporation, MeitY', purpose: 'portal_home', state: 'ok', note: 'Loaded; the page also showed a "Something went wrong" banner, so a person should look at it.' },
  { ...base, id: 'ugc-home', url: 'https://www.ugc.gov.in/', title: 'University Grants Commission home', department: 'University Grants Commission', purpose: 'portal_home', state: 'ok', note: 'Loaded.' },
  { ...base, id: 'nsp-institute-manual-pdf', url: 'https://scholarships.gov.in/public/userManual/NSPInstituteKYCRegistrationUserManualV1.2.pdf', title: 'NSP institute KYC registration user manual (PDF)', department: 'National Scholarship Portal', purpose: 'guidelines', state: 'ok', note: 'Returned a PDF of about 3.2 MB. Its text was not read.' },
  { ...base, id: 'icssr-doctoral-fellowship', url: 'https://icssr.org/doctoral-fellowship', title: 'ICSSR doctoral fellowship page', department: 'Indian Council of Social Science Research', purpose: 'guidelines', state: 'ok', note: 'Loaded, but icssr.org is not a gov.in or nic.in host. It needs a maintainer to confirm it as an authorised agency before it counts as official.' },
  { ...base, id: 'nsp-view-more-announcements', url: 'https://nsp.gov.in/ViewMoreAnnouncement', title: 'NSP all announcements', department: 'National Scholarship Portal', purpose: 'notice', state: 'unverified', consecutiveFailures: 1, note: 'Seen once only: the fetch returned HTTP 404 on this day, which is below the two-failure rule for calling it broken. The path was inferred by the fetch tool from the page, so it may be a tool artefact. Needs a person.' },
  { ...base, id: 'nsp-student-announcements', url: 'https://nsp.gov.in/student-announcements', title: 'NSP student announcements', department: 'National Scholarship Portal', purpose: 'notice', state: 'unverified', consecutiveFailures: 1, note: 'Seen once only: the fetch returned HTTP 404 on this day, below the two-failure rule for calling it broken. The path was inferred by the fetch tool from the home page menu, so it may be a tool artefact. Needs a person.' },
  { ...base, id: 'digital-india-home', url: 'https://www.digitalindia.gov.in/', title: 'Digital India', department: 'Ministry of Electronics and IT', purpose: 'portal_home', state: 'unverified', note: 'Automated fetch got HTTP 403, which is a refusal, not proof the page is gone. Not confirmed.' },
  { ...base, id: 'nic-home', url: 'https://www.nic.in/', title: 'National Informatics Centre', department: 'National Informatics Centre', purpose: 'portal_home', state: 'unverified', note: 'Automated fetch got HTTP 403, a refusal. Not confirmed.' },
  { ...base, id: 'india-gov-home', url: 'https://www.india.gov.in/', title: 'National Portal of India', department: 'National Informatics Centre', purpose: 'portal_home', state: 'unverified', note: 'Automated fetch got HTTP 403, a refusal. Not confirmed.' },
]);
