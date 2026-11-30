import { describe, it, expect, beforeEach } from 'vitest';
import { CivicOfficeAccessibilityDirectoryService } from './civicOfficeAccessibilityDirectoryService.js';

describe('CivicOfficeAccessibilityDirectoryService (#1533)', () => {
  let directory;

  beforeEach(() => {
    directory = new CivicOfficeAccessibilityDirectoryService();
  });

  it('registers and filters offices based on wheelchair ramps and accessible facilities', () => {
    directory.registerOffice({
      officeId: 'sdm-alipur',
      name: 'SDM Office Alipur',
      district: 'North Delhi',
      accessibilityFeatures: {
        hasWheelchairRamp: true,
        hasElevator: false,
        hasAccessibleRestroom: true
      }
    });

    directory.registerOffice({
      officeId: 'bdo-kalyan',
      name: 'Block Development Office Kalyan',
      district: 'Rural',
      accessibilityFeatures: {
        hasWheelchairRamp: false,
        hasElevator: false,
        hasAccessibleRestroom: false
      }
    });

    const rampOffices = directory.filterOfficesByAccessibility({ requiresRamp: true });
    expect(rampOffices.length).toBe(1);
    expect(rampOffices[0].officeId).toBe('sdm-alipur');
  });
});
