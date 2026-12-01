/**
 * Public Works Milestone Evidence Tracker (#1869)
 */
export function recordMilestoneEvidence(projectId, milestoneName, verifiedBy) {
  if (!projectId || !milestoneName) {
    throw new Error('projectId and milestoneName are required.');
  }
  return {
    projectId,
    milestoneName,
    verifiedBy: verifiedBy || 'Municipal Engineer',
    status: 'VERIFIED',
    recordedAt: new Date().toISOString(),
  };
}
