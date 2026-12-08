import crypto from 'node:crypto';

export class GuidedChecklistBuilderService {
  constructor() {
    this.customChecklists = new Map();
  }

  buildChecklist(workflowId, applicantAnswers = {}) {
    const {
      isMinor = false,
      isEmployed = false,
      isOwnerOfProperty = false,
      hasExistingAadhaarLink = true
    } = applicantAnswers;

    const checklistId = `CHK-BLD-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const requiredItems = [];

    // Core Identity Step
    requiredItems.push({
      itemId: 'identity-proof',
      title: 'Proof of Identity',
      documentOptions: ['Voter ID', 'Passport', 'PAN Card'],
      mandatory: true,
      condition: 'Mandatory for all citizens'
    });

    // Conditional Steps based on user context
    if (isMinor) {
      requiredItems.push({
        itemId: 'minor-guardian-consent',
        title: 'Guardian Consent & Birth Certificate',
        documentOptions: ['Municipal Birth Certificate', 'Court Guardianship Order'],
        mandatory: true,
        condition: 'Triggered because applicant is a minor (<18 years)'
      });
    }

    if (isEmployed) {
      requiredItems.push({
        itemId: 'income-salary-slip',
        title: 'Income / Employer Verification',
        documentOptions: ['Form 16', '3 Months Salary Slip'],
        mandatory: false,
        condition: 'Recommended for employed applicants claiming salary concessions'
      });
    }

    if (isOwnerOfProperty) {
      requiredItems.push({
        itemId: 'property-mutation-deed',
        title: 'Ownership Title / Mutation Copy',
        documentOptions: ['Sale Deed', 'Latest Property Tax Receipt'],
        mandatory: true,
        condition: 'Required for property-linked civic entitlements'
      });
    }

    const checklist = {
      checklistId,
      workflowId,
      applicantAnswers,
      totalItems: requiredItems.length,
      items: requiredItems,
      createdAt: new Date().toISOString()
    };

    this.customChecklists.set(checklistId, checklist);
    return checklist;
  }

  getChecklist(checklistId) {
    return this.customChecklists.get(checklistId) || null;
  }
}
