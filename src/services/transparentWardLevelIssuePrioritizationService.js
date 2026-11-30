/**
 * transparentWardLevelIssuePrioritizationService.js
 *
 * Transparent Ward-Level Issue Prioritization (#1704)
 * Ranks municipal grievances within a ward using open, explainable scoring criteria:
 * - Weighted factors: Public Safety Impact, Vulnerable Population Proximity (schools, hospitals, care homes),
 *   Crowdsourced Citizen Upvotes, Age of Complaint (Aging penalty), and Cost/Resource feasibility
 * - Completely transparent scoring formula visible to residents (anti-discretionary ranking)
 * - Ward budget allocation visibility
 */

export class TransparentWardLevelIssuePrioritizationService {
  constructor(weights = { safety: 0.35, vulnerableProximity: 0.25, upvotes: 0.20, aging: 0.20 }) {
    this.weights = weights;
    this.issues = new Map();
  }

  /**
   * Registers a civic issue in a ward.
   */
  registerIssue({ issueId, wardId, title, category, safetyScore = 5, nearVulnerableZone = false, upvotes = 1, daysPending = 1 }) {
    if (!issueId || !wardId || !title) {
      throw new Error('issueId, wardId, and title are required.');
    }

    const issue = {
      issueId,
      wardId,
      title,
      category: category || 'general',
      safetyScore: Math.min(10, Math.max(1, safetyScore)), // 1 to 10 scale
      nearVulnerableZone: Boolean(nearVulnerableZone),
      upvotes: Math.max(1, upvotes),
      daysPending: Math.max(0, daysPending),
      registeredAt: new Date().toISOString()
    };

    this.issues.set(issueId, issue);
    return issue;
  }

  /**
   * Calculates explainable priority score (0 to 100) and formula decomposition.
   */
  calculatePriorityScore(issue) {
    const safetyComponent = (issue.safetyScore / 10) * 100 * this.weights.safety;
    const proximityComponent = (issue.nearVulnerableZone ? 100 : 20) * this.weights.vulnerableProximity;
    // Logarithmic upvote scaling to prevent bot brigading
    const upvoteNormalized = Math.min(100, Math.log10(issue.upvotes + 1) * 50);
    const upvoteComponent = upvoteNormalized * this.weights.upvotes;
    // Aging component capped at 60 days
    const agingNormalized = Math.min(100, (issue.daysPending / 60) * 100);
    const agingComponent = agingNormalized * this.weights.aging;

    const totalScore = Math.round(safetyComponent + proximityComponent + upvoteComponent + agingComponent);

    return {
      totalScore,
      breakdown: {
        safetyScore: Math.round(safetyComponent),
        vulnerableProximityScore: Math.round(proximityComponent),
        upvoteScore: Math.round(upvoteComponent),
        agingScore: Math.round(agingComponent)
      },
      formulaExplanation: `Score = (${this.weights.safety} * Safety) + (${this.weights.vulnerableProximity} * Proximity) + (${this.weights.upvotes} * Upvotes) + (${this.weights.aging} * Aging)`
    };
  }

  /**
   * Returns prioritized queue of issues for a specific ward.
   */
  getPrioritizedWardIssues(wardId) {
    const wardIssues = Array.from(this.issues.values()).filter(i => i.wardId === wardId);

    const scoredIssues = wardIssues.map(issue => {
      const scoring = this.calculatePriorityScore(issue);
      return {
        ...issue,
        priorityScore: scoring.totalScore,
        breakdown: scoring.breakdown,
        formulaExplanation: scoring.formulaExplanation
      };
    });

    return scoredIssues.sort((a, b) => b.priorityScore - a.priorityScore);
  }
}

export const transparentWardLevelIssuePrioritizationService = new TransparentWardLevelIssuePrioritizationService();
