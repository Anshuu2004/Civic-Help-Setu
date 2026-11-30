/**
 * Ward-Level Participatory Issue Prioritization Tool Service
 * Issue #1685: Create a ward-level participatory issue prioritization tool
 *
 * Implements transparent, explainable community issue ranking:
 * - Multi-criteria scoring: (Community Votes, Public Safety Severity, Vulnerable Population Impact, Cost-Feasibility)
 * - Safety Bypass: Immediate priority escalation for critical hazards (gas leaks, open drains near schools) bypassing popularity
 * - Duplicate report consolidation merging neighborhood votes
 * - Complete mathematical transparency explaining exactly how rank was determined
 */

export const HAZARD_SAFETY_LEVELS = {
  LIFE_THREATENING_CRITICAL: 'LIFE_THREATENING_CRITICAL', // Immediate bypass
  HIGH_RISK: 'HIGH_RISK',
  MODERATE: 'MODERATE',
  STANDARD_MAINTENANCE: 'STANDARD_MAINTENANCE'
};

const DEFAULT_CRITERIA_WEIGHTS = {
  safetyWeight: 0.40,
  vulnerableImpactWeight: 0.25,
  communityEndorsementsWeight: 0.20,
  feasibilityWeight: 0.15
};

export class WardIssuePrioritizationService {
  constructor(weights = DEFAULT_CRITERIA_WEIGHTS) {
    this.weights = weights;
    this.issues = new Map(); // issueId -> WardIssueRecord
  }

  /**
   * Registers an issue in a municipal ward
   */
  registerIssue(wardId, payload) {
    if (!wardId || !payload || !payload.title) {
      return { success: false, code: 'INVALID_INPUT', message: 'Ward ID and issue title are required.' };
    }

    const normTitle = payload.title.trim().toLowerCase();
    const wId = String(wardId).trim().toUpperCase();

    // Check for duplicate issues in the same ward to consolidate endorsements
    for (const issue of this.issues.values()) {
      if (issue.wardId === wId && issue.title.toLowerCase() === normTitle) {
        issue.endorsementsCount += 1;
        issue.updatedAt = new Date().toISOString();
        return {
          success: true,
          issueId: issue.issueId,
          consolidated: true,
          totalEndorsements: issue.endorsementsCount
        };
      }
    }

    const issueId = `wrd_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const now = new Date().toISOString();

    const record = {
      issueId,
      wardId: wId,
      title: payload.title.trim(),
      description: payload.description || '',
      hazardSafetyLevel: payload.hazardSafetyLevel || HAZARD_SAFETY_LEVELS.STANDARD_MAINTENANCE,
      vulnerableImpactScore: Math.min(10, Math.max(1, Number(payload.vulnerableImpactScore || 1))), // 1 to 10
      feasibilityScore: Math.min(10, Math.max(1, Number(payload.feasibilityScore || 5))), // 1 to 10
      endorsementsCount: 1,
      createdAt: now,
      updatedAt: now
    };

    this.issues.set(issueId, record);

    return {
      success: true,
      issueId,
      consolidated: false
    };
  }

  /**
   * Endorses/upvotes an existing ward issue
   */
  endorseIssue(issueId) {
    const issue = this.issues.get(issueId);
    if (!issue) return { success: false, code: 'NOT_FOUND' };
    issue.endorsementsCount += 1;
    issue.updatedAt = new Date().toISOString();
    return { success: true, issueId, totalEndorsements: issue.endorsementsCount };
  }

  /**
   * Computes explainable priority ranking for a ward
   */
  getPrioritizedIssuesForWard(wardId) {
    const wId = String(wardId).trim().toUpperCase();
    const wardIssues = Array.from(this.issues.values()).filter(i => i.wardId === wId);

    const evaluated = wardIssues.map(issue => {
      const isCriticalSafetyBypass = issue.hazardSafetyLevel === HAZARD_SAFETY_LEVELS.LIFE_THREATENING_CRITICAL;

      // Normalize components between 0 and 100
      let safetyScore = 20;
      if (issue.hazardSafetyLevel === HAZARD_SAFETY_LEVELS.LIFE_THREATENING_CRITICAL) safetyScore = 100;
      else if (issue.hazardSafetyLevel === HAZARD_SAFETY_LEVELS.HIGH_RISK) safetyScore = 75;
      else if (issue.hazardSafetyLevel === HAZARD_SAFETY_LEVELS.MODERATE) safetyScore = 40;

      const vulnerableScore = issue.vulnerableImpactScore * 10;
      const endorsementScore = Math.min(100, issue.endorsementsCount * 10);
      const feasibilityScore = issue.feasibilityScore * 10;

      const compositeScore = isCriticalSafetyBypass
        ? 1000 // Highest priority bypass
        : Math.round(
            safetyScore * this.weights.safetyWeight +
            vulnerableScore * this.weights.vulnerableImpactWeight +
            endorsementScore * this.weights.communityEndorsementsWeight +
            feasibilityScore * this.weights.feasibilityWeight
          );

      return {
        issueId: issue.issueId,
        title: issue.title,
        hazardSafetyLevel: issue.hazardSafetyLevel,
        endorsementsCount: issue.endorsementsCount,
        isCriticalSafetyBypass,
        compositePriorityScore: compositeScore,
        scoreExplanation: {
          safetyContribution: safetyScore * this.weights.safetyWeight,
          vulnerableContribution: vulnerableScore * this.weights.vulnerableImpactWeight,
          endorsementContribution: endorsementScore * this.weights.communityEndorsementsWeight,
          feasibilityContribution: feasibilityScore * this.weights.feasibilityWeight,
          weightsApplied: this.weights,
          safetyBypassTriggered: isCriticalSafetyBypass
        }
      };
    });

    // Sort desc by priority
    evaluated.sort((a, b) => b.compositePriorityScore - a.compositePriorityScore);

    return {
      success: true,
      wardId: wId,
      totalCount: evaluated.length,
      prioritizedList: evaluated
    };
  }
}

export default WardIssuePrioritizationService;
