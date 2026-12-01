/**
 * certificateReadinessService.js
 *
 * Unified Government Certificate Application Readiness Checker (#1400)
 *
 * - Reuses buildReadinessQuestionnaire & evaluateReadiness from
 *   applicationReadinessCheckerService.js
 * - Covers birth, death, income, domicile, caste, and residence certificates
 *   with jurisdiction-specific & conditional requirements
 * - File-free checklist completion & printable checklist generation
 * - Explicit unknown/unverified rule states (no guessing)
 * - Zero-PII enforcement, role/jurisdiction authorization, and audit log
 */

import {
  buildReadinessQuestionnaire,
  evaluateApplicationReadiness
} from './applicationReadinessCheckerService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const CERTIFICATE_TYPES = [
  { id: 'birth', label: 'Birth Certificate' },
  { id: 'death', label: 'Death Certificate' },
  { id: 'income', label: 'Income Certificate' },
  { id: 'domicile', label: 'Domicile Certificate' },
  { id: 'caste', label: 'Caste / Community Certificate' },
  { id: 'residence', label: 'Residence Certificate' }
];

export const CERTIFICATE_JURISDICTIONS = [
  { id: 'IN-DL', label: 'Delhi (e-District Delhi)' },
  { id: 'IN-KA', label: 'Karnataka (Nadakacheri / Seva Sindhu)' },
  { id: 'IN-UP', label: 'Uttar Pradesh (e-District UP)' },
  { id: 'IN-UNVERIFIED', label: 'Other / Unverified State or ULB' }
];

