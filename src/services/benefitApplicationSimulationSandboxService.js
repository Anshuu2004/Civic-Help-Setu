/**
 * Public Benefit Application Simulation Sandbox (#1878)
 *
 * Allows citizens to dry-run benefit applications in an isolated sandbox
 * without submitting real PII or persisting state to production.
 */

export function runBenefitApplicationSimulation(schemeId, syntheticAnswers = {}) {
  if (!schemeId) {
    throw new Error('schemeId is required for sandbox simulation.');
  }

  const missingFields = [];
  if (!syntheticAnswers.stateCode) missingFields.push('stateCode');
  if (syntheticAnswers.annualIncome === undefined) missingFields.push('annualIncome');

  return {
    simulationMode: true,
    persistedToDatabase: false,
    schemeId,
    readyToApply: missingFields.length === 0,
    missingFields,
    disclaimer: 'Sandbox simulation only. Official eligibility is determined by the administering authority.',
  };
}
