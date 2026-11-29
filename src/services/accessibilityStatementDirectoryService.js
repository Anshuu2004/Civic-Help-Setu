/**
 * Civic Service Accessibility Statement Directory Service
 * Issue #1559: Add an accessibility statement directory for civic services
 *
 * Catalogs compliance statements, WCAG 2.1 conformance tiers (A, AA, AAA),
 * screen-reader compatibility notes, assistive feature support, and official
 * grievance escalation contacts for external government portals.
 */

export const CONFORMANCE_TIER = {
  WCAG_2_1_AAA: 'WCAG_2_1_AAA',
  WCAG_2_1_AA: 'WCAG_2_1_AA',
  WCAG_2_1_A: 'WCAG_2_1_A',
  PARTIALLY_CONFORMANT: 'PARTIALLY_CONFORMANT',
  NON_CONFORMANT: 'NON_CONFORMANT'
};

const DEFAULT_STATEMENTS = [
  {
    serviceCode: 'IN-EPFO-PORTAL',
    serviceName: 'Employees Provident Fund Unified Member Portal',
    portalUrl: 'https://unifiedportal-mem.epfindia.gov.in',
    conformanceTier: CONFORMANCE_TIER.PARTIALLY_CONFORMANT,
    screenReaderCompatibility: ['NVDA (Windows)', 'TalkBack (Android)'],
    keyboardNavigable: true,
    highContrastMode: false,
    textResizeSupported: true,
    knownLimitations: [
      'CAPTCHA challenge on login page lacks audio alternative in vernacular languages.',
      'Some older passbook PDF tables lack structural headers for screen readers.'
    ],
    grievanceEmail: 'grievance-epfo@epfindia.gov.in',
    lastAuditedDate: '2026-08-20'
  },
  {
    serviceCode: 'IN-UIDAI-MYAADHAAR',
    serviceName: 'myAadhaar Citizen Portal',
    portalUrl: 'https://myaadhaar.uidai.gov.in',
    conformanceTier: CONFORMANCE_TIER.WCAG_2_1_AA,
    screenReaderCompatibility: ['JAWS', 'NVDA', 'VoiceOver (iOS)', 'TalkBack (Android)'],
    keyboardNavigable: true,
    highContrastMode: true,
    textResizeSupported: true,
    knownLimitations: [
      'Document re-upload preview modal occasionally loses focus during keyboard navigation.'
    ],
    grievanceEmail: 'help@uidai.gov.in',
    lastAuditedDate: '2026-09-12'
  }
];

export class AccessibilityStatementDirectoryService {
  constructor(initialData = DEFAULT_STATEMENTS) {
    this.directory = new Map();
    for (const item of initialData) {
      this.directory.set(item.serviceCode, item);
    }
  }

  getStatement(serviceCode) {
    if (!serviceCode) return null;
    return this.directory.get(String(serviceCode).trim().toUpperCase()) || null;
  }

  listStatements(filter = {}) {
    let list = Array.from(this.directory.values());

    if (filter.conformanceTier) {
      list = list.filter(item => item.conformanceTier === filter.conformanceTier);
    }

    if (filter.keyboardNavigable !== undefined) {
      list = list.filter(item => item.keyboardNavigable === filter.keyboardNavigable);
    }

    return list;
  }

  registerStatement(statement, actorRole) {
    if (actorRole !== 'ADMIN' && actorRole !== 'ACCESSIBILITY_AUDITOR') {
      return {
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Only authorized accessibility auditors or admins can register statements.'
      };
    }

    if (!statement.serviceCode || !statement.portalUrl || !statement.conformanceTier) {
      return {
        success: false,
        code: 'INVALID_PAYLOAD',
        message: 'serviceCode, portalUrl, and conformanceTier are required fields.'
      };
    }

    const code = String(statement.serviceCode).trim().toUpperCase();
    const record = {
      ...statement,
      serviceCode: code,
      updatedAt: new Date().toISOString()
    };

    this.directory.set(code, record);

    return {
      success: true,
      serviceCode: code,
      statement: record
    };
  }
}

export default AccessibilityStatementDirectoryService;
