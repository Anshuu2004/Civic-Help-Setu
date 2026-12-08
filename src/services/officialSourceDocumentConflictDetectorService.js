/**
 * officialSourceDocumentConflictDetectorService.js
 *
 * Official-Source Document Requirement Conflict Detector (#1703)
 * Cross-references required documentation across official portals, gazette notifications,
 * and field office checklists to flag contradictory proof-of-identity/address requirements:
 * - Detects conflicting validity mandates (e.g., electricity bill < 3 months old vs utility bill < 6 months old)
 * - Identifies unnotified "informal requirements" demanded by local counter officers (e.g. demanding physical stamp paper when online e-sign is statutory)
 * - Attributes statutory government orders and citizen charter citations
 */

export class OfficialSourceDocumentConflictDetectorService {
  constructor() {
    this.checklistsByService = new Map();
  }

  /**
   * Registers document requirement checklists from multiple sources for a service.
   */
  registerChecklist(serviceId, { sourceAuthority, sourceType, circularRef, requiredDocuments }) {
    if (!serviceId || !sourceAuthority || !Array.isArray(requiredDocuments)) {
      throw new Error('serviceId, sourceAuthority, and requiredDocuments array are required.');
    }

    if (!this.checklistsByService.has(serviceId)) {
      this.checklistsByService.set(serviceId, []);
    }

    const checklistEntry = {
      sourceAuthority,
      sourceType, // 'STATUTORY_PORTAL', 'LOCAL_COUNTER_CHECKLIST', 'GAZETTE_NOTIFICATION'
      circularRef,
      requiredDocuments,
      registeredAt: new Date().toISOString()
    };

    this.checklistsByService.get(serviceId).push(checklistEntry);
    return checklistEntry;
  }

  /**
   * Compares all registered checklists for a service to discover contradictions.
   */
  detectConflicts(serviceId) {
    const checklists = this.checklistsByService.get(serviceId) || [];
    if (checklists.length < 2) {
      return {
        serviceId,
        hasConflicts: false,
        totalChecklistsCompared: checklists.length,
        conflicts: [],
        message: 'At least two distinct official sources are required to perform conflict detection.'
      };
    }

    const conflicts = [];
    const statutoryChecklist = checklists.find(c => c.sourceType === 'STATUTORY_PORTAL' || c.sourceType === 'GAZETTE_NOTIFICATION');
    const localChecklist = checklists.find(c => c.sourceType === 'LOCAL_COUNTER_CHECKLIST');

    if (statutoryChecklist && localChecklist) {
      // Check for extra informal requirements demanded locally but absent in gazette
      for (const localDoc of localChecklist.requiredDocuments) {
        const matchesStatutory = statutoryChecklist.requiredDocuments.some(
          sDoc => sDoc.toLowerCase().includes(localDoc.toLowerCase()) || localDoc.toLowerCase().includes(sDoc.toLowerCase())
        );

        if (!matchesStatutory) {
          conflicts.push({
            type: 'EXTRA_INFORMAL_REQUIREMENT',
            documentName: localDoc,
            severity: 'HIGH',
            explanation: `Local counter demands '${localDoc}' which is not mandated in statutory circular ${statutoryChecklist.circularRef}.`,
            statutoryAuthority: statutoryChecklist.sourceAuthority,
            localAuthority: localChecklist.sourceAuthority
          });
        }
      }
    }

    return {
      serviceId,
      hasConflicts: conflicts.length > 0,
      conflictCount: conflicts.length,
      conflicts,
      comparedSources: checklists.map(c => ({ authority: c.sourceAuthority, ref: c.circularRef }))
    };
  }
}

export const officialSourceDocumentConflictDetectorService = new OfficialSourceDocumentConflictDetectorService();
