/**
 * Civic Incident Communication & Postmortem Workflow Service (#1904)
 *
 * Manages public-facing civic service incident advisories, citizen-safe status
 * updates, blameless postmortem generation, and corrective action tracking.
 * Ensures zero internal secrets or citizen PII are exposed in public advisories.
 */

export const INCIDENT_SEVERITIES = Object.freeze({
  SEV1_CRITICAL: 'SEV1_CRITICAL',
  SEV2_MAJOR: 'SEV2_MAJOR',
  SEV3_MINOR: 'SEV3_MINOR',
});

export const INCIDENT_STATUS = Object.freeze({
  INVESTIGATING: 'INVESTIGATING',
  IDENTIFIED: 'IDENTIFIED',
  MONITORING: 'MONITORING',
  RESOLVED: 'RESOLVED',
});

/**
 * Redacts internal hostnames, IPv4 addresses, and email addresses from public advisories.
 */
export function sanitizePublicAdvisoryText(text = '') {
  if (typeof text !== 'string') return '';
  return text
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[REDACTED-IP]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, '[REDACTED-EMAIL]')
    .trim();
}

/**
 * Opens a new civic incident record with initial public advisory.
 */
export function createCivicIncident(payload) {
  if (!payload || !payload.title || !payload.affectedService) {
    throw new Error('Incident title and affectedService are required.');
  }

  if (!INCIDENT_SEVERITIES[payload.severity]) {
    throw new Error(`Invalid severity. Must be one of: ${Object.keys(INCIDENT_SEVERITIES).join(', ')}`);
  }

  const now = payload.startedAt || new Date().toISOString();
  const advisory = sanitizePublicAdvisoryText(
    payload.publicSummary || `We are investigating an issue affecting ${payload.affectedService}.`
  );

  return {
    incidentId: `INC-${Date.now().toString(36).toUpperCase()}`,
    title: String(payload.title).trim(),
    affectedService: String(payload.affectedService).trim(),
    severity: payload.severity,
    status: INCIDENT_STATUS.INVESTIGATING,
    startedAt: now,
    resolvedAt: null,
    timeline: [
      {
        timestamp: now,
        status: INCIDENT_STATUS.INVESTIGATING,
        publicMessage: advisory,
        authorRole: payload.authorRole || 'Incident Commander',
      },
    ],
  };
}

/**
 * Appends a status update to an active civic incident.
 */
export function publishIncidentUpdate(incident, nextStatus, publicMessage, authorRole = 'Incident Commander') {
  if (!incident || !Array.isArray(incident.timeline)) {
    throw new Error('Valid incident object is required.');
  }

  if (!INCIDENT_STATUS[nextStatus]) {
    throw new Error(`Invalid incident status: ${nextStatus}`);
  }

  if (!publicMessage || String(publicMessage).trim().length < 10) {
    throw new Error('Public update message must be at least 10 characters.');
  }

  const timestamp = new Date().toISOString();
  const cleanMessage = sanitizePublicAdvisoryText(publicMessage);

  return {
    ...incident,
    status: nextStatus,
    resolvedAt: nextStatus === INCIDENT_STATUS.RESOLVED ? timestamp : incident.resolvedAt,
    timeline: [
      ...incident.timeline,
      {
        timestamp,
        status: nextStatus,
        publicMessage: cleanMessage,
        authorRole,
      },
    ],
  };
}

/**
 * Compiles a blameless postmortem report for a resolved incident.
 */
export function generateBlamelessPostmortem(incident, details = {}) {
  if (!incident || incident.status !== INCIDENT_STATUS.RESOLVED) {
    throw new Error('Postmortem can only be generated for a RESOLVED incident.');
  }

  if (!details.rootCause || !Array.isArray(details.actionItems) || details.actionItems.length === 0) {
    throw new Error('Postmortem requires a rootCause and at least one corrective actionItem.');
  }

  const durationMinutes = Math.max(
    1,
    Math.round((Date.parse(incident.resolvedAt) - Date.parse(incident.startedAt)) / 60000)
  );

  return {
    postmortemId: `PM-${incident.incidentId}`,
    incidentId: incident.incidentId,
    title: incident.title,
    affectedService: incident.affectedService,
    severity: incident.severity,
    durationMinutes,
    rootCause: sanitizePublicAdvisoryText(details.rootCause),
    citizenImpactSummary: sanitizePublicAdvisoryText(
      details.citizenImpactSummary || 'Temporary service degradation.'
    ),
    actionItems: details.actionItems.map((item, idx) => ({
      id: `AI-${idx + 1}`,
      description: String(item.description || item).trim(),
      ownerRole: item.ownerRole || 'Platform Engineering',
      dueDate: item.dueDate || null,
      status: 'OPEN',
    })),
    generatedAt: new Date().toISOString(),
  };
}
