export class CivicApplicationFeeEstimatorService {
  constructor() {
    this.feeSchedules = new Map();
  }

  registerFeeSchedule(serviceId, schedule = {}) {
    const {
      serviceName,
      baseFeeInr = 0,
      processingMode = 'STANDARD',
      tatkalSurchargeInr = 0,
      userCategoryExemptions = {}, // e.g. { BPL: 0, SC_ST: 0.5, WOMEN: 0 }
      statutorySourceReference,
      lastVerifiedDate = new Date().toISOString().split('T')[0]
    } = schedule;

    if (!statutorySourceReference) {
      throw new Error('statutorySourceReference is mandatory for fee accuracy.');
    }

    const entry = {
      serviceId,
      serviceName: serviceName || serviceId,
      baseFeeInr,
      tatkalSurchargeInr,
      userCategoryExemptions,
      statutorySourceReference,
      lastVerifiedDate
    };

    this.feeSchedules.set(serviceId, entry);
    return entry;
  }

  estimateFee(serviceId, options = {}) {
    const schedule = this.feeSchedules.get(serviceId);
    if (!schedule) {
      throw new Error(`Fee schedule for ${serviceId} not found.`);
    }

    const { userCategory = 'GENERAL', isTatkal = false } = options;
    let applicableBaseFee = schedule.baseFeeInr;
    let appliedExemption = null;

    if (schedule.userCategoryExemptions[userCategory] !== undefined) {
      const discountRatio = schedule.userCategoryExemptions[userCategory];
      applicableBaseFee = Math.round(applicableBaseFee * discountRatio);
      appliedExemption = `${userCategory} concession applied (${(1 - discountRatio) * 100}% discount)`;
    }

    const surcharge = isTatkal ? schedule.tatkalSurchargeInr : 0;
    const totalEstimatedFeeInr = applicableBaseFee + surcharge;

    return {
      serviceId,
      serviceName: schedule.serviceName,
      baseFeeInr: schedule.baseFeeInr,
      appliedExemption,
      tatkalSurchargeInr: surcharge,
      totalEstimatedFeeInr,
      statutorySourceReference: schedule.statutorySourceReference,
      lastVerifiedDate: schedule.lastVerifiedDate
    };
  }
}
