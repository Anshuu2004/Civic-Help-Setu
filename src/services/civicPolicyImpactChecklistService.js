/**
 * Civic Policy Change Impact Checklist Service
 * Issue #1688: Create a civic policy change impact checklist
 *
 * Implements a pre-publication dependency and downstream impact checklist:
 * - Maps statutory policy changes to affected downstream services, application forms, and guidance pages
 * - Blocks publication while unresolved impact dependencies remain unaddressed
 * - Allows designated reviewers to sign off on individual affected items or mark them UNAFFECTED with rationale
 * - Attaches an immutable revision summary upon publication
 */

export const IMPACT_ITEM_STATUS = {
  PENDING_REVIEW: 'PENDING_REVIEW',
  UPDATED_READY: 'UPDATED_READY',
  MARKED_UNAFFECTED: 'MARKED_UNAFFECTED'
};

export const POLICY_CHANGE_STATUS = {
  DRAFT: 'DRAFT',
  READY_FOR_PUBLICATION: 'READY_FOR_PUBLICATION',
  PUBLISHED: 'PUBLISHED'
};

export class CivicPolicyImpactChecklistService {
  constructor() {
    this.policyChanges = new Map(); // policyId -> PolicyChangeRecord
  }

  /**
   * Registers a proposed policy change and maps downstream impacted entities
   */
  createPolicyChange(policyId, payload, actor) {
    const { role, actorId } = actor || {};
    if (!['POLICY_EDITOR', 'ADMIN'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Only policy editors can draft policy change proposals.' };
    }

    const {
      title,
      summary,
      statutoryGazetteOrder,
      effectiveDate,
      impactedEntities = []
    } = payload || {};

    if (!policyId || !title || !statutoryGazetteOrder) {
      return { success: false, code: 'MISSING_FIELDS', message: 'policyId, title, and statutoryGazetteOrder are required.' };
    }

    const pid = String(policyId).trim().toUpperCase();
    const mappedEntities = (impactedEntities || []).map((item, idx) => ({
      entityId: item.entityId || `ent_${idx + 1}`,
      entityType: item.entityType || 'SERVICE_CATALOG_RECORD', // e.g. SERVICE_CATALOG_RECORD, FORM_TEMPLATE, GUIDANCE_PAGE
      entityTitle: item.entityTitle || item.entityId,
      status: IMPACT_ITEM_STATUS.PENDING_REVIEW,
      reviewedBy: null,
      rationale: null
    }));

    const record = {
      policyId: pid,
      title: String(title).trim(),
      summary: summary || '',
      statutoryGazetteOrder: String(statutoryGazetteOrder).trim(),
      effectiveDate: effectiveDate || new Date().toISOString().slice(0, 10),
      status: POLICY_CHANGE_STATUS.DRAFT,
      impactedEntities: mappedEntities,
      createdBy: actorId,
      publishedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    this.policyChanges.set(pid, record);

    return {
      success: true,
      policyId: pid,
      totalImpactedEntities: mappedEntities.length
    };
  }

  /**
   * Reviewer updates status of an individual downstream entity (UPDATED_READY or MARKED_UNAFFECTED)
   */
  reviewImpactEntity(policyId, entityId, reviewAction, actor, rationale = '') {
    const policy = this.policyChanges.get(policyId);
    if (!policy) return { success: false, code: 'NOT_FOUND' };

    const { role, actorId } = actor || {};
    if (!['POLICY_REVIEWER', 'ADMIN'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED' };
    }

    const entity = policy.impactedEntities.find(e => e.entityId === entityId);
    if (!entity) return { success: false, code: 'ENTITY_NOT_FOUND' };

    if (![IMPACT_ITEM_STATUS.UPDATED_READY, IMPACT_ITEM_STATUS.MARKED_UNAFFECTED].includes(reviewAction)) {
      return { success: false, code: 'INVALID_ACTION', message: 'Action must be UPDATED_READY or MARKED_UNAFFECTED.' };
    }

    if (reviewAction === IMPACT_ITEM_STATUS.MARKED_UNAFFECTED && !rationale.trim()) {
      return { success: false, code: 'RATIONALE_REQUIRED', message: 'A rationale is mandatory when marking an entity as unaffected.' };
    }

    entity.status = reviewAction;
    entity.reviewedBy = actorId;
    entity.rationale = rationale.trim() || null;
    policy.updatedAt = new Date().toISOString();

    const pendingCount = policy.impactedEntities.filter(e => e.status === IMPACT_ITEM_STATUS.PENDING_REVIEW).length;
    if (pendingCount === 0) {
      policy.status = POLICY_CHANGE_STATUS.READY_FOR_PUBLICATION;
    }

    return {
      success: true,
      entityId,
      entityStatus: entity.status,
      policyStatus: policy.status,
      remainingPendingCount: pendingCount
    };
  }

  /**
   * Publishes the policy change once all impact items are resolved
   */
  publishPolicyChange(policyId, actor) {
    const policy = this.policyChanges.get(policyId);
    if (!policy) return { success: false, code: 'NOT_FOUND' };

    const { role } = actor || {};
    if (!['POLICY_REVIEWER', 'ADMIN'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED' };
    }

    const unresolved = policy.impactedEntities.filter(e => e.status === IMPACT_ITEM_STATUS.PENDING_REVIEW);
    if (unresolved.length > 0) {
      return {
        success: false,
        code: 'UNRESOLVED_DEPENDENCIES',
        message: `Publication blocked: ${unresolved.length} downstream impact item(s) are still pending review.`,
        unresolvedEntities: unresolved.map(u => u.entityId)
      };
    }

    const now = new Date().toISOString();
    policy.status = POLICY_CHANGE_STATUS.PUBLISHED;
    policy.publishedAt = now;
    policy.updatedAt = now;

    return {
      success: true,
      policyId: policy.policyId,
      status: policy.status,
      publishedAt: policy.publishedAt,
      revisionSummary: {
        title: policy.title,
        gazetteOrder: policy.statutoryGazetteOrder,
        totalEntitiesAdapted: policy.impactedEntities.length,
        effectiveDate: policy.effectiveDate
      }
    };
  }
}

export default CivicPolicyImpactChecklistService;
