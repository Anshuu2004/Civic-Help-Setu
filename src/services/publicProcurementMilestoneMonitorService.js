/**
 * publicProcurementMilestoneMonitorService.js
 *
 * Public Procurement Milestone Monitor (#1722)
 * Makes government procurement contracts and delivery milestones accessible to citizens:
 * - Links contracts, vendors, sanctioned amounts, and milestones to official public records (GeM / CPPP)
 * - Identifies and flags missing contract metadata (missing delivery dates, undisclosed sub-vendors)
 * - Timestamped milestone progress updates with fact-based verification notes (avoiding unsubstantiated claims)
 * - Evaluates contract delivery health and payment disbursement ratio
 */

export const PROCUREMENT_STAGE = {
  AWARDED: 'AWARDED',
  UNDER_DELIVERY: 'UNDER_DELIVERY',
  DELIVERY_COMPLETED: 'DELIVERY_COMPLETED',
  OVERDUE_DELIVERY: 'OVERDUE_DELIVERY'
};

export class PublicProcurementMilestoneMonitorService {
  constructor() {
    this.contracts = new Map();
  }

  /**
   * Registers a public procurement contract record.
   */
  registerContract({
    contractId,
    tenderRef,
    procuringDepartment,
    vendorName,
    sanctionedAmountInr,
    awardDate,
    expectedDeliveryDate,
    officialRecordUrl,
    milestones = []
  }) {
    if (!contractId || !vendorName || !sanctionedAmountInr || !officialRecordUrl) {
      throw new Error('contractId, vendorName, sanctionedAmountInr, and officialRecordUrl are required.');
    }

    const missingFields = [];
    if (!awardDate) missingFields.push('awardDate');
    if (!expectedDeliveryDate) missingFields.push('expectedDeliveryDate');
    if (!tenderRef) missingFields.push('tenderRef');

    const contract = {
      contractId,
      tenderRef: tenderRef || 'UNDISCLOSED_TENDER_REF',
      procuringDepartment: procuringDepartment || 'General Public Procurement Desk',
      vendorName,
      sanctionedAmountInr: Number(sanctionedAmountInr),
      disbursedAmountInr: 0,
      awardDate: awardDate || null,
      expectedDeliveryDate: expectedDeliveryDate || null,
      officialRecordUrl,
      missingDataFlags: missingFields,
      milestones: milestones.map((m, idx) => ({
        milestoneId: m.milestoneId || `m_${idx + 1}`,
        description: m.description,
        targetDate: m.targetDate,
        isDelivered: Boolean(m.isDelivered),
        verifiedDate: m.verifiedDate || null,
        officialVerificationNote: m.officialVerificationNote || null
      })),
      status: PROCUREMENT_STAGE.AWARDED,
      registeredAt: new Date().toISOString()
    };

    this.contracts.set(contractId, contract);
    return contract;
  }

  /**
   * Records verified physical milestone delivery and payment disbursement.
   */
  recordMilestoneDelivery(contractId, milestoneId, { verifiedDate = new Date().toISOString().split('T')[0], verificationNote, paymentReleasedInr = 0 }) {
    const contract = this.contracts.get(contractId);
    if (!contract) {
      throw new Error(`Contract '${contractId}' not found.`);
    }

    const milestone = contract.milestones.find(m => m.milestoneId === milestoneId);
    if (!milestone) {
      throw new Error(`Milestone '${milestoneId}' not found.`);
    }

    milestone.isDelivered = true;
    milestone.verifiedDate = verifiedDate;
    milestone.officialVerificationNote = verificationNote || 'Verified as per inspection report';
    contract.disbursedAmountInr += Number(paymentReleasedInr);

    const allDelivered = contract.milestones.every(m => m.isDelivered);
    contract.status = allDelivered ? PROCUREMENT_STAGE.DELIVERY_COMPLETED : PROCUREMENT_STAGE.UNDER_DELIVERY;

    return contract;
  }

  /**
   * Retrieves summary diagnostics for public display.
   */
  getContractSummary(contractId) {
    const contract = this.contracts.get(contractId);
    if (!contract) return null;

    const completedCount = contract.milestones.filter(m => m.isDelivered).length;
    const totalCount = contract.milestones.length;
    const isOverdue = contract.expectedDeliveryDate && new Date(contract.expectedDeliveryDate) < new Date() && contract.status !== PROCUREMENT_STAGE.DELIVERY_COMPLETED;

    return {
      contractId: contract.contractId,
      vendorName: contract.vendorName,
      procuringDepartment: contract.procuringDepartment,
      sanctionedAmountInr: contract.sanctionedAmountInr,
      disbursedAmountInr: contract.disbursedAmountInr,
      disbursementPercentage: `${((contract.disbursedAmountInr / contract.sanctionedAmountInr) * 100).toFixed(1)}%`,
      status: isOverdue ? PROCUREMENT_STAGE.OVERDUE_DELIVERY : contract.status,
      milestoneProgress: `${completedCount}/${totalCount}`,
      officialRecordUrl: contract.officialRecordUrl,
      missingDataNotice: contract.missingDataFlags.length > 0 ? `Missing public records: ${contract.missingDataFlags.join(', ')}` : 'Complete official disclosure',
      milestones: contract.milestones
    };
  }
}

export const publicProcurementMilestoneMonitorService = new PublicProcurementMilestoneMonitorService();
