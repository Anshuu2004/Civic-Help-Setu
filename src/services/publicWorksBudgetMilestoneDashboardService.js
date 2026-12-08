/**
 * publicWorksBudgetMilestoneDashboardService.js
 *
 * Public Works Budget and Milestone Dashboard (#1705)
 * Tracks infrastructure projects (roads, storm drains, footpaths, parks) with full fiscal and physical transparency:
 * - Budget sanctions, fund utilization, contractor allocations, and expenditure records
 * - Phase-wise milestone deliverables with target vs actual completion dates
 * - Delay penalty monitoring and official tender contract attribution
 */

export const PROJECT_STATUS = {
  SANCTIONED: 'SANCTIONED',
  TENDER_AWARDED: 'TENDER_AWARDED',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  DELAYED: 'DELAYED'
};

export class PublicWorksBudgetMilestoneDashboardService {
  constructor() {
    this.projects = new Map();
  }

  /**
   * Registers a public works project.
   */
  registerProject({ projectId, title, wardId, sanctionedBudgetInr, executingAgency, contractorName, tenderRef, targetCompletionDate }) {
    if (!projectId || !title || !sanctionedBudgetInr) {
      throw new Error('projectId, title, and sanctionedBudgetInr are required.');
    }

    const project = {
      projectId,
      title,
      wardId: wardId || 'Citywide',
      sanctionedBudgetInr,
      fundsDisbursedInr: 0,
      executingAgency: executingAgency || 'Bruhat Bengaluru Mahanagara Palike (BBMP) - PWD',
      contractorName: contractorName || 'Pending Award',
      tenderRef: tenderRef || 'N/A',
      status: PROJECT_STATUS.SANCTIONED,
      targetCompletionDate,
      milestones: [],
      createdAt: new Date().toISOString()
    };

    this.projects.set(projectId, project);
    return project;
  }

  /**
   * Adds an observable milestone deliverable to a project.
   */
  addMilestone(projectId, { milestoneId, title, targetDate, budgetSharePercent = 0 }) {
    const project = this.projects.get(projectId);
    if (!project) {
      throw new Error(`Project '${projectId}' not found.`);
    }

    const milestone = {
      milestoneId: milestoneId || `m_${Date.now()}`,
      title,
      targetDate,
      budgetSharePercent,
      isCompleted: false,
      completedDate: null
    };

    project.milestones.push(milestone);
    return milestone;
  }

  /**
   * Updates milestone completion and fund disbursement.
   */
  completeMilestone(projectId, milestoneId, { completionDate = new Date().toISOString().split('T')[0], disbursementAmountInr = 0 }) {
    const project = this.projects.get(projectId);
    if (!project) {
      throw new Error(`Project '${projectId}' not found.`);
    }

    const milestone = project.milestones.find(m => m.milestoneId === milestoneId);
    if (!milestone) {
      throw new Error(`Milestone '${milestoneId}' not found.`);
    }

    milestone.isCompleted = true;
    milestone.completedDate = completionDate;
    project.fundsDisbursedInr += disbursementAmountInr;

    // Check overall project status
    const allCompleted = project.milestones.every(m => m.isCompleted);
    if (allCompleted) {
      project.status = PROJECT_STATUS.COMPLETED;
    } else {
      project.status = PROJECT_STATUS.IN_PROGRESS;
    }

    return project;
  }

  /**
   * Computes fiscal utilization and delay diagnostics.
   */
  getProjectSummary(projectId) {
    const project = this.projects.get(projectId);
    if (!project) return null;

    const utilizationRate = ((project.fundsDisbursedInr / project.sanctionedBudgetInr) * 100).toFixed(1);
    const completedMilestones = project.milestones.filter(m => m.isCompleted).length;
    const totalMilestones = project.milestones.length;

    const isOverdue = project.targetCompletionDate && new Date(project.targetCompletionDate) < new Date() && project.status !== PROJECT_STATUS.COMPLETED;

    return {
      projectId: project.projectId,
      title: project.title,
      wardId: project.wardId,
      sanctionedBudgetInr: project.sanctionedBudgetInr,
      fundsDisbursedInr: project.fundsDisbursedInr,
      utilizationPercentage: `${utilizationRate}%`,
      milestoneProgress: `${completedMilestones}/${totalMilestones}`,
      status: isOverdue ? PROJECT_STATUS.DELAYED : project.status,
      executingAgency: project.executingAgency,
      tenderRef: project.tenderRef,
      contractorName: project.contractorName,
      milestones: project.milestones
    };
  }
}

export const publicWorksBudgetMilestoneDashboardService = new PublicWorksBudgetMilestoneDashboardService();
