/**
 * Public Toilet Business Logic & Orchestration Service (#758)
 *
 * Provides typed operations for listing, searching, filtering, cleaning verification,
 * maintenance lifecycle management, citizen feedback moderation, and RBAC enforcement.
 *
 * Invariants:
 *  - Enforces least-privilege roles (citizen, operator, reviewer, admin).
 *  - Operators are scoped to their assigned municipal jurisdiction/ward.
 *  - Zero PII stored or surfaced in public views.
 *  - State transitions strictly validated against domain state machines.
 */

import {
  FACILITY_STATUS,
  TICKET_STATUS,
  canTransitionFacilityStatus,
  canTransitionTicketStatus,
  calculateOperatingStatus,
  validatePublicFacility,
  validateCleaningEvent,
  validateMaintenanceTicket,
  validateFeedbackReport,
  validateCorrectionReport,
  maskPublicFacility,
  sanitizeText,
  getVerificationStatus,
  CORRECTION_FIELDS,
  SOURCE_STATUS,
} from '../data/publicToiletContract.js';

import {
  loadFacilities,
  saveFacility,
  getFacilityById,
  saveCleaningEvent,
  loadMaintenanceTickets,
  saveMaintenanceTicket,
  loadFeedbackReports,
  saveFeedbackReport,
  saveAllFeedbackReports,
  loadCorrectionReports,
  saveCorrectionReport,
  saveAllCorrectionReports,
  recordAuditEvent,
} from './publicToiletStorage.js';

const clean = (val) => (typeof val === 'string' ? val.trim().toLowerCase() : '');

const EARTH_RADIUS_M = 6371000;

const distanceInMetres = (a, b) => {
  if (!a || !b) return Number.POSITIVE_INFINITY;
  const lat1 = Number(a.latitude);
  const lon1 = Number(a.longitude);
  const lat2 = Number(b.latitude);
  const lon2 = Number(b.longitude);
  if ([lat1, lon1, lat2, lon2].some((value) => !Number.isFinite(value))) return Number.POSITIVE_INFINITY;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const originLat = toRad((lat1 + lat2) / 2);
  const latDistance = dLat * EARTH_RADIUS_M;
  const lonDistance = dLon * EARTH_RADIUS_M * Math.cos(originLat);
  return Math.round(Math.sqrt(latDistance * latDistance + lonDistance * lonDistance));
};

