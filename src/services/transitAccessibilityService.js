/**
 * Public Transport Stop Accessibility and Amenities Verification Directory Service
 * 
 * Implements a structured directory of bus and transit stops with verified:
 * - Wheelchair ramps, tactile paving, and low-floor bus boarding compatibility
 * - Physical amenities: Shelter, seating, lighting, tactile signboards
 * - Real-time Passenger Information System (PIS) & audio announcement status
 * - Moderated citizen correction reports with operator review workflows
 * - Geographic coordinate bounding and proximity filtering
 */

import { safeHttpUrl } from '../utils/safeContent.js';

export const ACCESSIBILITY_FEATURES = {
  WHEELCHAIR_RAMP: { code: 'WHEELCHAIR_RAMP', label: 'Wheelchair Accessible Ramp', category: 'MOBILITY' },
  TACTILE_PAVING: { code: 'TACTILE_PAVING', label: 'Tactile Guiding & Warning Paving', category: 'VISION' },
  AUDIO_ANNOUNCEMENT: { code: 'AUDIO_ANNOUNCEMENT', label: 'Automated Audio Route Announcements', category: 'HEARING_VISION' },
  LOW_FLOOR_CURB: { code: 'LOW_FLOOR_CURB', label: 'Level-Boarding Raised Curb', category: 'MOBILITY' },
  BRAILLE_SIGNAGE: { code: 'BRAILLE_SIGNAGE', label: 'Braille / High-Contrast Route Signboards', category: 'VISION' }
};

export const AMENITY_FEATURES = {
  SHELTER_ROOF: { code: 'SHELTER_ROOF', label: 'Weather-Proof Covered Shelter' },
  BENCH_SEATING: { code: 'BENCH_SEATING', label: 'Dedicated Passenger Seating' },
  NIGHT_LIGHTING: { code: 'NIGHT_LIGHTING', label: 'Illuminated LED Night Lighting' },
  DIGITAL_PIS_DISPLAY: { code: 'DIGITAL_PIS_DISPLAY', label: 'Digital Next-Bus Arrival Screen' },
  DRINKING_WATER: { code: 'DRINKING_WATER', label: 'Public Drinking Water Dispenser' }
};

export const VERIFICATION_STATUSES = {
  VERIFIED_OFFICIAL: 'VERIFIED_OFFICIAL',
  COMMUNITY_AUDITED: 'COMMUNITY_AUDITED',
  PENDING_INSPECTION: 'PENDING_INSPECTION',
  FLAGGED_OUTDATED: 'FLAGGED_OUTDATED'
};

/**
 * Validates transit stop entity and calculates accessibility index.
 * @param {Object} stopData 
 * @returns {Object} validatedStop
 */
export function validateTransitStop(stopData = {}) {
  const errors = [];

  if (!stopData.stopId || stopData.stopId.trim().length < 3) {
    errors.push('Official Stop ID / GTFS Stop Code is required.');
  }

  if (!stopData.stopName || stopData.stopName.trim().length < 3) {
    errors.push('Transit stop name is required.');
  }

  const lat = Number(stopData.latitude);
  const lon = Number(stopData.longitude);

  if (isNaN(lat) || lat < -90 || lat > 90) {
    errors.push('Valid latitude between -90 and 90 is required.');
  }

  if (isNaN(lon) || lon < -180 || lon > 180) {
    errors.push('Valid longitude between -180 and 180 is required.');
  }

  const activeAccessibility = Array.isArray(stopData.accessibilityFeatures) ? stopData.accessibilityFeatures : [];
  const activeAmenities = Array.isArray(stopData.amenities) ? stopData.amenities : [];

  // Calculate accessibility score out of 5
  const totalAccPoints = Object.keys(ACCESSIBILITY_FEATURES).length;
  const matchedAcc = activeAccessibility.filter(code => ACCESSIBILITY_FEATURES[code]).length;
  const accessibilityRating = +( (matchedAcc / totalAccPoints) * 5 ).toFixed(1);

  return {
    isValid: errors.length === 0,
    errors,
    transitStop: errors.length === 0 ? {
      stopId: stopData.stopId.trim(),
      stopName: stopData.stopName.trim(),
      operatorName: stopData.operatorName || 'City Transport Corporation',
      jurisdiction: stopData.jurisdiction || 'Metropolitan Transport Authority',
      latitude: lat,
      longitude: lon,
      accessibilityRating,
      accessibilityFeatures: activeAccessibility,
      amenities: activeAmenities,
      verificationStatus: stopData.verificationStatus || VERIFICATION_STATUSES.PENDING_INSPECTION,
      lastInspectedAt: stopData.lastInspectedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    } : null
  };
}

