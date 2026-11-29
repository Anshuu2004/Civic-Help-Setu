export class ApplicationStatusExplanationGuideService {
  constructor() {
    this.statusExplanations = new Map();
    this._initializeExplanations();
  }

  _initializeExplanations() {
    this.statusExplanations.set('SCRUTINY_PENDING', {
      rawStatus: 'Scrutiny Pending',
      plainLanguageMeaning: 'Your application has been received and is waiting in queue to be opened and checked by a dealing clerk for document completeness.',
      nextStepForCitizen: 'No action needed at this stage. Keep original documents ready for potential field verification.',
      expectedTimelineDays: 3,
      isActionRequired: false
    });

    this.statusExplanations.set('DEFICIENCY_MEMO_ISSUED', {
      rawStatus: 'Deficiency / Objection Raised',
      plainLanguageMeaning: 'The reviewing officer noticed an incomplete document, blurry scan, or mismatch in addresses.',
      nextStepForCitizen: 'Log in to the portal immediately and upload the requested rectified document within statutory cure notice period (usually 15 days).',
      expectedTimelineDays: 0,
      isActionRequired: true
    });

    this.statusExplanations.set('FIELD_VERIFICATION_SCHEDULED', {
      rawStatus: 'Sent for Field Verification (Patwari/Police)',
      plainLanguageMeaning: 'A local verification officer (e.g. Patwari, Lekhpal, or Police Beat Officer) has been assigned to confirm residency or physical facts.',
      nextStepForCitizen: 'Ensure your phone is reachable. Be available at your residential address with original identity documents.',
      expectedTimelineDays: 7,
      isActionRequired: true
    });
  }

  explainStatus(rawStatusKey) {
    const explanation = this.statusExplanations.get(rawStatusKey);
    if (!explanation) {
      return {
        rawStatus: rawStatusKey,
        plainLanguageMeaning: 'Status logged in official system. Please check with your district nodal officer if no update occurs within statutory SLA.',
        nextStepForCitizen: 'Monitor SMS and portal notifications.',
        isActionRequired: false
      };
    }
    return explanation;
  }
}
