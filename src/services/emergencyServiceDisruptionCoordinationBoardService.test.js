import { describe, it, expect, beforeEach } from 'vitest';
import { EmergencyServiceDisruptionCoordinationBoardService, INCIDENT_SEVERITY, COORDINATION_STATUS } from './emergencyServiceDisruptionCoordinationBoardService';

describe('EmergencyServiceDisruptionCoordinationBoardService', () => {
  let service;

  beforeEach(() => {
    service = new EmergencyServiceDisruptionCoordinationBoardService();
  });

  it('logs incident, dispatches rescue resources, and manages shelter capacity', () => {
    const incident = service.logIncident({
      zone: 'East Zone - Bellandur Lake Basin',
      disasterType: 'URBAN_FLOODING',
      severity: INCIDENT_SEVERITY.P0_CRITICAL,
      estimatedPeopleAffected: 120,
      landmark: 'Yemalur Main Road'
    });

    expect(incident.status).toBe(COORDINATION_STATUS.LOGGED);

    // Dispatch
    service.dispatchResponse(incident.incidentId, {
      unitName: 'SDRF Quick Response Team 4',
      agency: 'State Disaster Response Force',
      equipmentAllocated: ['Inflatable Boats x 3', 'Life Jackets x 50', 'High-discharge Dewatering Pump']
    });

    expect(incident.status).toBe(COORDINATION_STATUS.DISPATCHED);
    expect(incident.dispatchedTeams.length).toBe(1);

    // Register & update shelter
    const shelter = service.registerShelter({
      shelterId: 'shelter_yemalur_school',
      name: 'Government High School Yemalur Relief Center',
      zone: 'East Zone',
      maxCapacity: 200,
      currentOccupants: 30,
      contactOfficer: 'Tahsildar Emergency Desk'
    });

    expect(shelter.availableCapacity).toBe(170);

    service.updateShelterOccupancy('shelter_yemalur_school', 50);
    expect(shelter.currentOccupants).toBe(80);
    expect(shelter.availableCapacity).toBe(120);
  });
});
