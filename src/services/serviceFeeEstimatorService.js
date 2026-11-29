/**
 * Interactive Service Fee & Multi-Tier Expense Calculator.
 *
 * Computes exact citizen payable costs across statutory government treasury fees,
 * expedited Tatkal processing charges, physical postal booklet delivery,
 * notary stamp duty, and CSC digital kiosk facilitation fees.
 * Handles BPL (Below Poverty Line) statutory waivers and concessions.
 */

export const CONCESSION_CATEGORIES = [
  { id: 'NONE', label: 'General / No Concession', discountRate: 0 },
  { id: 'BPL', label: 'BPL / Antyodaya Cardholder (100% Base Fee Exemption)', discountRate: 1.0 },
  { id: 'PWD', label: 'Person with Disability (Divyangjan - 50% Concession)', discountRate: 0.5 },
  { id: 'SENIOR', label: 'Senior Citizen (60+ Years - 25% Concession)', discountRate: 0.25 },
  { id: 'STUDENT', label: 'Enrolled Student (Academic Concession - 25%)', discountRate: 0.25 },
];

export const DEFAULT_ESTIMATOR_OPTIONS = {
  isTatkal: false,
  needsPostalDelivery: true,
  needsNotaryAffidavit: false,
  needsKioskAssistance: false,
  concessionId: 'NONE',
};

// A number is only a fee when it is written as money. "within 21 days" is not a charge of 21.
const RUPEE_AMOUNT = /(?:₹|\bRs\.?|\bINR)\s*([\d,]*\d)(?:\s*[-–]\s*(?:₹|Rs\.?|INR)?\s*([\d,]*\d))?|\b([\d,]*\d)\s*(?:INR\b|rupees\b)/gi;
const STARTS_FREE = /^\s*(?:free\b|nil\b|no government fee)/i;
const MENTIONS_FREE = /\bfree\b/i;
const NOT_EXACT = /\b(?:approx|varies|depending|additional|nominal|typically|assessed)/i;

const toNumber = (text) => parseInt(text.replace(/,/g, ''), 10);

/**
 * Reads a published fee sentence without inventing a figure.
 *
 * kind is "free", "fixed" (one amount), "range" (several or approximate amounts) or "unknown".
 */
export function describePublishedFee(feeString = '') {
  const text = typeof feeString === 'string' || typeof feeString === 'number' ? String(feeString).trim() : '';
  if (/^[\d,]*\d$/.test(text)) {
    const amount = toNumber(text);
    return { kind: amount ? 'fixed' : 'free', min: amount, max: amount, text };
  }
  const amounts = [...text.matchAll(RUPEE_AMOUNT)]
    .flatMap((m) => [m[1], m[2], m[3]])
    .filter(Boolean)
    .map(toNumber)
    .filter((n) => !Number.isNaN(n));
  if (amounts.length === 0) {
    return STARTS_FREE.test(text)
      ? { kind: 'free', min: 0, max: 0, text }
      : { kind: 'unknown', min: null, max: null, text };
  }
  if (STARTS_FREE.test(text)) return { kind: 'range', min: 0, max: Math.max(...amounts), text };
  const min = Math.min(...amounts);
  const max = Math.max(...amounts);
  const mayBeFree = MENTIONS_FREE.test(text);
  const exact = min === max && !mayBeFree && !NOT_EXACT.test(text);
  return { kind: exact ? 'fixed' : 'range', min, max, text };
}

/**
 * The lowest published amount in a fee string, or 0 when none is published.
 * Use describePublishedFee to tell "free" apart from "unknown".
 */
export function parseBaseFeeAmount(feeString = '') {
  return describePublishedFee(feeString).min ?? 0;
}

/**
 * Calculates itemized breakdown and net payable amount for a given service.
 */
export function calculateEstimatedCost(serviceRecord = {}, userOptions = {}) {
  const service = serviceRecord || {};
  const opts = { ...DEFAULT_ESTIMATOR_OPTIONS, ...userOptions };

  const rawFeeString = service.fees || (service.fee ? String(service.fee) : '0');
  const publishedFee = describePublishedFee(rawFeeString);
  const baseFee = publishedFee.min ?? 0;
  const source = (service.officialSources || []).find((item) => item?.url) || null;

  // Surcharges
  const tatkalFee = opts.isTatkal ? Math.max(500, Math.round(baseFee * 1.5)) : 0;
  const postalFee = opts.needsPostalDelivery ? 50 : 0;
  const notaryFee = opts.needsNotaryAffidavit ? 150 : 0;
  const kioskFee = opts.needsKioskAssistance ? 60 : 0;

  // Concession calculation
  const selectedConcession = CONCESSION_CATEGORIES.find((c) => c.id === opts.concessionId) || CONCESSION_CATEGORIES[0];
  const waiverDiscount = Math.round(baseFee * selectedConcession.discountRate);
  const discountedBaseFee = Math.max(0, baseFee - waiverDiscount);

  const grossTotal = baseFee + tatkalFee + postalFee + notaryFee + kioskFee;
  const netPayable = discountedBaseFee + tatkalFee + postalFee + notaryFee + kioskFee;
  // An unpublished fee is not an exemption.
  const isFullyExempt = netPayable === 0 && publishedFee.kind !== 'unknown' && (publishedFee.max === 0 || waiverDiscount > 0);

  const breakdownItems = [
    {
      label: 'Statutory Government Application Fee',
      amount: baseFee,
      discountedAmount: discountedBaseFee,
      isExempted: waiverDiscount > 0,
      description: 'Treasury Challan / Non-Judicial Head',
    },
  ];

  if (opts.isTatkal) {
    breakdownItems.push({
      label: 'Tatkal / Priority Fast-Track Processing Surcharge',
      amount: tatkalFee,
      description: 'Guaranteed 24-48 hour prioritized verification',
    });
  }

  if (opts.needsPostalDelivery) {
    breakdownItems.push({
      label: 'Speed Post Secure Document Dispatch',
      amount: postalFee,
      description: 'Department of Posts barcoded tracked parcel',
    });
  }

  if (opts.needsNotaryAffidavit) {
    breakdownItems.push({
      label: 'Notarized Affidavit & Stamp Paper Duty',
      amount: notaryFee,
      description: 'Executive magistrate / public notary attestation',
    });
  }

  if (opts.needsKioskAssistance) {
    breakdownItems.push({
      label: 'CSC / Citizen Facilitation Center Service Charge',
      amount: kioskFee,
      description: 'Operator data entry, scanner and biometric capture',
    });
  }

  return {
    serviceName: service.name || 'Civic Service',
    publishedFee,
    officialSource: source,
    lastVerified: service.lastVerified || null,
    baseFee,
    tatkalFee,
    postalFee,
    notaryFee,
    kioskFee,
    grossTotal,
    waiverDiscount,
    netPayable,
    isFullyExempt,
    concessionName: selectedConcession.label,
    breakdownItems,
  };
}
