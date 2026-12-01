/**
 * workerWelfareSchemePathwayNavigatorService.js
 *
 * Worker Welfare Scheme Pathway Navigator (#1733)
 * Maps unorganized and gig workers (construction, domestic work, street vending, transport drivers)
 * to statutory welfare boards and government benefit schemes:
 * - Differentiates potential fit from official eligibility (avoids deceptive guarantees)
 * - Details effective rules, issuing boards, official registration portals (e-Shram, BoCW Board), and required documents
 * - Flags stale or expired welfare guidelines (> 12 months without verification)
 */

export const WORKER_OCCUPATION_SECTOR = {
  CONSTRUCTION_BOCW: 'CONSTRUCTION_BOCW',
  DOMESTIC_WORKER: 'DOMESTIC_WORKER',
  STREET_VENDOR: 'STREET_VENDOR',
  TRANSPORT_AUTO_TAXI: 'TRANSPORT_AUTO_TAXI',
  GIG_DELIVERY_PLATFORM: 'GIG_DELIVERY_PLATFORM',
  AGRICULTURAL_LABOR: 'AGRICULTURAL_LABOR'
};

const SCHEME_PATHWAYS = [
  {
    schemeId: 'bocw-welfare-board',
    name: 'Building and Other Construction Workers (BoCW) Welfare Fund',
    targetSectors: [WORKER_OCCUPATION_SECTOR.CONSTRUCTION_BOCW],
    minAge: 18,
    maxAge: 60,
    requiredWorkDaysYear: 90,
    benefitsSummary: 'Accident insurance, maternity allowance, pension after 60, children scholarship.',
    requiredDocuments: ['Employer / Contractor 90-day work certificate', 'Bank Passbook copy', 'Aadhaar copy (for DBT)'],
    officialPortalUrl: 'https://bocw.gov.in',
    administeringBoard: 'State Building & Other Construction Workers Welfare Board',
    effectiveRuleDate: '2024-04-01',
    lastVerifiedDate: '2026-10-15'
  },
  {
    schemeId: 'eshram-national-database',
    name: 'e-Shram National Database of Unorganised Workers (NDUW)',
    targetSectors: Object.values(WORKER_OCCUPATION_SECTOR),
    minAge: 16,
    maxAge: 59,
    benefitsSummary: 'Universal UAN card, accident insurance cover under PMSBY, priority social security benefits.',
    requiredDocuments: ['Aadhaar seeded active mobile number', 'Valid Bank Account IFSC'],
    officialPortalUrl: 'https://eshram.gov.in',
    administeringBoard: 'Ministry of Labour & Employment, Govt of India',
    effectiveRuleDate: '2023-08-01',
    lastVerifiedDate: '2026-11-01'
  },
  {
    schemeId: 'pm-svanidhi-credit',
    name: 'PM Street Vendor AtmaNirbhar Nidhi (PM SVANidhi)',
    targetSectors: [WORKER_OCCUPATION_SECTOR.STREET_VENDOR],
    minAge: 18,
    maxAge: 70,
    benefitsSummary: 'Collateral-free working capital micro-loans (Rs 10k, 20k, 50k) with 7% interest subsidy.',
    requiredDocuments: ['Urban Local Body (ULB) Vending Certificate or Letter of Recommendation (LoR)'],
    officialPortalUrl: 'https://pmsvanidhi.mohua.gov.in',
    administeringBoard: 'Ministry of Housing and Urban Affairs (MoHUA)',
    effectiveRuleDate: '2024-01-01',
    lastVerifiedDate: '2026-09-30'
  }
];

export class WorkerWelfareSchemePathwayNavigatorService {
  constructor(customSchemes = null) {
    this.schemes = customSchemes || SCHEME_PATHWAYS;
  }

  /**
   * Matches worker profile against welfare schemes.
   */
  evaluateWorkerPathways({
    sector,
    age,
    annualIncomeInr = null,
    workedDaysInLastYear = null,
    asOfDate = new Date()
  }) {
    if (!sector || !age) {
      throw new Error('sector and age are required to evaluate worker welfare pathways.');
    }

    const potentialPathways = [];
    const oneYearMs = 365 * 24 * 60 * 60 * 1000;
    const nowTime = new Date(asOfDate).getTime();

    for (const scheme of this.schemes) {
      if (!scheme.targetSectors.includes(sector)) {
        continue;
      }

      const matchReasons = [];
      let isPotentialFit = true;

      if (age < scheme.minAge || (scheme.maxAge && age > scheme.maxAge)) {
        isPotentialFit = false;
      } else {
        matchReasons.push(`Age ${age} falls within eligible window (${scheme.minAge}-${scheme.maxAge || 'None'} yrs)`);
      }

      if (scheme.requiredWorkDaysYear) {
        if (workedDaysInLastYear !== null && workedDaysInLastYear < scheme.requiredWorkDaysYear) {
          isPotentialFit = false;
        } else if (workedDaysInLastYear >= scheme.requiredWorkDaysYear) {
          matchReasons.push(`Satisfies minimum ${scheme.requiredWorkDaysYear} working days criterion`);
        }
      }

      // Freshness / Stale check
      const verifiedTime = new Date(scheme.lastVerifiedDate).getTime();
      const isStale = (nowTime - verifiedTime) > oneYearMs;

      if (isPotentialFit) {
        potentialPathways.push({
          schemeId: scheme.schemeId,
          schemeName: scheme.name,
          administeringBoard: scheme.administeringBoard,
          officialPortalUrl: scheme.officialPortalUrl,
          benefitsSummary: scheme.benefitsSummary,
          requiredDocuments: scheme.requiredDocuments,
          fitRationale: matchReasons,
          isRuleStale: isStale,
          lastVerifiedDate: scheme.lastVerifiedDate,
          ruleStaleWarning: isStale ? 'Warning: Official guidelines have not been re-verified in over 12 months.' : null
        });
      }
    }

    return {
      evaluatedSector: sector,
      workerAge: age,
      totalMatchedPathways: potentialPathways.length,
      pathways: potentialPathways,
      statutoryDisclaimer: 'Potential fit does not guarantee official sanction. Final enrollment decision rests solely with the competent Welfare Board following biometric/document verification.'
    };
  }
}

export const workerWelfareSchemePathwayNavigatorService = new WorkerWelfareSchemePathwayNavigatorService();
