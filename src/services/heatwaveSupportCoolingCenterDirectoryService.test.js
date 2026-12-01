import { describe, it, expect, beforeEach } from 'vitest';
import {
  HeatwaveSupportCoolingCenterDirectoryService,
  COOLING_FACILITY_TYPE
} from './heatwaveSupportCoolingCenterDirectoryService';

describe('HeatwaveSupportCoolingCenterDirectoryService', () => {
  let service;

  beforeEach(() => {
    service = new HeatwaveSupportCoolingCenterDirectoryService();
  });

  it('registers cooling center, verifies accessibility, and supports low-bandwidth mode', () => {
    service.registerCoolingCenter({
      centerId: 'center-shivajinagar-hall',
      name: 'Shivajinagar Municipal Community Hall Cooling Center',
      type: COOLING_FACILITY_TYPE.MUNICIPAL_SHELTER,
      wardId: 'ward-91',
      address: 'Near Bus Terminal, Shivajinagar',
      operatingHours: '10:00 AM - 06:00 PM',
      sourceAgency: 'BBMP Disaster Management Cell',
      contactPhone: '080-22221188',
      hasDrinkingWater: true,
      hasORS: true,
      hasWheelchairAccess: true,
      alertExpiresDate: '2026-06-15',
      lastVerifiedDate: '2026-05-01'
    });

    // Standard query
    const res = service.queryActiveCenters({
      wardId: 'ward-91',
      requireWheelchair: true,
      asOfDate: '2026-05-10',
      lowBandwidthMode: false
    });

    expect(res.activeCentersCount).toBe(1);
    expect(res.centers[0].amenities.wheelchairAccess).toBe(true);
    expect(res.centers[0].amenities.oralRehydrationSaltORS).toBe(true);

    // Low bandwidth query
    const lowBw = service.queryActiveCenters({
      asOfDate: '2026-05-10',
      lowBandwidthMode: true
    });

    expect(lowBw.lowBandwidthMode).toBe(true);
    expect(lowBw.centers[0].n).toBe('Shivajinagar Municipal Community Hall Cooling Center');
    expect(lowBw.centers[0].ph).toBe('080-22221188');
  });

  it('excludes centers whose heatwave alert has expired', () => {
    service.registerCoolingCenter({
      centerId: 'center-expired',
      name: 'Old Summer Center',
      operatingHours: '11:00 AM - 04:00 PM',
      sourceAgency: 'Health Dept',
      alertExpiresDate: '2026-04-30'
    });

    const res = service.queryActiveCenters({ asOfDate: '2026-05-01' });
    expect(res.activeCentersCount).toBe(0);
  });
});
