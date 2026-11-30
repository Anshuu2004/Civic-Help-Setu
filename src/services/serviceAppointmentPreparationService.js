export class ServiceAppointmentPreparationService {
  constructor() {
    this.appointmentTemplates = new Map();
    this._initializeTemplates();
  }

  _initializeTemplates() {
    this.appointmentTemplates.set('PASSPORT_SEVA_KENDRA', {
      centreType: 'Passport Seva Kendra (PSK)',
      recommendedArrivalTimeMinutes: 15,
      essentialItems: [
        'Printed Application Receipt / Appointment Letter',
        'Original Identity Documents (plus 2 self-attested copies)',
        'Payment challan / online payment SMS proof',
        'Physical passport-size photographs (as per ICAO standards)'
      ],
      prohibitedItems: ['Large luggage', 'Weapons', 'Sharp objects', 'Electronic storage media'],
      biometricReadinessNote: 'Clean fingers free of mehndi / cuts for biometric fingerprint scanner.'
    });

    this.appointmentTemplates.set('RTO_DRIVING_TEST', {
      centreType: 'Regional Transport Office (RTO)',
      recommendedArrivalTimeMinutes: 30,
      essentialItems: [
        'Learner Licence original',
        'Application Form 4 printout',
        'Vehicle registration certificate & valid insurance for test vehicle',
        'Pollution Under Control (PUC) certificate'
      ],
      prohibitedItems: ['Mobile phones during vehicle driving test'],
      biometricReadinessNote: 'Wear formal footwear suitable for pedal operation during driving trial.'
    });
  }

  getPreparationChecklist(centreType) {
    const template = this.appointmentTemplates.get(centreType);
    if (!template) {
      return {
        centreType: 'General Government Office / Kendra',
        recommendedArrivalTimeMinutes: 20,
        essentialItems: ['Original documents with 2 photocopies', 'Government identity proof', 'Application reference SMS/email'],
        prohibitedItems: ['Hazardous materials'],
        biometricReadinessNote: 'Carry valid physical photo identity proof.'
      };
    }
    return template;
  }
}