export const CERTIFICATE_RULES_CATALOG = {
  'income:IN-DL': {
    id: 'income:IN-DL',
    certificateType: 'income',
    jurisdictionId: 'IN-DL',
    jurisdiction: 'Delhi (Revenue Department)',
    name: 'Delhi Income Certificate (e-District)',
    portalUrl: 'https://edistrict.delhigovt.nic.in',
    sourceUrl: 'https://edistrict.delhigovt.nic.in',
    effectiveDate: '2025-04-01',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
    isVerifiedRule: true,
    eligibility: [
      'Applicant is an ordinary resident of NCT of Delhi',
      'Total family income falls within applicable statutory reporting threshold'
    ],
    documents: [
      'Identity proof (Passport, Voter ID, PAN, or Driving Licence — non-Aadhaar accepted)',
      'Address proof in Delhi (Electricity/Water bill, Voter ID, or Bank Passbook)',
      'Self-declaration of family annual income',
      'Salary slip / Form-16 / ITR (if salaried or taxpayer)'
    ],
    conditionalRules: [
      { condition: 'isRentedResidence', document: 'Registered/notarized rent agreement + landlord utility bill copy' },
      { condition: 'isMinor', document: 'Parent/guardian identity proof and school bonafide certificate' }
    ]
  },
  'domicile:IN-DL': {
    id: 'domicile:IN-DL',
    certificateType: 'domicile',
    jurisdictionId: 'IN-DL',
    jurisdiction: 'Delhi (Revenue Department)',
    name: 'Delhi Domicile Certificate (e-District)',
    portalUrl: 'https://edistrict.delhigovt.nic.in',
    sourceUrl: 'https://edistrict.delhigovt.nic.in',
    effectiveDate: '2025-04-01',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
    isVerifiedRule: true,
    eligibility: ['Continuous residence in Delhi for at least 3 years'],
    documents: [
      'Identity proof (Voter ID, Passport, or Driving Licence)',
      'Continuous 3-year residence proof (Utility bills, School records, or Ration Card)',
      'Self-declaration regarding non-possession of domicile of another state'
    ],
    conditionalRules: [
      { condition: 'isMinor', document: 'Parent domicile/residence proof + Birth Certificate' }
    ]
  },
  'caste:IN-KA': {
    id: 'caste:IN-KA',
    certificateType: 'caste',
    jurisdictionId: 'IN-KA',
    jurisdiction: 'Karnataka (Revenue / Atalji Janasnehi Kendra)',
    name: 'Karnataka Caste Certificate (Nadakacheri)',
    portalUrl: 'https://nadakacheri.karnataka.gov.in',
    sourceUrl: 'https://nadakacheri.karnataka.gov.in',
    effectiveDate: '2025-01-15',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    isVerifiedRule: true,
    eligibility: ['Belongs to notified SC/ST/OBC category in Karnataka state list'],
    documents: [
      'Identity and Karnataka residence proof',
      'School leaving / Transfer Certificate or parent caste certificate',
      'Self-declaration / family tree statement'
    ],
    conditionalRules: [
      { condition: 'isMarriedWoman', document: 'Pre-marriage father-side caste proof + marriage certificate' }
    ]
  },
  'birth:IN-UP': {
    id: 'birth:IN-UP',
    certificateType: 'birth',
    jurisdictionId: 'IN-UP',
    jurisdiction: 'Uttar Pradesh (CRS / e-Sathi)',
    name: 'UP Birth Certificate (CRS / Local Registrar)',
    portalUrl: 'https://dc.crsorgi.gov.in',
    sourceUrl: 'https://dc.crsorgi.gov.in',
    effectiveDate: '2023-10-01',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    isVerifiedRule: true,
    eligibility: ['Birth occurred within the jurisdiction of the municipal/panchayat registrar'],
    documents: [
      'Hospital birth/discharge slip (institutional birth) or Gram Pradhan/ASHA report (domiciliary)',
      'Parents’ identity and residence proof'
    ],
    conditionalRules: [
      { condition: 'isDelayedOver1Year', document: 'Non-Availability Certificate (Form 10) + SDM/Magistrate order + Notarized affidavit' }
    ]
  },
  'death:IN-DL': {
    id: 'death:IN-DL',
    certificateType: 'death',
    jurisdictionId: 'IN-DL',
    jurisdiction: 'Delhi (MCD / NDMC CRS)',
    name: 'Delhi Death Certificate (CRS)',
    portalUrl: 'https://dc.crsorgi.gov.in',
    sourceUrl: 'https://mcdonline.nic.in',
    effectiveDate: '2024-01-01',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    isVerifiedRule: true,
    eligibility: ['Death occurred within Delhi municipal limits'],
    documents: [
      'Medical Certificate of Cause of Death (Form 4/4A) or cremation/burial ground slip',
      'Informant identity proof'
    ],
    conditionalRules: [
      { condition: 'isDelayedOver1Year', document: 'Non-Availability Certificate + SDM/Magistrate order' }
    ]
  },
  'residence:IN-UP': {
    id: 'residence:IN-UP',
    certificateType: 'residence',
    jurisdictionId: 'IN-UP',
    jurisdiction: 'Uttar Pradesh (e-District UP)',
    name: 'UP Residence (Niwas) Certificate',
    portalUrl: 'https://edistrict.up.gov.in',
    sourceUrl: 'https://edistrict.up.gov.in',
    effectiveDate: '2025-01-01',
    lastVerifiedAt: '2026-11-15T11:00:00Z',
    isVerifiedRule: true,
    eligibility: ['Applicant resides at the stated UP address'],
    documents: [
      'Self-declaration form (Swatantra Praman Patra)',
      'Ration card, Voter ID, or Electricity bill',
      'Recent passport-size photograph'
    ],
    conditionalRules: [
      { condition: 'isRentedResidence', document: 'Rent agreement + landlord residence proof' }
    ]
  }
};

export const ALLOWED_CERTIFICATE_ADMINS = ['revenue_officer', 'tehsildar', 'registrar', 'operator', 'admin', 'reviewer'];

const CERT_AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const CERT_PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const CERT_PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;
const CERT_EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const CERT_SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;

export function hasForbiddenCertificatePII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return (
    CERT_AADHAAR_RE.test(str) ||
    CERT_PAN_RE.test(str) ||
    CERT_PHONE_RE.test(str) ||
    CERT_EMAIL_RE.test(str) ||
    CERT_SENSITIVE_RE.test(str)
  );
}

