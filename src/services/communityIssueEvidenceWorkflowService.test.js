import { describe, it, expect } from 'vitest';
import {
  EVIDENCE_STATUS,
  submitCommunityIssueEvidence,
  reviewCommunityEvidence,
} from './communityIssueEvidenceWorkflowService';

describe('Community-Reported Issue Evidence Workflow (#1894)', () => {
  it('submits evidence with EXIF stripped and PENDING_REVIEW status', () => {
    const ev = submitCommunityIssueEvidence({
      issueCategory: 'Streetlight Outage',
      wardCode: 'WARD-12',
      description: 'Three consecutive streetlights out near main market.',
    });
    expect(ev.evidenceId).toMatch(/^EVD-/);
    expect(ev.exifStripped).toBe(true);
    expect(ev.status).toBe(EVIDENCE_STATUS.PENDING_REVIEW);
  });

  it('transitions evidence to VERIFIED with audit trail', () => {
    const ev = submitCommunityIssueEvidence({
      issueCategory: 'Sanitation',
      description: 'Overflowing bin near bus stop.',
    });
    const reviewed = reviewCommunityEvidence(ev, EVIDENCE_STATUS.VERIFIED, 'Ward Moderator', 'Confirmed via field check.');
    expect(reviewed.status).toBe(EVIDENCE_STATUS.VERIFIED);
    expect(reviewed.reviewHistory.length).toBe(1);
    expect(reviewed.reviewHistory[0].reviewerRole).toBe('Ward Moderator');
  });
});
