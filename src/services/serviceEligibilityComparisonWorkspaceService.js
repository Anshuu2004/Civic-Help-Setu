import crypto from 'node:crypto';

export class ServiceEligibilityComparisonWorkspaceService {
  constructor() {
    this.comparisonSessions = new Map();
  }

  evaluateEligibilityComparison(profile = {}, services = []) {
    const { annualIncome = 0, age = 0, category = 'GENERAL', domicileState = 'DELHI' } = profile;

    const evaluationId = `ELG-CMP-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const results = [];

    for (const service of services) {
      const criteria = service.criteria || {};
      const disqualifications = [];

      // Check max income ceiling
      if (criteria.maxIncome && annualIncome > criteria.maxIncome) {
        disqualifications.push(`Annual income ₹${annualIncome} exceeds maximum limit of ₹${criteria.maxIncome}.`);
      }

      // Check minimum age
      if (criteria.minAge && age < criteria.minAge) {
        disqualifications.push(`Applicant age (${age}) is below minimum requirement (${criteria.minAge} years).`);
      }

      // Check domicile requirement
      if (criteria.domicileRequired && criteria.domicileState && criteria.domicileState !== domicileState) {
        disqualifications.push(`Requires domicile in ${criteria.domicileState}; applicant resides in ${domicileState}.`);
      }

      const isEligible = disqualifications.length === 0;

      results.push({
        serviceId: service.id || service.name,
        serviceName: service.name,
        isEligible,
        status: isEligible ? 'LIKELY_ELIGIBLE' : 'NOT_ELIGIBLE',
        disqualifications,
        officialCitation: service.officialCitation || 'State Department Portal',
        lastVerified: service.lastVerified || new Date().toISOString().split('T')[0]
      });
    }

    const session = {
      evaluationId,
      profileSummary: { annualIncome, age, category, domicileState },
      servicesEvaluatedCount: services.length,
      eligibleCount: results.filter(r => r.isEligible).length,
      evaluations: results,
      timestamp: new Date().toISOString()
    };

    this.comparisonSessions.set(evaluationId, session);
    return session;
  }

  getSession(evaluationId) {
    return this.comparisonSessions.get(evaluationId) || null;
  }
}
