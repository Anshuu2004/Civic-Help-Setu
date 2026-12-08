/**
 * Civic Project Budget and Milestone Transparency Dashboard Service
 * Issue #1686: Build a civic project budget and milestone transparency dashboard
 *
 * Implements public works spending and project execution tracking:
 * - Links figures to official budget sanctions, administrative approvals, and portal URLs
 * - Explicit distinction between planned/sanctioned budget and actual expenditure
 * - Missing or pending accounting figures explicitly rendered as null / 'NOT_REPORTED' (never converted to 0)
 * - Milestone delivery progress (TARGET_DATE, COMPLETION_DATE, PHYSICAL_PERCENTAGE)
 * - Timestamped, attributable revision history for cost or deadline variations
 */

export const PROJECT_STATUS = {
  SANCTIONED: 'SANCTIONED',
  TENDERING: 'TENDERING',
  UNDER_CONSTRUCTION: 'UNDER_CONSTRUCTION',
  COMPLETED: 'COMPLETED',
  STALLED: 'STALLED'
};

export class CivicProjectBudgetDashboardService {
  constructor() {
    this.projects = new Map(); // projectId -> ProjectRecord
  }

  /**
   * Registers a public works or civic infrastructure project
   */
  registerProject(projectPayload, actor) {
    const { role, actorId } = actor || {};
    if (!['PUBLIC_WORKS_OFFICER', 'ADMIN', 'FINANCE_CONTROLLER'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Only public works or finance officers can register capital projects.' };
    }

    const {
      projectId,
      projectName,
      department,
      location,
      sanctionedBudgetInr,
      actualExpenditureInr, // Optional: if missing, stays null
      officialSanctionOrderNumber,
      officialSourceUrl,
      plannedCompletionDate,
      milestones = []
    } = projectPayload || {};

    if (!projectId || !projectName || !department || sanctionedBudgetInr === undefined) {
      return { success: false, code: 'MISSING_FIELDS', message: 'projectId, projectName, department, and sanctionedBudgetInr are required.' };
    }

    const now = new Date().toISOString();
    const pid = String(projectId).trim().toUpperCase();

    const record = {
      projectId: pid,
      projectName: String(projectName).trim(),
      department: String(department).trim(),
      location: location || 'Municipal Jurisdiction',
      status: PROJECT_STATUS.SANCTIONED,
      sanctionedBudgetInr: Number(sanctionedBudgetInr),
      // Missing data must explicitly NOT be rendered as zero
      actualExpenditureInr: actualExpenditureInr !== undefined && actualExpenditureInr !== null
        ? Number(actualExpenditureInr)
        : null,
      officialSanctionOrderNumber: officialSanctionOrderNumber || 'SANCTION/NOT_CITED',
      officialSourceUrl: officialSourceUrl || null,
      plannedCompletionDate: plannedCompletionDate || null,
      actualCompletionDate: null,
      physicalCompletionPercentage: 0,
      milestones: Array.isArray(milestones) ? milestones : [],
      registeredBy: actorId,
      createdAt: now,
      updatedAt: now,
      variationHistory: [
        {
          action: 'PROJECT_SANCTIONED',
          actor: actorId,
          budgetInr: sanctionedBudgetInr,
          timestamp: now
        }
      ]
    };

    this.projects.set(pid, record);

    return {
      success: true,
      projectId: pid,
      record
    };
  }

  /**
   * Updates project expenditure, milestones, or timeline variations
   */
  updateProgress(projectId, updatePayload, actor) {
    const project = this.projects.get(projectId);
    if (!project) return { success: false, code: 'NOT_FOUND' };

    const { role, actorId } = actor || {};
    if (!['PUBLIC_WORKS_OFFICER', 'ADMIN', 'FINANCE_CONTROLLER'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED' };
    }

    const now = new Date().toISOString();
    const variations = [];

    if (updatePayload.actualExpenditureInr !== undefined) {
      const oldExp = project.actualExpenditureInr;
      project.actualExpenditureInr = updatePayload.actualExpenditureInr !== null ? Number(updatePayload.actualExpenditureInr) : null;
      variations.push(`Expenditure updated from ${oldExp !== null ? '₹' + oldExp : 'Unreported'} to ${project.actualExpenditureInr !== null ? '₹' + project.actualExpenditureInr : 'Unreported'}`);
    }

    if (updatePayload.physicalCompletionPercentage !== undefined) {
      project.physicalCompletionPercentage = Math.min(100, Math.max(0, Number(updatePayload.physicalCompletionPercentage)));
    }

    if (updatePayload.status && Object.values(PROJECT_STATUS).includes(updatePayload.status)) {
      project.status = updatePayload.status;
      if (project.status === PROJECT_STATUS.COMPLETED) {
        project.actualCompletionDate = now.slice(0, 10);
      }
    }

    if (Array.isArray(updatePayload.milestones)) {
      project.milestones = updatePayload.milestones;
    }

    project.updatedAt = now;
    project.variationHistory.push({
      action: 'PROGRESS_UPDATED',
      actor: actorId,
      variations,
      timestamp: now,
      remarks: updatePayload.remarks || 'Periodic progress revision.'
    });

    return {
      success: true,
      projectId,
      status: project.status,
      physicalCompletionPercentage: project.physicalCompletionPercentage,
      actualExpenditureInr: project.actualExpenditureInr
    };
  }

  /**
   * Retrieves public dashboard overview ensuring null figures are not coerced to 0
   */
  getProjectSummary(projectId) {
    const p = this.projects.get(projectId);
    if (!p) return null;

    const expenditureStatus = p.actualExpenditureInr === null
      ? 'DATA_PENDING_AUDIT'
      : p.actualExpenditureInr > p.sanctionedBudgetInr
      ? 'BUDGET_OVERRUN'
      : 'WITHIN_BUDGET';

    return {
      projectId: p.projectId,
      projectName: p.projectName,
      department: p.department,
      status: p.status,
      budget: {
        sanctionedInr: p.sanctionedBudgetInr,
        actualInr: p.actualExpenditureInr, // Remains null if missing, never 0
        expenditureStatus,
        sourceSanctionOrder: p.officialSanctionOrderNumber,
        sourceUrl: p.officialSourceUrl
      },
      timeline: {
        plannedCompletionDate: p.plannedCompletionDate,
        actualCompletionDate: p.actualCompletionDate,
        physicalPercentage: p.physicalCompletionPercentage
      },
      milestones: p.milestones,
      revisionCount: p.variationHistory.length
    };
  }
}

export default CivicProjectBudgetDashboardService;