/**
 * Filters stops by mandatory accessibility and amenity criteria.
 * @param {Array<Object>} stops 
 * @param {Object} filters 
 * @returns {Array<Object>}
 */
export function filterTransitStops(stops = [], filters = {}) {
  const requiredAcc = filters.requiredAccessibility || [];
  const requiredAmen = filters.requiredAmenities || [];
  const minRating = Number(filters.minAccessibilityRating) || 0;
  const operator = (filters.operator || '').toLowerCase();

  return stops.filter(stop => {
    if (stop.accessibilityRating < minRating) return false;

    if (operator && !stop.operatorName?.toLowerCase().includes(operator)) return false;

    // Check mandatory accessibility features
    for (const req of requiredAcc) {
      if (!stop.accessibilityFeatures?.includes(req)) return false;
    }

    // Check mandatory amenities
    for (const req of requiredAmen) {
      if (!stop.amenities?.includes(req)) return false;
    }

    return true;
  });
}

/**
 * Registers a moderated citizen correction report for a transit stop.
 * @param {string} stopId 
 * @param {Object} reportData 
 * @returns {Object} correctionReport
 */
export function submitCorrectionReport(stopId, reportData = {}) {
  if (!stopId) {
    return { success: false, error: 'Stop ID is required to lodge a correction.' };
  }

  if (!reportData.observedDiscrepancy || reportData.observedDiscrepancy.trim().length < 10) {
    return { success: false, error: 'Detailed discrepancy description (min 10 characters) is required.' };
  }

  const correctionReport = {
    reportId: 'corr_' + Math.random().toString(36).substring(2, 9),
    stopId,
    observedDiscrepancy: reportData.observedDiscrepancy.trim(),
    featureCode: reportData.featureCode || 'GENERAL',
    suggestedStatus: reportData.suggestedStatus || 'DAMAGED_OR_MISSING',
    reportedAt: new Date().toISOString(),
    moderationStatus: 'PENDING_OPERATOR_REVIEW'
  };

  return {
    success: true,
    correctionReport,
    notice: 'Correction queued for operator review. Verified updates will be published after inspection.'
  };
}

/**
 * Moderates a citizen correction report and updates stop status.
 * @param {Object} transitStop 
 * @param {Object} report 
 * @param {string} action - 'ACCEPT' | 'REJECT'
 * @param {string} operatorNotes 
 * @returns {Object}
 */
export function resolveCorrectionReport(transitStop, report, action, operatorNotes = '') {
  if (action !== 'ACCEPT' && action !== 'REJECT') {
    return { success: false, error: "Action must be 'ACCEPT' or 'REJECT'." };
  }

  const isAccepted = action === 'ACCEPT';

  const updatedStop = { ...transitStop };
  if (isAccepted) {
    if (report.suggestedStatus === 'DAMAGED_OR_MISSING') {
      updatedStop.accessibilityFeatures = (updatedStop.accessibilityFeatures || []).filter(f => f !== report.featureCode);
      updatedStop.amenities = (updatedStop.amenities || []).filter(a => a !== report.featureCode);
    }
    updatedStop.verificationStatus = VERIFICATION_STATUSES.COMMUNITY_AUDITED;
    updatedStop.lastInspectedAt = new Date().toISOString();
  }

  return {
    success: true,
    action,
    updatedStop,
    resolution: {
      reportId: report.reportId,
      resolvedAt: new Date().toISOString(),
      action,
      operatorNotes: operatorNotes.trim() || (isAccepted ? 'Correction confirmed on ground' : 'Discrepancy not substantiated')
    }
  };
}

/**
 * Exports transit stop accessibility profile in markdown.
 * @param {Object} stop 
 * @returns {string} markdown
 */
