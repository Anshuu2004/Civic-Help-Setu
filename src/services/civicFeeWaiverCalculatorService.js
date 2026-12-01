/**
 * Civic Fee & Waiver Transparency Calculator (#1879)
 *
 * Calculates official government service fees, statutory waivers (BPL,
 * Senior Citizen, SC/ST, PwD), and itemized breakdowns.
 */

export function calculateCivicFeeWithWaivers(baseFee, applicant = {}) {
  const fee = Math.max(0, Number(baseFee) || 0);
  let waiverPct = 0;
  const appliedWaivers = [];

  if (applicant.isBplCardHolder) {
    waiverPct = 100;
    appliedWaivers.push('BPL_FULL_WAIVER');
  } else if (applicant.isPersonWithDisability) {
    waiverPct = Math.max(waiverPct, 50);
    appliedWaivers.push('PWD_50_PCT_WAIVER');
  } else if (Number(applicant.age) >= 60) {
    waiverPct = Math.max(waiverPct, 25);
    appliedWaivers.push('SENIOR_CITIZEN_25_PCT_WAIVER');
  }

  const discountAmount = Number(((fee * waiverPct) / 100).toFixed(2));
  const payableAmount = Number((fee - discountAmount).toFixed(2));

  return {
    baseFee: fee,
    waiverPct,
    discountAmount,
    payableAmount,
    appliedWaivers,
  };
}
