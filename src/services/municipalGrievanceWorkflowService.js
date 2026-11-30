/**
 * Municipal Grievance Escalation and Appeal Workflow Service
 * Issue #1669: Design a transparent municipal grievance escalation and appeal workflow
 *
 * Implements a staged escalation pipeline for municipal civic complaints:
 * - Staged escalation levels: WARD_OFFICER (L1) -> ZONAL_COMMISSIONER (L2) -> APPELLATE_AUTHORITY (L3)
 * - Configurable statutory response windows (SLA hours) per level
 * - Action reason codes (e.g., JURISDICTION_MISMATCH, INSUFFICIENT_EVIDENCE, SYSTEMIC_REPAIR_SCHEDULED)
 * - Citizen appeal filing preserving original case decisions and evidence links
 * - Overdue case detection flagging SLA breach without silently mutating status
 * - Immutable, chronological audit event history
 */

export const ESCALATION_STAGES = {
  WARD_OFFICER: 'WARD_OFFICER',
  ZONAL_COMMISSIONER: 'ZONAL_COMMISSIONER',
  APPELLATE_AUTHORITY: 'APPELLATE_AUTHORITY'
};

export const GRIEVANCE_STATUS = {
  SUBMITTED: 'SUBMITTED',
  IN_PROGRESS: 'IN_PROGRESS',
  RESOLVED: 'RESOLVED',
  REJECTED: 'REJECTED',
  APPEALED: 'APPEALED',
  RETURNED_FOR_INFO: 'RETURNED_FOR_INFO',
  CLOSED: 'CLOSED'
};

export const REASON_CODES = {
  LACK_OF_JURISDICTION: 'LACK_OF_JURISDICTION',
  INSUFFICIENT_EVIDENCE: 'INSUFFICIENT_EVIDENCE',
  DUPLICATE_REPORT: 'DUPLICATE_REPORT',
  BUDGET_ALLOCATION_REQUIRED: 'BUDGET_ALLOCATION_REQUIRED',
  FIELD_INSPECTION_PENDING: 'FIELD_INSPECTION_PENDING',
  SATISFACTORILY_RESOLVED: 'SATISFACTORILY_RESOLVED',
  CITIZEN_APPEAL_FILED: 'CITIZEN_APPEAL_FILED'
};

const DEFAULT_SLA_HOURS = {
  [ESCALATION_STAGES.WARD_OFFICER]: 72, // 3 days
  [ESCALATION_STAGES.ZONAL_COMMISSIONER]: 120, // 5 days
  [ESCALATION_STAGES.APPELLATE_AUTHORITY]: 168 // 7 days
};

export class MunicipalGrievanceWorkflowService {
  constructor(options = {}) {
    this.slaHours = { ...DEFAULT_SLA_HOURS, ...(options.slaHours || {}) };
    this.grievances = new Map(); // grievanceId -> GrievanceRecord
  }

