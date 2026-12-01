/**
 * legalAidReferralNavigatorService.js
 *
 * Legal-Aid Referral Navigator (#1732)
 * Routes citizens to statutory Free Legal Aid authorities (NALSA, SLSA, DLSA, Taluk Legal Services):
 * - Evaluates eligibility criteria under Section 12 of the Legal Services Authorities Act, 1987
 *   (Women, Children, SC/ST, Industrial Workmen, Victims of Trafficking/Disaster, Low-Income earners)
 * - Explicitly avoids automated legal advice or outcome guarantees
 * - Attributes official statutory clinics, helpline 15100, and verified e-filing application portals
 * - Clear uncertainty disclaimers and structured contact steps
 */

export const LEGAL_AID_ELIGIBILITY_CATEGORIES = {
  WOMAN_OR_CHILD: 'WOMAN_OR_CHILD',
  SC_OR_ST: 'SC_OR_ST',
  INDUSTRIAL_WORKMAN: 'INDUSTRIAL_WORKMAN',
  VICTIM_OF_TRAFFICKING_OR_BEGAR: 'VICTIM_OF_TRAFFICKING_OR_BEGAR',
  DISABLED_OR_MENTALLY_ILL: 'DISABLED_OR_MENTALLY_ILL',
  VICTIM_OF_MASS_DISASTER_OR_ETHNIC_VIOLENCE: 'VICTIM_OF_MASS_DISASTER_OR_ETHNIC_VIOLENCE',
  PERSON_IN_CUSTODY: 'PERSON_IN_CUSTODY',
  LOW_INCOME_CEILING_MET: 'LOW_INCOME_CEILING_MET'
};

export class LegalAidReferralNavigatorService {
  constructor(defaultStateIncomeCeilingInr = 300000) {
    this.defaultStateIncomeCeilingInr = defaultStateIncomeCeilingInr;
    this.authorities = [
      {
        tier: 'NATIONAL',
        name: 'National Legal Services Authority (NALSA)',
        statutoryAct: 'Legal Services Authorities Act, 1987',
        helpline: '15100 (National Free Legal Aid Toll-Free)',
        portalUrl: 'https://nalsa.gov.in',
        onlineFilingUrl: 'https://nalsa.gov.in/lsams/'
      },
      {
        tier: 'DISTRICT',
        name: 'District Legal Services Authority (DLSA)',
        statutoryAct: 'District Court Complex Legal Aid Clinic',
        helpline: 'Contact District Court Helpdesk',
        portalUrl: 'https://districts.ecourts.gov.in'
      }
    ];
  }

  /**
   * Evaluates eligibility under Section 12 criteria without providing legal counsel.
   */
  evaluateReferralEligibility({
    isWomanOrChild = false,
    isScOrSt = false,
    isIndustrialWorkman = false,
    isInCustody = false,
    isPersonWithDisability = false,
    annualHouseholdIncomeInr = null,
    stateIncomeCeilingInr = null,
    disputeDomain = 'CIVIL'
  }) {
    const qualifyingCriteria = [];
    const ceiling = stateIncomeCeilingInr || this.defaultStateIncomeCeilingInr;

    // Statutory automatic categories under Sec 12
    if (isWomanOrChild) qualifyingCriteria.push(LEGAL_AID_ELIGIBILITY_CATEGORIES.WOMAN_OR_CHILD);
    if (isScOrSt) qualifyingCriteria.push(LEGAL_AID_ELIGIBILITY_CATEGORIES.SC_OR_ST);
    if (isIndustrialWorkman) qualifyingCriteria.push(LEGAL_AID_ELIGIBILITY_CATEGORIES.INDUSTRIAL_WORKMAN);
    if (isInCustody) qualifyingCriteria.push(LEGAL_AID_ELIGIBILITY_CATEGORIES.PERSON_IN_CUSTODY);
    if (isPersonWithDisability) qualifyingCriteria.push(LEGAL_AID_ELIGIBILITY_CATEGORIES.DISABLED_OR_MENTALLY_ILL);

    // Income ceiling category
    if (annualHouseholdIncomeInr !== null && annualHouseholdIncomeInr <= ceiling) {
      qualifyingCriteria.push(LEGAL_AID_ELIGIBILITY_CATEGORIES.LOW_INCOME_CEILING_MET);
    }

    const isEligible = qualifyingCriteria.length > 0;

    return {
      isPotentiallyEligible: isEligible,
      qualifyingCriteria,
      governingStatute: 'Section 12 of the Legal Services Authorities Act, 1987',
      applicableIncomeCeilingInr: ceiling,
      recommendedAuthorities: this.authorities,
      actionableApplicationSteps: [
        'Call the national 24/7 legal aid toll-free helpline at 15100 for immediate duty counsel.',
        'Submit a digital application via the official NALSA Legal Services Management System (https://nalsa.gov.in/lsams/).',
        'Alternatively, visit the Front Office Legal Aid Clinic located at your nearest District Court Complex with income/identity proof.'
      ],
      mandatoryLegalDisclaimer: 'IMPORTANT: This tool provides administrative referrals to official legal aid institutions only. It does not provide legal advice, legal opinion, representation, or outcome assurances.'
    };
  }
}

export const legalAidReferralNavigatorService = new LegalAidReferralNavigatorService();
