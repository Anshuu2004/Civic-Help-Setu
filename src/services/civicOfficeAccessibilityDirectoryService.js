export class CivicOfficeAccessibilityDirectoryService {
  constructor() {
    this.offices = new Map();
  }

  registerOffice(officeData = {}) {
    const {
      officeId,
      name,
      district,
      address,
      accessibilityFeatures = {
        hasWheelchairRamp: false,
        hasElevator: false,
        hasAccessibleRestroom: false,
        hasBrailleSignage: false
      },
      citizenFacilities = {
        hasDrinkingWater: true,
        hasWaitingArea: true,
        hasPhotocopyHelpdesk: false
      },
      verifiedDate = new Date().toISOString().split('T')[0]
    } = officeData;

    if (!officeId || !name) {
      throw new Error('officeId and name are required.');
    }

    const office = {
      officeId,
      name,
      district: district || 'Central',
      address: address || '',
      accessibilityFeatures,
      citizenFacilities,
      verifiedDate
    };

    this.offices.set(officeId, office);
    return office;
  }

  filterOfficesByAccessibility(filters = {}) {
    const { requiresRamp = false, requiresElevator = false, requiresAccessibleRestroom = false } = filters;

    return Array.from(this.offices.values()).filter((off) => {
      if (requiresRamp && !off.accessibilityFeatures.hasWheelchairRamp) return false;
      if (requiresElevator && !off.accessibilityFeatures.hasElevator) return false;
      if (requiresAccessibleRestroom && !off.accessibilityFeatures.hasAccessibleRestroom) return false;
      return true;
    });
  }

  getOffice(officeId) {
    return this.offices.get(officeId) || null;
  }
}