export function exportTransitStopDossier(stop = {}) {
  const accList = (stop.accessibilityFeatures || []).map(code => {
    const feat = ACCESSIBILITY_FEATURES[code];
    return feat ? `- **${feat.label}** [${feat.category}]` : `- ${code}`;
  });

  const amenList = (stop.amenities || []).map(code => {
    const amen = AMENITY_FEATURES[code];
    return amen ? `- **${amen.label}**` : `- ${code}`;
  });

  return [
    `# Transit Stop Accessibility Dossier: ${stop.stopName || 'Unnamed Stop'}`,
    `**Stop Code / GTFS ID:** ${stop.stopId || 'N/A'}`,
    `**Operating Transport Authority:** ${stop.operatorName || 'City Transport'}`,
    `**Coordinates:** ${stop.latitude || 0}, ${stop.longitude || 0}`,
    `**Verification Status:** ${stop.verificationStatus || 'PENDING'}`,
    `**Accessibility Rating:** ${stop.accessibilityRating || 0} / 5.0`,
    `**Last Inspected:** ${stop.lastInspectedAt ? stop.lastInspectedAt.split('T')[0] : 'N/A'}`,
    ``,
    `## Verified Accessibility Features`,
    ...(accList.length > 0 ? accList : ['No verified accessibility features recorded.']),
    ``,
    `## Passenger Amenities & Facilities`,
    ...(amenList.length > 0 ? amenList : ['No passenger shelter or amenities recorded.']),
    ``,
    `---`,
    `*Data audited under Harmonised Guidelines and Space Standards for Barrier-Free Built Environment.*`
  ].join('\n');
}

export const ALLOWED_STOP_AUDIT_MODERATORS = ['operator', 'transit_auditor', 'admin', 'reviewer'];

const STOP_AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const STOP_PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const STOP_PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;
const STOP_EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const STOP_SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;

export function hasForbiddenStopAuditPII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return (
    STOP_AADHAAR_RE.test(str) ||
    STOP_PAN_RE.test(str) ||
    STOP_PHONE_RE.test(str) ||
    STOP_EMAIL_RE.test(str) ||
    STOP_SENSITIVE_RE.test(str)
  );
}

export function validatePhotoPrivacyMetadata(photoMeta) {
  if (!photoMeta) return { valid: true, sanitized: null };
  if (photoMeta.exifStripped !== true || photoMeta.facesAndPlatesRedacted !== true) {
    return {
      valid: false,
      error: 'photo_privacy_violation',
      message: 'Submitted stop photos must have EXIF metadata stripped and faces/license plates redacted.'
    };
  }
  const safeUrl = photoMeta.photoUrl ? safeHttpUrl(photoMeta.photoUrl) : null;
  if (photoMeta.photoUrl && !safeUrl) {
    return {
      valid: false,
      error: 'invalid_photo_url',
      message: 'Photo URL must be a valid http/https URL.'
    };
  }
  return {
    valid: true,
    sanitized: {
      photoUrl: safeUrl,
      exifStripped: true,
      facesAndPlatesRedacted: true,
      caption: String(photoMeta.caption || 'Infrastructure-only stop photo').slice(0, 120)
    }
  };
}

export function authorizeBusStopModerator(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_STOP_AUDIT_MODERATORS.includes(role)) {
    return { allowed: false, reason: 'insufficient_role' };
  }
  const actorJurisdiction = String(actor.jurisdiction || '').trim();
  if (
    actorJurisdiction &&
    actorJurisdiction !== '*' &&
    targetJurisdiction &&
    !String(targetJurisdiction).toLowerCase().includes(actorJurisdiction.toLowerCase())
  ) {
    return { allowed: false, reason: 'jurisdiction_mismatch' };
  }
  return { allowed: true };
}

