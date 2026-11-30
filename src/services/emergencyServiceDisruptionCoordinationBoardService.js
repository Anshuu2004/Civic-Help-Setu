/**
 * emergencyServiceDisruptionCoordinationBoardService.js
 *
 * Emergency Service Disruption Coordination Board (#1702)
 * Coordinates rapid multi-agency responses during natural disasters, floods, or major civic emergencies:
 * - Real-time incident registry across Disaster Management, Municipal Fire/Rescue, Police, and Health
 * - Resource dispatch tracking (e.g. dewatering pumps, rescue boats, food relief packets)
 * - Citizen shelter and evacuation zone directory with live occupancy counts
 * - Priority dispatch queue based on life-safety impact
 */

export const INCIDENT_SEVERITY = {
  P0_CRITICAL: 'P0_CRITICAL', // Immediate threat to life
  P1_HIGH: 'P1_HIGH',         // Severe displacement or critical infrastructure cutoff
  P2_MEDIUM: 'P2_MEDIUM',     // Waterlogging or property damage without life threat
  P3_LOW: 'P3_LOW'            // Minor disruption
};

export const COORDINATION_STATUS = {
  LOGGED: 'LOGGED',
  DISPATCHED: 'DISPATCHED',
  ON_SCENE: 'ON_SCENE',
  CONTAINED: 'CONTAINED',
  CLOSED: 'CLOSED'
};

export class EmergencyServiceDisruptionCoordinationBoardService {
  constructor() {
    this.incidents = new Map();
    this.shelters = new Map();
  }

  /**
   * Registers an emergency incident.
   */
  logIncident({ zone, disasterType, severity = INCIDENT_SEVERITY.P1_HIGH, estimatedPeopleAffected = 0, landmark, contactNumber }) {
    if (!zone || !disasterType) {
      throw new Error('zone and disasterType are required.');
    }

    const incidentId = `emg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const incident = {
      incidentId,
      zone,
      disasterType,
      severity,
      estimatedPeopleAffected,
      landmark: landmark || 'Unspecified location',
      contactNumber: contactNumber || 'Emergency Control Room',
      status: COORDINATION_STATUS.LOGGED,
      dispatchedTeams: [],
      loggedAt: new Date().toISOString(),
      containedAt: null
    };

    this.incidents.set(incidentId, incident);
    return incident;
  }

  /**
   * Dispatches rescue or relief units to the incident.
   */
  dispatchResponse(incidentId, { unitName, agency, equipmentAllocated }) {
    const incident = this.incidents.get(incidentId);
    if (!incident) {
      throw new Error(`Incident '${incidentId}' not found.`);
    }

    const dispatchRecord = {
      dispatchId: `disp_${Date.now()}`,
      unitName,
      agency,
      equipmentAllocated: equipmentAllocated || [],
      dispatchedAt: new Date().toISOString()
    };

    incident.dispatchedTeams.push(dispatchRecord);
    incident.status = COORDINATION_STATUS.DISPATCHED;
    return incident;
  }

  /**
   * Registers a relief shelter with maximum and current capacity.
   */
  registerShelter({ shelterId, name, zone, maxCapacity, currentOccupants = 0, contactOfficer }) {
    const shelter = {
      shelterId,
      name,
      zone,
      maxCapacity,
      currentOccupants,
      contactOfficer,
      availableCapacity: Math.max(0, maxCapacity - currentOccupants),
      lastUpdated: new Date().toISOString()
    };

    this.shelters.set(shelterId, shelter);
    return shelter;
  }

  /**
   * Updates shelter occupancy numbers.
   */
  updateShelterOccupancy(shelterId, deltaOccupants) {
    const shelter = this.shelters.get(shelterId);
    if (!shelter) {
      throw new Error(`Shelter '${shelterId}' not found.`);
    }

    shelter.currentOccupants = Math.max(0, Math.min(shelter.maxCapacity, shelter.currentOccupants + deltaOccupants));
    shelter.availableCapacity = shelter.maxCapacity - shelter.currentOccupants;
    shelter.lastUpdated = new Date().toISOString();
    return shelter;
  }

  /**
   * Closes incident with situation report.
   */
  closeIncident(incidentId, situationReport) {
    const incident = this.incidents.get(incidentId);
    if (!incident) {
      throw new Error(`Incident '${incidentId}' not found.`);
    }

    incident.status = COORDINATION_STATUS.CLOSED;
    incident.situationReport = situationReport;
    incident.closedAt = new Date().toISOString();
    return incident;
  }

  /**
   * Retrieves active incidents sorted by severity.
   */
  getActiveIncidents() {
    const severityRank = {
      [INCIDENT_SEVERITY.P0_CRITICAL]: 0,
      [INCIDENT_SEVERITY.P1_HIGH]: 1,
      [INCIDENT_SEVERITY.P2_MEDIUM]: 2,
      [INCIDENT_SEVERITY.P3_LOW]: 3
    };

    return Array.from(this.incidents.values())
      .filter(i => i.status !== COORDINATION_STATUS.CLOSED)
      .sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  }
}

export const emergencyServiceDisruptionCoordinationBoardService = new EmergencyServiceDisruptionCoordinationBoardService();
