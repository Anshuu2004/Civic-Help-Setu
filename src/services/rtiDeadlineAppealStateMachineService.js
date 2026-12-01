/**
 * RTI Deadline & Appeal State Machine (#1867)
 */
export const RTI_STATES = Object.freeze({
  FILED: 'FILED',
  FIRST_APPEAL_ELIGIBLE: 'FIRST_APPEAL_ELIGIBLE',
  SECOND_APPEAL_ELIGIBLE: 'SECOND_APPEAL_ELIGIBLE',
  RESOLVED: 'RESOLVED',
});

export function evaluateRtiState(daysElapsed, resolved = false) {
  if (resolved) return RTI_STATES.RESOLVED;
  if (daysElapsed > 75) return RTI_STATES.SECOND_APPEAL_ELIGIBLE;
  if (daysElapsed > 30) return RTI_STATES.FIRST_APPEAL_ELIGIBLE;
  return RTI_STATES.FILED;
}
