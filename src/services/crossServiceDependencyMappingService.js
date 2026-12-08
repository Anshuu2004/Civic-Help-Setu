/**
 * Cross-Service Prerequisite Dependency Mapping Service
 * Issue #1672: Implement cross-service prerequisite dependency mapping
 *
 * Models DAG prerequisite relationships between civic services:
 * - Direct prerequisite definitions with official gazette / portal citations and last-verified timestamps
 * - Cycle detection rejecting circular dependency graphs (e.g. A -> B -> C -> A)
 * - Citizen plan sequencing resolving ordered completion tasks and identifying blockers
 * - Administrative curation with validation
 */

export class CrossServiceDependencyMappingService {
  constructor() {
    this.dependencies = new Map(); // targetServiceCode -> Array(DependencyDefinition)
  }

  /**
   * Adds a prerequisite dependency for a service with cycle detection
   */
  addDependency(targetServiceCode, dependencyPayload, actor) {
    if (!targetServiceCode || !dependencyPayload) {
      return { success: false, code: 'INVALID_INPUT', message: 'Target service and payload required.' };
    }

    const { role } = actor || {};
    if (role !== 'CATALOG_ADMIN' && role !== 'ADMIN') {
      return { success: false, code: 'UNAUTHORIZED', message: 'Only catalog administrators can configure service dependencies.' };
    }

    const {
      prerequisiteServiceCode,
      prerequisiteName,
      sourceUrl,
      lastVerifiedDate,
      mandatory = true,
      conditionDescription = ''
    } = dependencyPayload;

    if (!prerequisiteServiceCode || !prerequisiteName || !sourceUrl) {
      return {
        success: false,
        code: 'MISSING_FIELDS',
        message: 'prerequisiteServiceCode, prerequisiteName, and sourceUrl are mandatory.'
      };
    }

    const targetCode = String(targetServiceCode).trim().toUpperCase();
    const prereqCode = String(prerequisiteServiceCode).trim().toUpperCase();

    if (targetCode === prereqCode) {
      return {
        success: false,
        code: 'SELF_DEPENDENCY',
        message: 'A service cannot have itself as a prerequisite.'
      };
    }

    // Check if adding prereqCode -> targetCode introduces a cycle
    if (this._wouldCreateCycle(targetCode, prereqCode)) {
      return {
        success: false,
        code: 'CYCLE_DETECTED',
        message: `Adding dependency from '${prereqCode}' to '${targetCode}' creates a circular dependency.`
      };
    }

    if (!this.dependencies.has(targetCode)) {
      this.dependencies.set(targetCode, []);
    }

    const existingList = this.dependencies.get(targetCode);
    const alreadyExists = existingList.some(d => d.prerequisiteServiceCode === prereqCode);
    if (alreadyExists) {
      return { success: false, code: 'DUPLICATE_DEPENDENCY', message: 'Dependency already configured.' };
    }

    const depRecord = {
      prerequisiteServiceCode: prereqCode,
      prerequisiteName,
      sourceUrl,
      lastVerifiedDate: lastVerifiedDate || new Date().toISOString().slice(0, 10),
      mandatory: Boolean(mandatory),
      conditionDescription
    };

    existingList.push(depRecord);

    return {
      success: true,
      targetServiceCode: targetCode,
      dependency: depRecord
    };
  }

  /**
   * Detects if targetCode can already reach prereqCode through downstream links
   */
  _wouldCreateCycle(targetCode, prereqCode) {
    const visited = new Set();
    const stack = [prereqCode];

    while (stack.length > 0) {
      const current = stack.pop();
      if (current === targetCode) {
        return true;
      }
      if (!visited.has(current)) {
        visited.add(current);
        const nextPrereqs = (this.dependencies.get(current) || []).map(d => d.prerequisiteServiceCode);
        for (const n of nextPrereqs) {
          stack.push(n);
        }
      }
    }

    return false;
  }

  /**
   * Retrieves all prerequisites for a target service
   */
  getPrerequisites(serviceCode) {
    const code = String(serviceCode).trim().toUpperCase();
    return this.dependencies.get(code) || [];
  }

  /**
   * Resolves execution sequence and current blockers given applicant's completed services
   */
  resolveExecutionPlan(targetServiceCode, completedServiceCodes = []) {
    const targetCode = String(targetServiceCode).trim().toUpperCase();
    const completedSet = new Set((completedServiceCodes || []).map(c => String(c).trim().toUpperCase()));

    const executionOrder = [];
    const blockers = [];
    const visited = new Set();

    const traverse = (code) => {
      if (visited.has(code)) return;
      visited.add(code);

      const prereqs = this.dependencies.get(code) || [];
      for (const p of prereqs) {
        traverse(p.prerequisiteServiceCode);

        const isCompleted = completedSet.has(p.prerequisiteServiceCode);
        if (!isCompleted && p.mandatory) {
          blockers.push({
            blockedService: code,
            missingPrerequisite: p.prerequisiteServiceCode,
            prerequisiteName: p.prerequisiteName,
            sourceUrl: p.sourceUrl,
            lastVerifiedDate: p.lastVerifiedDate
          });
        }
      }

      executionOrder.push(code);
    };

    traverse(targetCode);

    return {
      success: true,
      targetService: targetCode,
      isReadyToApply: blockers.length === 0,
      blockerCount: blockers.length,
      blockers,
      recommendedExecutionOrder: executionOrder
    };
  }
}

export default CrossServiceDependencyMappingService;
