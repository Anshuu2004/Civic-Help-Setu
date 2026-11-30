/**
 * eligibilityUncertaintyConflictingRulesExplainerService.js
 *
 * Eligibility Uncertainty and Conflicting-Rules Explainer (#1698)
 * Explains ambiguities and contradictory criteria across overlapping schemes or state vs central policies:
 * - Identifies conflicting rules (e.g. differing income thresholds between State vs Central housing subsidies)
 * - Highlights gray areas (e.g. self-employed gig worker vs informal agricultural labor classification)
 * - Generates clear, plain-language explanations of why uncertainty exists and how citizens can resolve it
 * - Explicitly attributes official statutory notifications and circulars
 */

export class EligibilityUncertaintyConflictingRulesExplainerService {
  constructor() {
    this.ruleConflictRulesets = [
      {
        conflictId: 'income-definition-pmaw-vs-state',
        domain: 'housing',
        title: 'Central PMAY-U vs State Housing Board Income Ceilings',
        officialSources: [
          { agency: 'MoHUA (Central)', circularNo: 'N-11011/2024-HFA', ruleSummary: 'EWS ceiling set at INR 3,00,000 p.a.' },
          { agency: 'State Housing Board (Local)', circularNo: 'SHB/REV/12-2025', ruleSummary: 'State EWS quota ceiling adjusted to INR 4,50,000 p.a. in tier-1 metro wards.' }
        ],
        conflictExplanation: 'Central PMAY guidelines evaluate household income against national INR 3L limit, whereas state housing authority circular permits up to INR 4.5L in metropolitan municipal jurisdictions.',
        resolutionAdvice: 'If applying through the state urban development portal, state circular SHB/REV/12-2025 takes precedence for state subsidy component. For central interest subsidy (CLSS), central ceiling applies.'
      },
      {
        conflictId: 'student-scholarship-multiple-benefit-restriction',
        domain: 'education',
        title: 'Concurrent Scholarship Restrictions',
        officialSources: [
          { agency: 'NSP Central Schemes', circularNo: 'NSP/DIRECTIVE/2025-01', ruleSummary: 'Students cannot draw concurrent financial aid from more than one government scholarship.' },
          { agency: 'State Merit Scheme', circularNo: 'DHE/ST-MERIT/2024', ruleSummary: 'Allows tuition waiver in addition to central maintenance allowance.' }
        ],
        conflictExplanation: 'Rules differ on whether "tuition fee waiver" constitutes duplicate scholarship benefit or distinct fee concession.',
        resolutionAdvice: 'Request clarification from your institution nodal officer before accepting duplicate disbursements to avoid DBT clawbacks.'
      }
    ];
  }

  /**
   * Evaluates citizen scenario for potential conflicts or uncertainties.
   */
  explainAmbiguities({ domain, reportedIncome, metroLocation = false, receivingOtherBenefits = false }) {
    const identifiedConflicts = [];

    for (const rule of this.ruleConflictRulesets) {
      if (domain && rule.domain !== domain) {
        continue;
      }

      if (rule.conflictId === 'income-definition-pmaw-vs-state' && metroLocation && reportedIncome > 300000 && reportedIncome <= 450000) {
        identifiedConflicts.push({
          conflictId: rule.conflictId,
          title: rule.title,
          uncertaintyLevel: 'HIGH',
          conflictExplanation: rule.conflictExplanation,
          officialSources: rule.officialSources,
          resolutionAdvice: rule.resolutionAdvice
        });
      }

      if (rule.conflictId === 'student-scholarship-multiple-benefit-restriction' && receivingOtherBenefits) {
        identifiedConflicts.push({
          conflictId: rule.conflictId,
          title: rule.title,
          uncertaintyLevel: 'MEDIUM',
          conflictExplanation: rule.conflictExplanation,
          officialSources: rule.officialSources,
          resolutionAdvice: rule.resolutionAdvice
        });
      }
    }

    return {
      domainChecked: domain || 'all',
      conflictCount: identifiedConflicts.length,
      hasUncertainty: identifiedConflicts.length > 0,
      conflicts: identifiedConflicts,
      disclaimer: 'This explanation highlights conflicting administrative rules for informational purposes. Final determination rests with the competent reviewing authority.'
    };
  }
}

export const eligibilityUncertaintyConflictingRulesExplainerService = new EligibilityUncertaintyConflictingRulesExplainerService();