const normalizeName = (value) => clean(value)
  .replace(/[^a-z0-9\s]/g, ' ')
  .replace(/\b(public|toilet|toilets|complex|restroom|restrooms|washroom|washrooms|convenience|facility)\b/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const nameSimilarity = (left, right) => {
  const a = new Set(normalizeName(left).split(' ').filter(Boolean));
  const b = new Set(normalizeName(right).split(' ').filter(Boolean));
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  a.forEach((token) => { if (b.has(token)) intersection += 1; });
  return intersection / (a.size + b.size - intersection);
};

/**
 * Lists public toilets with multi-facet filtering and pagination.
 */
export const listToilets = ({
  state = '',
  district = '',
  ward = '',
  status = 'all',
  category = 'all',
  feeType = 'all',
  wheelchairOnly = false,
  genderNeutralOnly = false,
  babyCareOnly = false,
  sanitaryNapkinOnly = false,
  runningWaterOnly = false,
  handwashingOnly = false,
  lightingOnly = false,
  accessibleStallOnly = false,
  maintenanceOkOnly = false,
  stepFreeOnly = false,
  sourceStatus = 'all',
  openNowOnly = false,
  searchQuery = '',
  page = 1,
  limit = 50,
  referenceDate = new Date(),
  userRole = 'citizen',
} = {}) => {
  const allFacilities = loadFacilities();

  const targetState = clean(state);
  const targetDistrict = clean(district);
  const targetWard = clean(ward);
  const targetStatus = clean(status);
  const targetCategory = clean(category);
  const targetFee = clean(feeType);
  const targetSearch = clean(searchQuery);
  const targetSourceStatus = clean(sourceStatus);

  const filtered = allFacilities.filter((facility) => {
    // Jurisdiction filters
    if (targetState && clean(facility.jurisdiction?.state) !== targetState) return false;
    if (targetDistrict && clean(facility.jurisdiction?.district) !== targetDistrict) return false;
    if (targetWard && !clean(facility.jurisdiction?.ward).includes(targetWard)) return false;

    // Status filter
    if (targetStatus && targetStatus !== 'all' && clean(facility.status) !== targetStatus) {
      return false;
    }

    // Category filter
    if (targetCategory && targetCategory !== 'all' && clean(facility.category) !== targetCategory) {
      return false;
    }

    // Fee filter
    if (targetFee && targetFee !== 'all' && clean(facility.feeStructure?.feeType) !== targetFee) {
      return false;
    }

    // Accessibility & feature filters
    if (wheelchairOnly && facility.features?.wheelchairAccessible !== true) return false;
    if (genderNeutralOnly && facility.features?.genderNeutral !== true) return false;
    if (babyCareOnly && facility.features?.babyCareStation !== true) return false;
    if (sanitaryNapkinOnly && facility.features?.sanitaryNapkinDispenser !== true) return false;
    if (runningWaterOnly && facility.features?.runningWater !== true) return false;
    if (handwashingOnly && facility.features?.handwashingStation !== true) return false;
    if (lightingOnly && facility.features?.lighting !== true) return false;
    if (accessibleStallOnly && facility.features?.accessibleStall !== true) return false;
    if (maintenanceOkOnly && facility.features?.maintenanceCondition !== 'good') return false;
    if (stepFreeOnly && facility.accessibilityRoute?.stepFree !== true) return false;

    // Authority-confirmed vs community-reported source status
    if (targetSourceStatus && targetSourceStatus !== 'all') {
      const verification = getVerificationStatus(facility, referenceDate);
      if (verification.status !== targetSourceStatus) return false;
    }

    // Open now filter
    if (openNowOnly) {
      const openCalc = calculateOperatingStatus(facility.operatingWindows, facility.temporaryClosure, referenceDate);
      if (!openCalc.isOpen) return false;
    }

    // Search query keyword filter
    if (targetSearch) {
      const matchName = clean(facility.name).includes(targetSearch);
      const matchAddress = clean(facility.location?.address).includes(targetSearch);
      const matchLandmark = clean(facility.location?.landmark).includes(targetSearch);
      const matchAuthority = clean(facility.managingAuthority).includes(targetSearch);
      const matchWard = clean(facility.jurisdiction?.ward).includes(targetSearch);
      if (!matchName && !matchAddress && !matchLandmark && !matchAuthority && !matchWard) {
        return false;
      }
    }

    return true;
  });

  const total = filtered.length;
  const startIndex = (page - 1) * limit;
  const paginated = filtered.slice(startIndex, startIndex + limit);

  // Mask private fields if citizen or public caller
  const projected = userRole === 'citizen'
    ? paginated.map(maskPublicFacility)
    : paginated;

  return {
    facilities: projected,
    total,
    page,
    totalPages: Math.ceil(total / limit) || 1,
  };
};

/**
 * Retrieves a single facility by ID.
 */
export const getToiletById = (id, { userRole = 'citizen' } = {}) => {
  const facility = getFacilityById(id);
  if (!facility) return null;
  return userRole === 'citizen' ? maskPublicFacility(facility) : facility;
};

/**
 * Creates a new facility record.
 * RBAC: Operators or Admins only.
 */
export const createToilet = (payload, userContext = { role: 'citizen' }) => {
  if (!['operator', 'admin'].includes(userContext.role)) {
    throw new Error('Unauthorized: Citizen accounts cannot create public facility records.');
  }

  const validation = validatePublicFacility(payload);
  if (!validation.valid) {
    throw new Error(`Validation Error: ${validation.errors.join('; ')}`);
  }

  const saved = saveFacility(payload);

  recordAuditEvent({
    facilityId: saved.id,
    action: 'CREATE_FACILITY',
    actorRole: userContext.role,
    actorId: userContext.userId || 'system',
  });

  return saved;
};

/**
 * Updates a facility record.
 * RBAC: Operators (ward scoped) or Admins.
 */
export const updateToilet = (id, patch, userContext = { role: 'citizen' }) => {
  if (!['operator', 'admin'].includes(userContext.role)) {
    throw new Error('Unauthorized: Only operators and administrators may update facility details.');
  }

  const existing = getFacilityById(id);
  if (!existing) {
    throw new Error(`Facility not found: ${id}`);
  }

  // Jurisdiction ward scoping for operators
  if (userContext.role === 'operator' && userContext.assignedWard) {
    const facilityWard = clean(existing.jurisdiction?.ward);
    const operatorWard = clean(userContext.assignedWard);
    if (!facilityWard.includes(operatorWard) && !operatorWard.includes(facilityWard)) {
      throw new Error(`Permission Denied: Operator jurisdiction ${userContext.assignedWard} does not cover ward ${existing.jurisdiction?.ward}`);
    }
  }

  // Validate status transition if status changed
  if (patch.status && patch.status !== existing.status) {
    if (!canTransitionFacilityStatus(existing.status, patch.status)) {
      throw new Error(`Invalid status transition from ${existing.status} to ${patch.status}`);
    }
  }

  const updatedPayload = {
    ...existing,
    ...patch,
    id: existing.id, // prevent id mutation
  };

  const validation = validatePublicFacility(updatedPayload);
  if (!validation.valid) {
    throw new Error(`Validation Error: ${validation.errors.join('; ')}`);
  }

  const saved = saveFacility(updatedPayload);

  recordAuditEvent({
    facilityId: id,
    action: 'UPDATE_FACILITY',
    actorRole: userContext.role,
    diff: Object.keys(patch),
  });

  return saved;
};

/**
 * Declares or clears a temporary facility closure.
 * RBAC: Operators or Admins.
 */
export const setTemporaryClosure = (id, closureDetails, userContext = { role: 'citizen' }) => {
  if (!['operator', 'admin'].includes(userContext.role)) {
    throw new Error('Unauthorized: Only operators or administrators can set temporary closures.');
  }

  const facility = getFacilityById(id);
  if (!facility) {
    throw new Error(`Facility not found: ${id}`);
  }

  if (closureDetails && closureDetails.isClosed) {
    const reason = sanitizeText(closureDetails.reason || 'Closed for routine maintenance', 200);
    if (reason.length < 5) {
      throw new Error('A detailed closure reason (minimum 5 characters) is required.');
    }

    facility.status = FACILITY_STATUS.TEMPORARILY_CLOSED;
    facility.temporaryClosure = {
      isClosed: true,
      reason,
      reopenExpectedAt: closureDetails.reopenExpectedAt || null,
      declaredAt: new Date().toISOString(),
      declaredByRole: userContext.role,
    };
  } else {
    // Reopen facility
    facility.status = FACILITY_STATUS.VERIFIED_ACTIVE;
    facility.temporaryClosure = null;
  }

  const saved = saveFacility(facility);

  recordAuditEvent({
    facilityId: id,
    action: closureDetails?.isClosed ? 'DECLARE_CLOSURE' : 'LIFT_CLOSURE',
    actorRole: userContext.role,
    reason: closureDetails?.reason,
  });

  return saved;
};

/**
 * Submits an audited cleaning event.
 * RBAC: Operators or Admins.
 */
export const recordCleaning = (payload, userContext = { role: 'citizen' }) => {
  if (!['operator', 'admin'].includes(userContext.role)) {
    throw new Error('Unauthorized: Citizen accounts cannot submit supervisor cleaning logs.');
  }

  const eventPayload = {
    ...payload,
    id: payload.id || `cln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    cleanedAt: payload.cleanedAt || new Date().toISOString(),
    operatorNotes: sanitizeText(payload.operatorNotes || '', 300),
  };

  const validation = validateCleaningEvent(eventPayload);
  if (!validation.valid) {
    throw new Error(`Invalid Cleaning Log: ${validation.errors.join('; ')}`);
  }

  const saved = saveCleaningEvent(eventPayload);

  recordAuditEvent({
    facilityId: payload.facilityId,
    action: 'LOG_CLEANING',
    actorRole: userContext.role,
    cleaningId: saved.id,
  });

  return saved;
};

/**
 * Creates a maintenance ticket.
 * Any role (citizen or staff) can report a maintenance issue.
 */
export const reportMaintenanceIssue = (payload, userContext = { role: 'citizen' }) => {
  const ticketPayload = {
    ...payload,
    id: payload.id || `tkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    status: TICKET_STATUS.REPORTED,
    reportedByRole: userContext.role || 'citizen',
    description: sanitizeText(payload.description || '', 500),
    createdAt: new Date().toISOString(),
  };

  const validation = validateMaintenanceTicket(ticketPayload);
  if (!validation.valid) {
    throw new Error(`Invalid Ticket: ${validation.errors.join('; ')}`);
  }

  const saved = saveMaintenanceTicket(ticketPayload);

  recordAuditEvent({
    facilityId: payload.facilityId,
    action: 'CREATE_MAINTENANCE_TICKET',
    ticketId: saved.id,
    severity: saved.severity,
    actorRole: userContext.role,
  });

  return saved;
};

/**
 * Transitions ticket status (e.g. In Progress, Resolved).
 * RBAC: Operators or Admins.
 */
export const updateTicketProgress = (ticketId, targetStatus, resolutionNotes = '', userContext = { role: 'citizen' }) => {
  if (!['operator', 'admin'].includes(userContext.role)) {
    throw new Error('Unauthorized: Only operators or administrators can update ticket status.');
  }

  const allTickets = loadMaintenanceTickets();
  const ticket = allTickets.find((t) => t.id === ticketId);
  if (!ticket) {
    throw new Error(`Ticket not found: ${ticketId}`);
  }

  if (!canTransitionTicketStatus(ticket.status, targetStatus)) {
    throw new Error(`Invalid ticket transition from ${ticket.status} to ${targetStatus}`);
  }

  ticket.status = targetStatus;
  if (resolutionNotes) {
    ticket.resolutionNotes = sanitizeText(resolutionNotes, 400);
  }
  if (targetStatus === TICKET_STATUS.RESOLVED || targetStatus === TICKET_STATUS.CLOSED) {
    ticket.resolvedAt = new Date().toISOString();
  }

  const saved = saveMaintenanceTicket(ticket);

  // If this was a critical ticket, check if other active critical tickets exist. If none, restore facility to active.
  if (ticket.severity === 'critical' && [TICKET_STATUS.RESOLVED, TICKET_STATUS.CLOSED].includes(targetStatus)) {
    const facilityTickets = loadMaintenanceTickets(ticket.facilityId);
    const hasRemainingCritical = facilityTickets.some(
      (t) => t.severity === 'critical' && ['reported', 'acknowledged', 'in_progress'].includes(t.status)
    );
    if (!hasRemainingCritical) {
      const facility = getFacilityById(ticket.facilityId);
      if (facility && facility.status === FACILITY_STATUS.UNDER_MAINTENANCE) {
        facility.status = FACILITY_STATUS.VERIFIED_ACTIVE;
        saveFacility(facility);
      }
    }
  }

  recordAuditEvent({
    facilityId: ticket.facilityId,
    action: 'UPDATE_TICKET_STATUS',
    ticketId,
    newStatus: targetStatus,
    actorRole: userContext.role,
  });

  return saved;
};

/**
 * Submits citizen feedback / review with anti-abuse idempotency.
 */
export const submitFeedback = (payload) => {
  const feedbackPayload = {
    ...payload,
    id: payload.id || `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    comment: sanitizeText(payload.comment || '', 400),
    moderationStatus: 'pending',
    createdAt: new Date().toISOString(),
  };

  const validation = validateFeedbackReport(feedbackPayload);
  if (!validation.valid) {
    throw new Error(`Invalid Feedback: ${validation.errors.join('; ')}`);
  }

  return saveFeedbackReport(feedbackPayload);
};

/**
 * Moderates citizen feedback.
 * RBAC: Reviewer or Admin.
 */
export const moderateCitizenFeedback = (feedbackId, targetStatus, reviewerContext = { role: 'citizen' }) => {
  if (!['reviewer', 'admin'].includes(reviewerContext.role)) {
    throw new Error('Unauthorized: Only reviewers or administrators can moderate citizen feedback.');
  }

  if (!['approved', 'rejected'].includes(targetStatus)) {
    throw new Error('Target moderation status must be either approved or rejected.');
  }

  const reports = loadFeedbackReports();
  const report = reports.find((r) => r.id === feedbackId);
  if (!report) {
    throw new Error(`Feedback report not found: ${feedbackId}`);
  }

  report.moderationStatus = targetStatus;
  report.moderatedAt = new Date().toISOString();
  report.moderatedBy = reviewerContext.role;

  saveAllFeedbackReports(reports);

  recordAuditEvent({
    facilityId: report.facilityId,
    action: 'MODERATE_FEEDBACK',
    feedbackId,
    targetStatus,
    actorRole: reviewerContext.role,
  });

  return report;
};

/**
 * Submits an anonymous correction report for moderation. No reporter identity,
 * contact information, IP address, or user location history is stored.
 */
export const submitCorrectionReport = (payload = {}) => {
  const now = new Date().toISOString();
  const report = {
    id: payload.id || `corr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    facilityId: sanitizeText(payload.facilityId, 100),
    reportType: payload.field === CORRECTION_FIELDS.CLOSURE ? 'closure_report' : 'correction',
    field: payload.field,
    proposedValue: sanitizeText(payload.proposedValue || '', 500),
    reason: sanitizeText(payload.reason || '', 500),
    observedClosedAt: payload.observedClosedAt || null,
    moderationStatus: 'pending',
    sourceStatus: SOURCE_STATUS.COMMUNITY_REPORTED,
    createdAt: now,
    ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {}),
  };

  const validation = validateCorrectionReport(report);
  if (!validation.valid) {
    throw new Error(`Invalid Correction Report: ${validation.errors.join('; ')}`);
  }

  const saved = saveCorrectionReport(report);

  recordAuditEvent({
    facilityId: report.facilityId,
    action: 'SUBMIT_CORRECTION_REPORT',
    correctionId: saved.id,
    field: report.field,
  });

  return saved;
};