export function authorizeCertificateRuleAdmin(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_CERTIFICATE_ADMINS.includes(role)) {
    return { allowed: false, reason: 'insufficient_role' };
  }
  const actorJurisdiction = String(actor.jurisdiction || '').trim();
  if (
    actorJurisdiction &&
    actorJurisdiction !== '*' &&
    targetJurisdiction &&
    !String(targetJurisdiction).toLowerCase().includes(actorJurisdiction.toLowerCase())
  ) {
    return { allowed: false, reason: 'jurisdiction_mismatch' };
  }
  return { allowed: true };
}

export class CertificateReadinessService {
  constructor() {
    this.rules = { ...CERTIFICATE_RULES_CATALOG };
    this.auditLog = [];
  }

  getRuleWithConditionals(certificateType, jurisdictionId, circumstances = {}) {
    const key = `${certificateType}:${jurisdictionId}`;
    const baseRule = this.rules[key];
    if (!baseRule) {
      return {
        id: key,
        certificateType,
        jurisdictionId,
        isVerifiedRule: false,
        status: 'UNVERIFIED_RULE',
        name: `${certificateType} certificate (${jurisdictionId}) — Unverified`,
        sourceUrl: null,
        effectiveDate: null,
        lastVerifiedAt: null,
        eligibility: [],
        documents: [],
        message: 'Official jurisdiction-specific rules are not yet indexed for this certificate/state combination. Verify directly with your local Tehsil / e-District portal.'
      };
    }

    const extraDocs = (baseRule.conditionalRules || [])
      .filter((c) => Boolean(circumstances[c.condition]))
      .map((c) => `[Conditional: ${c.condition}] ${c.document}`);

    return {
      ...baseRule,
      documents: [...baseRule.documents, ...extraDocs]
    };
  }

  evaluateCertificateReadiness({ certificateType, jurisdictionId, circumstances = {}, answers = {} }) {
    const rule = this.getRuleWithConditionals(certificateType, jurisdictionId, circumstances);
    if (!rule.isVerifiedRule) {
      return {
        isVerifiedRule: false,
        rule,
        questionnaire: { isValid: false, questions: [] },
        evaluation: {
          status: 'UNVERIFIED_JURISDICTION_RULE',
          isReady: false,
          score: 0,
          disclaimer: rule.message
        }
      };
    }

    const questionnaire = buildReadinessQuestionnaire(rule);
    const evaluation = evaluateApplicationReadiness(rule, answers);

    return {
      isVerifiedRule: true,
      rule,
      questionnaire,
      evaluation
    };
  }

  upsertCertificateRule({
    certificateType,
    jurisdictionId,
    jurisdiction,
    name,
    sourceUrl,
    effectiveDate,
    eligibility = [],
    documents = [],
    conditionalRules = [],
    actor
  }) {
    const auth = authorizeCertificateRuleAdmin(actor, jurisdiction || jurisdictionId);
    if (!auth.allowed) {
      throw new Error(`Unauthorized rule update: ${auth.reason}`);
    }
    const safeUrl = safeHttpUrl(sourceUrl);
    if (!safeUrl) {
      throw new Error('Invalid sourceUrl: only http/https official URLs are permitted.');
    }
    if (hasForbiddenCertificatePII({ name, jurisdiction, eligibility, documents })) {
      throw new Error('Rejected: rule contains forbidden PII.');
    }
    const key = `${certificateType}:${jurisdictionId}`;
    const nowIso = new Date().toISOString();
    this.rules[key] = {
      id: key,
      certificateType,
      jurisdictionId,
      jurisdiction: jurisdiction || jurisdictionId,
      name: name || `${certificateType} certificate (${jurisdictionId})`,
      portalUrl: safeUrl,
      sourceUrl: safeUrl,
      effectiveDate: effectiveDate || nowIso.slice(0, 10),
      lastVerifiedAt: nowIso,
      isVerifiedRule: true,
      eligibility,
      documents,
      conditionalRules
    };

    this.auditLog.unshift({
      auditId: `crta_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'certificate_rule_updated',
      ruleId: key,
      jurisdiction: this.rules[key].jurisdiction,
      actorRole: actor.role,
      timestamp: nowIso
    });

    return { ...this.rules[key] };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const certificateReadinessService = new CertificateReadinessService();
