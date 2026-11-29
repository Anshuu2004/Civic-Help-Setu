/**
 * Profile Completeness Guide (Without Sensitive IDs) Service
 * Issue #1558: Create a profile completeness guide without sensitive IDs
 *
 * Evaluates citizen profile readiness for civic applications using non-sensitive
 * attributes (Full Name, Contact Email, State/District Domicile, Preferred Language,
 * Disability Accommodation preference, Notification Mode) without requiring Aadhaar,
 * PAN, or biometric keys.
 */

export const PROFILE_FIELDS = [
  { key: 'fullName', weight: 20, label: 'Full Name (as per documents)' },
  { key: 'preferredLanguage', weight: 15, label: 'Preferred Interface & Guidance Language' },
  { key: 'stateDomicile', weight: 20, label: 'State & District of Domicile' },
  { key: 'contactEmail', weight: 15, label: 'Verified Contact Email for Notices' },
  { key: 'notificationPreference', weight: 15, label: 'Notification Dispatch Preference' },
  { key: 'accessibilityNeeds', weight: 15, label: 'Special Accommodation / Accessibility Needs' }
];

export class ProfileCompletenessGuideService {
  /**
   * Assesses profile completeness and generates a transparent progress score
   * and action checklist.
   */
  calculateCompleteness(profile = {}) {
    let score = 0;
    const completedItems = [];
    const missingItems = [];

    // Ensure strictly no sensitive keys are processed or returned
    const sanitizedInput = { ...profile };
    delete sanitizedInput.aadhaarNumber;
    delete sanitizedInput.panNumber;
    delete sanitizedInput.passportNumber;
    delete sanitizedInput.bankAccountNumber;

    for (const field of PROFILE_FIELDS) {
      const val = sanitizedInput[field.key];
      const isFilled = val !== undefined && val !== null && String(val).trim().length > 0;

      if (isFilled) {
        score += field.weight;
        completedItems.push({
          key: field.key,
          label: field.label,
          weight: field.weight
        });
      } else {
        missingItems.push({
          key: field.key,
          label: field.label,
          weight: field.weight,
          actionHint: `Set up your ${field.label} to streamline scheme matching.`
        });
      }
    }

    const readinessTier = score >= 85 ? 'HIGH' : score >= 50 ? 'MODERATE' : 'INITIAL';

    return {
      success: true,
      score,
      maxScore: 100,
      readinessTier,
      completedItems,
      missingItems,
      assessedAt: new Date().toISOString()
    };
  }
}

export default ProfileCompletenessGuideService;