/**
 * Reports that a facility is closed. The closure is queued for moderation and
 * only becomes a temporary closure after a reviewer approves it.
 */
export const reportFacilityClosure = (payload = {}) => {
  const facility = getFacilityById(payload.facilityId);
  if (!facility) {
    throw new Error(`Facility not found: ${payload.facilityId}`);
  }

  return submitCorrectionReport({
    ...payload,
    field: CORRECTION_FIELDS.CLOSURE,
    proposedValue: payload.proposedValue || 'Facility observed closed',
    reason: payload.reason || 'Community member reported the facility as closed.',
    observedClosedAt: payload.observedClosedAt || new Date().toISOString(),
  });
};

/**
 * Moderates an anonymous correction or closure report.
 * RBAC: Reviewer or Admin only. Approving a closure queues a temporary closure
 * with a community-report source; it does not rewrite other authority data.
 */
export const moderateCorrectionReport = (reportId, targetStatus, reviewerContext = { role: 'citizen' }) => {
  if (!['reviewer', 'admin'].includes(reviewerContext.role)) {
    throw new Error('Unauthorized: Only reviewers or administrators can moderate correction reports.');
  }

  if (!['approved', 'rejected'].includes(targetStatus)) {
    throw new Error('Target moderation status must be either approved or rejected.');
  }

  const reports = loadCorrectionReports();
  const report = reports.find((r) => r.id === reportId);
  if (!report) {
    throw new Error(`Correction report not found: ${reportId}`);
  }

  if (report.moderationStatus !== 'pending') {
    throw new Error(`Correction report ${reportId} has already been reviewed.`);
  }

  report.moderationStatus = targetStatus;
  report.moderatedAt = new Date().toISOString();
  report.moderatedByRole = reviewerContext.role;

  if (targetStatus === 'approved' && report.field === CORRECTION_FIELDS.CLOSURE) {
    setTemporaryClosure(
      report.facilityId,
      {
        isClosed: true,
        reason: `Community closure report (reviewed): ${report.reason}`,
        reopenExpectedAt: null,
      },
      { role: 'admin' }
    );
    report.appliedToFacility = true;
  }

  saveAllCorrectionReports(reports);

  recordAuditEvent({
    facilityId: report.facilityId,
    action: 'MODERATE_CORRECTION_REPORT',
    correctionId: report.id,
    targetStatus,
    actorRole: reviewerContext.role,
  });

  return report;
};