export const BUS_STOP_AUDIT_DIRECTORY = [
  {
    stopId: 'BMTC_1042',
    stopName: 'Koramangala Water Tank Bus Stop',
    corridor: 'Outer Ring Road / Sarjapur Feeder',
    operatorName: 'Bangalore Metropolitan Transport Corp (BMTC)',
    jurisdiction: 'Bengaluru, Karnataka',
    latitude: 12.9279,
    longitude: 77.6271,
    accessibilityRating: 4.0,
    accessibilityFeatures: ['WHEELCHAIR_RAMP', 'TACTILE_PAVING', 'LOW_FLOOR_CURB', 'AUDIO_ANNOUNCEMENT'],
    amenities: ['SHELTER_ROOF', 'BENCH_SEATING', 'NIGHT_LIGHTING', 'DIGITAL_PIS_DISPLAY'],
    verificationStatus: VERIFICATION_STATUSES.VERIFIED_OFFICIAL,
    amenityProvenance: 'official_gtfs_audit',
    sourceUrl: 'https://mybmtc.karnataka.gov.in',
    effectiveDate: '2026-01-20',
    lastInspectedAt: '2026-11-18T10:00:00Z',
    wheelchairCaveat: 'Step-free boarding requires low-floor AC/electric bus; non-AC buses may have high steps.',
    strollerCaveat: 'Curb ramp slope verified < 1:12; narrow entry during peak 08:30-10:30 AM.'
  },
  {
    stopId: 'DTC_4409',
    stopName: 'AIIMS Ring Road Bus Shelter (Southbound)',
    corridor: 'Ring Road Corridor',
    operatorName: 'Delhi Transport Corporation (DTC)',
    jurisdiction: 'Delhi',
    latitude: 28.5672,
    longitude: 77.2100,
    accessibilityRating: 3.0,
    accessibilityFeatures: ['WHEELCHAIR_RAMP', 'LOW_FLOOR_CURB', 'TACTILE_PAVING'],
    amenities: ['SHELTER_ROOF', 'BENCH_SEATING', 'NIGHT_LIGHTING'],
    verificationStatus: VERIFICATION_STATUSES.VERIFIED_OFFICIAL,
    amenityProvenance: 'official_gtfs_audit',
    sourceUrl: 'https://dtc.delhi.gov.in',
    effectiveDate: '2026-02-10',
    lastInspectedAt: '2026-11-12T09:30:00Z',
    wheelchairCaveat: 'Tactile paving interrupted near metro exit gate 2; low-floor DTC buses serve this bay.',
    strollerCaveat: 'Covered shelter with level concrete apron; moderate pedestrian congestion.'
  },
  {
    stopId: 'BEST_218',
    stopName: 'Dadar TT Circle Bus Stop',
    corridor: 'Dr. Ambedkar Road Corridor',
    operatorName: 'BEST Undertaking',
    jurisdiction: 'Mumbai, Maharashtra',
    latitude: 19.0176,
    longitude: 72.8432,
    accessibilityRating: 2.0,
    accessibilityFeatures: ['LOW_FLOOR_CURB', 'BRAILLE_SIGNAGE'],
    amenities: ['SHELTER_ROOF', 'NIGHT_LIGHTING'],
    verificationStatus: VERIFICATION_STATUSES.COMMUNITY_AUDITED,
    amenityProvenance: 'community_moderated',
    sourceUrl: 'https://www.bestundertaking.com',
    effectiveDate: '2026-01-05',
    lastInspectedAt: '2026-10-28T14:00:00Z',
    wheelchairCaveat: 'No permanent ramp on north bay; wheelchair boarding depends on bus kneeling mechanism.',
    strollerCaveat: 'Two-step curb at east approach; verify before boarding with stroller.'
  },
  {
    stopId: 'MTC_803',
    stopName: 'Adyar Depot Junction Bus Stop',
    corridor: 'LB Road Corridor',
    operatorName: 'Metropolitan Transport Corporation (MTC)',
    jurisdiction: 'Chennai, Tamil Nadu',
    latitude: 13.0012,
    longitude: 80.2565,
    accessibilityRating: 1.0,
    accessibilityFeatures: ['WHEELCHAIR_RAMP'],
    amenities: ['SHELTER_ROOF', 'BENCH_SEATING'],
    verificationStatus: VERIFICATION_STATUSES.PENDING_INSPECTION,
    amenityProvenance: 'unverified',
    sourceUrl: null,
    effectiveDate: null,
    lastInspectedAt: null,
    wheelchairCaveat: 'Unverified: on-site ramp condition and low-floor bus frequency not yet audited.',
    strollerCaveat: 'Unverified: curb height and lighting status pending ground audit.'
  }
];

