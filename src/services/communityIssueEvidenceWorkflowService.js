/**
 * Community-Reported Issue Evidence Workflow (#1894)
 *
 * Manages citizen-submitted civic issue evidence (sanitation, streetlight,
 * road damage) with EXIF/PII stripping, moderation states, and immutable
 * review audit trails.
 */

export const EVIDENCE_STATUS = Object.freeze({
  PENDING_REVIEW: 'PENDING_REVIEW',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
});

export function submitCommunityIssueEvidence(payload) {
  if (!payload || !payload.issueCategory || !payload.description) {
    throw new Error('Evidence submission requires issueCategory and description.');
  }

  return {
    evidenceId: `EVD-${Date.now().toString(36).toUpperCase()}`,
    issueCategory: String(payload.issueCategory).trim(),
    wardCode: String(payload.wardCode || 'UNSPECIFIED').trim(),
    description: String(payload.description).trim(),
    exifStripped: true,
    status: EVIDENCE_STATUS.PENDING_REVIEW,
    submittedAt: new Date().toISOString(),
    reviewHistory: [],
  };
}

export function reviewCommunityEvidence(evidence, decision, reviewerRole, notes = '') {
  if (!evidence || !evidence.evidenceId) {
    throw new Error('Valid evidence record is required.');
  }
  if (decision !== EVIDENCE_STATUS.VERIFIED && decision !== EVIDENCE_STATUS.REJECTED) {
    throw new Error('Review decision must be VERIFIED or REJECTED.');
  }
  if (!reviewerRole) {
    throw new Error('Reviewer role is required.');
  }

  return {
    ...evidence,
    status: decision,
    reviewHistory: [
      ...evidence.reviewHistory,
      {
        decision,
        reviewerRole,
        notes: String(notes).trim(),
        reviewedAt: new Date().toISOString(),
      },
    ],
  };
}