  /**
   * Registers a new municipal grievance
   */
  createGrievance(userId, payload) {
    if (!userId || typeof userId !== 'string') {
      return { success: false, code: 'UNAUTHORIZED', message: 'User identification required.' };
    }

    const title = (payload.title || '').trim();
    const department = (payload.department || '').trim();
    const wardNumber = (payload.wardNumber || '').trim();

    if (!title || !department || !wardNumber) {
      return {
        success: false,
        code: 'INVALID_INPUT',
        message: 'Title, department, and wardNumber are required.'
      };
    }

    const now = new Date();
    const grievanceId = `grv_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const currentStage = ESCALATION_STAGES.WARD_OFFICER;
    const slaLimitMs = this.slaHours[currentStage] * 60 * 60 * 1000;
    const targetDueAt = new Date(now.getTime() + slaLimitMs).toISOString();

    const record = {
      grievanceId,
      userId,
      title,
      description: (payload.description || '').trim(),
      department,
      wardNumber,
      status: GRIEVANCE_STATUS.SUBMITTED,
      currentStage,
      targetDueAt,
      isOverdue: false,
      evidenceLinks: Array.isArray(payload.evidenceLinks) ? payload.evidenceLinks : [],
      appeals: [],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      auditTrail: [
        {
          event: 'GRIEVANCE_FILED',
          stage: currentStage,
          actor: userId,
          role: 'CITIZEN',
          timestamp: now.toISOString(),
          notes: 'Grievance registered at Ward level.'
        }
      ]
    };

    this.grievances.set(grievanceId, record);

    return {
      success: true,
      grievance: record
    };
  }

  /**
   * Reviewer action (Escalate, Return, Resolve, Reject)
   */
  reviewGrievance(grievanceId, actor, actionData) {
    const record = this.grievances.get(grievanceId);
    if (!record) {
      return { success: false, code: 'NOT_FOUND', message: 'Grievance not found.' };
    }

    const { role, actorId } = actor || {};
    if (!['OFFICER', 'ZONAL_OFFICER', 'COMMISSIONER', 'ADMIN'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Reviewer lacks administrative authorization.' };
    }

    const { action, reasonCode, remarks } = actionData || {};
    if (!reasonCode || !Object.values(REASON_CODES).includes(reasonCode)) {
      return { success: false, code: 'INVALID_REASON_CODE', message: 'A valid statutory reason code is required.' };
    }

    const now = new Date();
    const oldStatus = record.status;
    const oldStage = record.currentStage;

    if (action === 'ESCALATE') {
      if (record.currentStage === ESCALATION_STAGES.WARD_OFFICER) {
        record.currentStage = ESCALATION_STAGES.ZONAL_COMMISSIONER;
      } else if (record.currentStage === ESCALATION_STAGES.ZONAL_COMMISSIONER) {
        record.currentStage = ESCALATION_STAGES.APPELLATE_AUTHORITY;
      } else {
        return { success: false, code: 'MAX_ESCALATION_REACHED', message: 'Case is already at Appellate Authority level.' };
      }

      record.status = GRIEVANCE_STATUS.IN_PROGRESS;
      const slaLimitMs = this.slaHours[record.currentStage] * 60 * 60 * 1000;
      record.targetDueAt = new Date(now.getTime() + slaLimitMs).toISOString();
      record.isOverdue = false;
    } else if (action === 'RESOLVE') {
      record.status = GRIEVANCE_STATUS.RESOLVED;
    } else if (action === 'REJECT') {
      record.status = GRIEVANCE_STATUS.REJECTED;
    } else if (action === 'RETURN_FOR_INFO') {
      record.status = GRIEVANCE_STATUS.RETURNED_FOR_INFO;
    } else {
      return { success: false, code: 'UNKNOWN_ACTION', message: 'Unsupported review action.' };
    }

    record.updatedAt = now.toISOString();
    record.auditTrail.push({
      event: `CASE_${action}`,
      stage: record.currentStage,
      previousStage: oldStage,
      previousStatus: oldStatus,
      newStatus: record.status,
      reasonCode,
      remarks: remarks || '',
      actor: actorId,
      role,
      timestamp: now.toISOString()
    });

    return {
      success: true,
      grievance: record
    };
  }

  /**
   * Citizen files an appeal against rejection or inadequate resolution
   */
  fileAppeal(grievanceId, userId, appealData) {
    const record = this.grievances.get(grievanceId);
    if (!record) {
      return { success: false, code: 'NOT_FOUND', message: 'Grievance not found.' };
    }

    if (record.userId !== userId) {
      return { success: false, code: 'FORBIDDEN', message: 'Cannot file an appeal on another citizen’s grievance.' };
    }

    if (![GRIEVANCE_STATUS.REJECTED, GRIEVANCE_STATUS.RESOLVED].includes(record.status)) {
      return {
        success: false,
        code: 'APPEAL_PRECONDITION_FAILED',
        message: 'Appeals can only be submitted against REJECTED or RESOLVED cases.'
      };
    }

    const grounds = (appealData.grounds || '').trim();
    if (grounds.length < 15) {
      return {
        success: false,
        code: 'INSUFFICIENT_GROUNDS',
        message: 'Appeal grounds must provide at least 15 characters explaining why the prior decision was incorrect.'
      };
    }

    const now = new Date();
    const appealId = `apl_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;

    const priorStage = record.currentStage;
    const nextStage = priorStage === ESCALATION_STAGES.WARD_OFFICER
      ? ESCALATION_STAGES.ZONAL_COMMISSIONER
      : ESCALATION_STAGES.APPELLATE_AUTHORITY;

    const appealRecord = {
      appealId,
      priorStatus: record.status,
      priorStage,
      grounds,
      additionalEvidence: Array.isArray(appealData.evidence) ? appealData.evidence : [],
      filedAt: now.toISOString()
    };

    record.appeals.push(appealRecord);
    record.status = GRIEVANCE_STATUS.APPEALED;
    record.currentStage = nextStage;

    const slaLimitMs = this.slaHours[nextStage] * 60 * 60 * 1000;
    record.targetDueAt = new Date(now.getTime() + slaLimitMs).toISOString();
    record.isOverdue = false;
    record.updatedAt = now.toISOString();

    record.auditTrail.push({
      event: 'APPEAL_FILED',
      appealId,
      stage: nextStage,
      actor: userId,
      role: 'CITIZEN',
      timestamp: now.toISOString(),
      notes: grounds
    });

    return {
      success: true,
      appealId,
      grievance: record
    };
  }

  /**
   * Flags overdue cases without silently modifying their lifecycle status
   */
  evaluateOverdueStatus(now = new Date()) {
    const overdueList = [];
    const nowMs = now.getTime();

    for (const record of this.grievances.values()) {
      if ([GRIEVANCE_STATUS.RESOLVED, GRIEVANCE_STATUS.CLOSED, GRIEVANCE_STATUS.REJECTED].includes(record.status)) {
        continue;
      }

      const dueMs = new Date(record.targetDueAt).getTime();
      if (nowMs > dueMs) {
        if (!record.isOverdue) {
          record.isOverdue = true;
          record.auditTrail.push({
            event: 'SLA_BREACH_FLAGGED',
            stage: record.currentStage,
            actor: 'SYSTEM',
            role: 'AUTOMATION',
            timestamp: now.toISOString(),
            notes: `SLA target expired on ${record.targetDueAt}`
          });
        }
        overdueList.push({
          grievanceId: record.grievanceId,
          stage: record.currentStage,
          status: record.status,
          targetDueAt: record.targetDueAt
        });
      }
    }

    return overdueList;
  }

  getGrievance(grievanceId) {
    return this.grievances.get(grievanceId) || null;
  }
}

export default MunicipalGrievanceWorkflowService;