/**
 * Finds likely duplicate facility records using name similarity and physical
 * proximity within the same district. Only public facility data is compared.
 */
export const findPotentialDuplicates = ({ maxDistanceM = 250, minNameSimilarity = 0.55 } = {}) => {
  const facilities = loadFacilities().filter(
    (f) => f.status !== FACILITY_STATUS.DECOMMISSIONED && !f.mergedIntoId
  );
  const pairs = [];

  for (let i = 0; i < facilities.length; i += 1) {
    for (let j = i + 1; j < facilities.length; j += 1) {
      const first = facilities[i];
      const second = facilities[j];
      if (clean(first.jurisdiction?.district) !== clean(second.jurisdiction?.district)) continue;
      if (clean(first.jurisdiction?.state) !== clean(second.jurisdiction?.state)) continue;

      const distanceM = distanceInMetres(first.location, second.location);
      const similarity = nameSimilarity(first.name, second.name);
      if (distanceM <= maxDistanceM || similarity >= minNameSimilarity) {
        pairs.push({
          primary: first,
          duplicate: second,
          distanceM,
          nameSimilarity: Number(similarity.toFixed(2)),
          reasons: [
            distanceM <= maxDistanceM ? `Within ${distanceM} m` : null,
            similarity >= minNameSimilarity ? `${Math.round(similarity * 100)}% name similarity` : null,
          ].filter(Boolean),
        });
      }
    }
  }

  return pairs;
};