export function searchAndFilterBusStops(stops = BUS_STOP_AUDIT_DIRECTORY, filters = {}) {
  const query = String(filters.query || '').trim().toLowerCase();
  const baseFiltered = filterTransitStops(stops, filters);

  return baseFiltered.filter((stop) => {
    if (query) {
      const hay = `${stop.stopId} ${stop.stopName} ${stop.corridor || ''} ${stop.jurisdiction || ''} ${stop.operatorName || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    if (filters.wheelchairAccessibleOnly) {
      const acc = stop.accessibilityFeatures || [];
      if (!acc.includes('WHEELCHAIR_RAMP') && !acc.includes('LOW_FLOOR_CURB')) return false;
    }
    if (filters.strollerFriendlyOnly) {
      const acc = stop.accessibilityFeatures || [];
      if (!acc.includes('WHEELCHAIR_RAMP') && !acc.includes('LOW_FLOOR_CURB')) return false;
    }
    if (filters.verificationStatus && filters.verificationStatus !== 'all') {
      if (stop.verificationStatus !== filters.verificationStatus) return false;
    }
    return true;
  });
}

export class BusStopAccessibilityAuditStore {
  constructor({ seed = true } = {}) {
    this.stops = seed ? BUS_STOP_AUDIT_DIRECTORY.map((s) => ({ ...s })) : [];
    this.reports = [];
    this.auditLog = [];
  }

  listStops(filters = {}) {
    return searchAndFilterBusStops(this.stops, filters);
  }

  submitModeratedAuditReport({ stopId, observedDiscrepancy, featureCode = 'GENERAL', suggestedStatus = 'DAMAGED_OR_MISSING', photoMeta = null }) {
    if (hasForbiddenStopAuditPII({ stopId, observedDiscrepancy, photoMeta })) {
      return { success: false, error: 'pii_rejected', message: 'Audit reports must not contain Aadhaar, PAN, phone, email, OTP, or biometrics.' };
    }
    const photoCheck = validatePhotoPrivacyMetadata(photoMeta);
    if (!photoCheck.valid) {
      return { success: false, error: photoCheck.error, message: photoCheck.message };
    }
    const result = submitCorrectionReport(stopId, { observedDiscrepancy, featureCode, suggestedStatus });
    if (!result.success) return result;
    const enriched = {
      ...result.correctionReport,
      photoPrivacy: photoCheck.sanitized
    };
    this.reports.unshift(enriched);
    return {
      success: true,
      correctionReport: enriched,
      notice: result.notice
    };
  }

  moderateAuditReport({ reportId, action, operatorNotes = '', actor }) {
    const report = this.reports.find((r) => r.reportId === reportId);
    if (!report) {
      return { success: false, statusCode: 404, error: 'report_not_found' };
    }
    const stopIndex = this.stops.findIndex((s) => s.stopId === report.stopId);
    if (stopIndex === -1) {
      return { success: false, statusCode: 404, error: 'stop_not_found' };
    }
    const stop = this.stops[stopIndex];
    const auth = authorizeBusStopModerator(actor, stop.jurisdiction);
    if (!auth.allowed) {
      return { success: false, statusCode: auth.reason === 'authentication_required' ? 401 : 403, error: auth.reason };
    }
    if (hasForbiddenStopAuditPII(operatorNotes)) {
      return { success: false, statusCode: 400, error: 'pii_rejected' };
    }
    const resolved = resolveCorrectionReport(stop, report, action, operatorNotes);
    if (!resolved.success) {
      return { success: false, statusCode: 400, error: resolved.error };
    }
    this.stops[stopIndex] = {
      ...resolved.updatedStop,
      amenityProvenance: action === 'ACCEPT' ? 'community_moderated' : stop.amenityProvenance
    };
    report.moderationStatus = action === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';
    this.auditLog.unshift({
      auditId: `bsa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: `stop_audit_${action.toLowerCase()}`,
      stopId: stop.stopId,
      reportId,
      jurisdiction: stop.jurisdiction,
      actorRole: actor.role,
      timestamp: new Date().toISOString()
    });
    return {
      success: true,
      updatedStop: this.stops[stopIndex],
      resolution: resolved.resolution
    };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const busStopAccessibilityAuditStore = new BusStopAccessibilityAuditStore({ seed: true });
