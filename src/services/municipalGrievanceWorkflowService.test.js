import { describe, it, expect, beforeEach } from 'vitest';
import {
  MunicipalGrievanceWorkflowService,
  ESCALATION_STAGES,
  GRIEVANCE_STATUS,
  REASON_CODES
} from './municipalGrievanceWorkflowService';

describe('MunicipalGrievanceWorkflowService', () => {
  let service;

  beforeEach(() => {
    service = new MunicipalGrievanceWorkflowService({
      slaHours: {
        [ESCALATION_STAGES.WARD_OFFICER]: 24,
        [ESCALATION_STAGES.ZONAL_COMMISSIONER]: 48,
        [ESCALATION_STAGES.APPELLATE_AUTHORITY]: 72
      }
    });
  });

  it('creates a grievance with initial WARD_OFFICER stage and target SLA timestamp', () => {
    const res = service.createGrievance('citizen_1', {
      title: 'Water pipe leak on main road',
      department: 'WATER_SUPPLY',
      wardNumber: 'Ward 14'
    });

    expect(res.success).toBe(true);
    expect(res.grievance.grievanceId).toBeDefined();
    expect(res.grievance.currentStage).toBe(ESCALATION_STAGES.WARD_OFFICER);
    expect(res.grievance.status).toBe(GRIEVANCE_STATUS.SUBMITTED);
    expect(res.grievance.auditTrail.length).toBe(1);
  });

  it('allows authorized reviewer to escalate case with reason code and updates SLA', () => {
    const created = service.createGrievance('citizen_1', {
      title: 'Streetlight pole damaged',
      department: 'ELECTRICAL',
      wardNumber: 'Ward 22'
    });

    const res = service.reviewGrievance(
      created.grievance.grievanceId,
      { actorId: 'officer_ward', role: 'OFFICER' },
      {
        action: 'ESCALATE',
        reasonCode: REASON_CODES.BUDGET_ALLOCATION_REQUIRED,
        remarks: 'Replacement requires zonal budget approval.'
      }
    );

    expect(res.success).toBe(true);
    expect(res.grievance.currentStage).toBe(ESCALATION_STAGES.ZONAL_COMMISSIONER);
    expect(res.grievance.status).toBe(GRIEVANCE_STATUS.IN_PROGRESS);
    expect(res.grievance.auditTrail.length).toBe(2);
    expect(res.grievance.auditTrail[1].reasonCode).toBe(REASON_CODES.BUDGET_ALLOCATION_REQUIRED);
  });

  it('rejects unauthorized reviewer attempts', () => {
    const created = service.createGrievance('citizen_1', {
      title: 'Sewage overflow',
      department: 'DRAINAGE',
      wardNumber: 'Ward 05'
    });

    const attempt = service.reviewGrievance(
      created.grievance.grievanceId,
      { actorId: 'random_user', role: 'CITIZEN' },
      { action: 'RESOLVE', reasonCode: REASON_CODES.SATISFACTORILY_RESOLVED }
    );

    expect(attempt.success).toBe(false);
    expect(attempt.code).toBe('UNAUTHORIZED');
  });

  it('preserves decision history and advances stage when citizen appeals a rejection', () => {
    const created = service.createGrievance('citizen_1', {
      title: 'Pothole near primary health center',
      department: 'ROADS',
      wardNumber: 'Ward 08'
    });

    // Officer rejects
    service.reviewGrievance(
      created.grievance.grievanceId,
      { actorId: 'officer_1', role: 'OFFICER' },
      { action: 'REJECT', reasonCode: REASON_CODES.LACK_OF_JURISDICTION, remarks: 'PWD jurisdiction road.' }
    );

    // Citizen files appeal with evidence
    const appealRes = service.fileAppeal(created.grievance.grievanceId, 'citizen_1', {
      grounds: 'Road is registered under municipal council gazette map 2024, not PWD.',
      evidence: ['https://storage.local/gazette_map_extract.pdf']
    });

    expect(appealRes.success).toBe(true);
    expect(appealRes.grievance.status).toBe(GRIEVANCE_STATUS.APPEALED);
    expect(appealRes.grievance.currentStage).toBe(ESCALATION_STAGES.ZONAL_COMMISSIONER);
    expect(appealRes.grievance.appeals.length).toBe(1);
    expect(appealRes.grievance.appeals[0].priorStatus).toBe(GRIEVANCE_STATUS.REJECTED);
  });

  it('flags overdue cases without silently altering primary status', () => {
    const created = service.createGrievance('citizen_1', {
      title: 'Garbage dump clearance',
      department: 'SANITATION',
      wardNumber: 'Ward 01'
    });

    // Reference time 48 hours later (Ward SLA is 24 hours)
    const future = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const overdue = service.evaluateOverdueStatus(future);

    expect(overdue.length).toBe(1);
    expect(overdue[0].grievanceId).toBe(created.grievance.grievanceId);

    const record = service.getGrievance(created.grievance.grievanceId);
    expect(record.isOverdue).toBe(true);
    expect(record.status).toBe(GRIEVANCE_STATUS.SUBMITTED); // Status is NOT mutated
  });
});