const mergeFeatures = (primaryFeatures = {}, duplicateFeatures = {}) => {
  const merged = { ...duplicateFeatures, ...primaryFeatures };
  const keys = new Set([...Object.keys(primaryFeatures), ...Object.keys(duplicateFeatures)]);
  keys.forEach((key) => {
    if (typeof primaryFeatures[key] === 'boolean' || typeof duplicateFeatures[key] === 'boolean') {
      merged[key] = Boolean(primaryFeatures[key] || duplicateFeatures[key]);
    }
  });
  return merged;
};

const mergeCapacity = (primaryCapacity = {}, duplicateCapacity = {}) => {
  const merged = { ...duplicateCapacity, ...primaryCapacity };
  Object.keys(merged).forEach((key) => {
    if (typeof primaryCapacity[key] === 'number' || typeof duplicateCapacity[key] === 'number') {
      merged[key] = Math.max(Number(primaryCapacity[key]) || 0, Number(duplicateCapacity[key]) || 0);
    }
  });
  return merged;
};

/**
 * Merges a duplicate facility into a primary record. The duplicate is retained
 * as a decommissioned, auditable tombstone pointing at the primary record.
 * RBAC: Reviewer or Admin only.
 */
export const mergeDuplicateFacilities = (primaryId, duplicateId, reviewerContext = { role: 'citizen' }) => {
  if (!['reviewer', 'admin'].includes(reviewerContext.role)) {
    throw new Error('Unauthorized: Only reviewers or administrators can merge duplicate facilities.');
  }
  if (!primaryId || !duplicateId || primaryId === duplicateId) {
    throw new Error('A distinct primary and duplicate facility id are required.');
  }

  const primary = getFacilityById(primaryId);
  const duplicate = getFacilityById(duplicateId);
  if (!primary || !duplicate) {
    throw new Error('Both primary and duplicate facilities must exist.');
  }
  if (duplicate.status === FACILITY_STATUS.DECOMMISSIONED || duplicate.mergedIntoId) {
    throw new Error('The duplicate facility has already been merged or decommissioned.');
  }

  const merged = {
    ...duplicate,
    ...primary,
    id: primary.id,
    features: mergeFeatures(primary.features, duplicate.features),
    capacity: mergeCapacity(primary.capacity, duplicate.capacity),
    accessibilityRoute: primary.accessibilityRoute || duplicate.accessibilityRoute || null,
    verificationSource: primary.verificationSource || duplicate.verificationSource || null,
    mergedFacilityIds: Array.from(new Set([
      ...(primary.mergedFacilityIds || []),
      duplicate.id,
      ...(duplicate.mergedFacilityIds || []),
    ])),
    lastCleanedAt: [primary.lastCleanedAt, duplicate.lastCleanedAt]
      .filter(Boolean)
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] || primary.lastCleanedAt || null,
  };

  const savedPrimary = saveFacility(merged);

  const tombstone = {
    ...duplicate,
    status: FACILITY_STATUS.DECOMMISSIONED,
    mergedIntoId: primary.id,
    mergedAt: new Date().toISOString(),
    mergedByRole: reviewerContext.role,
    temporaryClosure: null,
  };
  saveFacility(tombstone);

  recordAuditEvent({
    facilityId: primary.id,
    action: 'MERGE_DUPLICATE_FACILITY',
    duplicateId: duplicate.id,
    actorRole: reviewerContext.role,
  });

  return { primary: savedPrimary, merged: tombstone };
};

