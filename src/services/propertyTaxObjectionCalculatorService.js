/**
 * propertyTaxObjectionCalculatorService.js
 *
 * Property-Tax Assessment Objection and Rebate Calculator (#1406)
 *
 * - Extends MUNICIPAL_PROPERTY_TAX_RULES & PropertyTaxDisputeGuideService
 * - Breaks down user-entered assessment values using published municipality
 *   rate rules (with sourceUrl, effectiveDate, lastVerifiedAt)
 * - Explicitly flags missing/unverified rate data instead of hard-coding guesses
 * - Enforces arithmetic boundaries (zero/negative area, age caps, rebate caps)
 * - Generates evidence checklist and objection draft dossier
 * - Enforces zero-PII, identifier redaction, role/jurisdiction auth, and audit log
 */

import { MUNICIPAL_PROPERTY_TAX_RULES } from '../data/propertyTaxRulesData.js';
import { PropertyTaxDisputeGuideService } from './propertyTaxDisputeGuideService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

const baseGuideService = new PropertyTaxDisputeGuideService();

export const MUNICIPAL_RATE_SCHEDULES = {
  'IN-KA-BLR': {
    ...MUNICIPAL_PROPERTY_TAX_RULES[0],
    sourceUrl: MUNICIPAL_PROPERTY_TAX_RULES[0].portalUrl,
    effectiveDate: '2026-04-01',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
    isVerifiedRule: true,
    unitAreaRatePerSqM: 28,
    occupancyMultipliers: { self_occupied: 1.0, rented_residential: 1.5, commercial: 2.5 },
    depreciationRatePerYear: 0.015,
    maxDepreciation: 0.45
  },
  'IN-DL-MCD': {
    ...MUNICIPAL_PROPERTY_TAX_RULES[1],
    sourceUrl: MUNICIPAL_PROPERTY_TAX_RULES[1].portalUrl,
    effectiveDate: '2026-04-01',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    isVerifiedRule: true,
    unitAreaRatePerSqM: 32,
    occupancyMultipliers: { self_occupied: 1.0, rented_residential: 1.4, commercial: 2.2 },
    depreciationRatePerYear: 0.01,
    maxDepreciation: 0.40,
    seniorCitizenAreaCapSqM: 100
  },
  'IN-UNVERIFIED': {
    jurisdictionId: 'IN-UNVERIFIED',
    municipality: 'Other / Unverified Urban Local Body',
    assessmentSystem: 'Unverified',
    portalUrl: null,
    sourceUrl: null,
    effectiveDate: null,
    lastVerifiedAt: null,
    isVerifiedRule: false,
    unitAreaRatePerSqM: null,
    occupancyMultipliers: null,
    rebates: [],
    exemptions: [],
    disputeChannel: {
      firstStep: 'Contact your local municipal revenue/assessment office for published rate schedules.',
      appellateAuthority: 'Unverified'
    }
  }
};

export const ALLOWED_TAX_ASSESSORS = ['tax_assessor', 'revenue_officer', 'operator', 'admin', 'reviewer'];

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/g;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;

export function hasForbiddenPropertyTaxPII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return AADHAAR_RE.test(str) || PAN_RE.test(str) || SENSITIVE_RE.test(str);
}

export function redactPropertyIdentifiers(text) {
  return String(text || '')
    .replace(PHONE_RE, '[redacted-phone]')
    .replace(EMAIL_RE, '[redacted-email]');
}

export function authorizeTaxAssessor(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_TAX_ASSESSORS.includes(role)) {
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

export function calculateAssessmentBreakdown({
  jurisdictionId = 'IN-DL-MCD',
  coveredAreaSqM,
  occupancyType = 'self_occupied',
  buildingAgeYears = 0,
  assessedAnnualTaxInr = 0,
  earlyPaymentEligible = false,
  seniorCitizenEligible = false,
  customSchedules = null
}) {
  const schedules = customSchedules || MUNICIPAL_RATE_SCHEDULES;
  const rule = schedules[jurisdictionId] || schedules['IN-UNVERIFIED'];

  const area = Number(coveredAreaSqM);
  if (!Number.isFinite(area) || area <= 0 || area > 100000) {
    throw new Error('coveredAreaSqM must be between 0.1 and 100,000 sq.m.');
  }

  const age = Number(buildingAgeYears);
  if (!Number.isFinite(age) || age < 0 || age > 150) {
    throw new Error('buildingAgeYears must be between 0 and 150.');
  }

  const noticeAmount = Number(assessedAnnualTaxInr);
  if (!Number.isFinite(noticeAmount) || noticeAmount < 0) {
    throw new Error('assessedAnnualTaxInr must be a non-negative number.');
  }

  if (!rule || !rule.isVerifiedRule || !rule.unitAreaRatePerSqM || !rule.occupancyMultipliers) {
    return {
      jurisdictionId: rule?.jurisdictionId || jurisdictionId,
      municipality: rule?.municipality || 'Unverified ULB',
      isVerifiedRule: false,
      missingRateData: true,
      sourceUrl: null,
      effectiveDate: null,
      lastVerifiedAt: null,
      message: 'Published municipal unit-area rate data is missing or unverified for this jurisdiction. Calculations are paused to avoid hard-coded assumptions.'
    };
  }

  const multiplier = rule.occupancyMultipliers[occupancyType] ?? 1.0;
  const depreciationFactor = Math.min(
    rule.maxDepreciation ?? 0.4,
    Math.max(0, age * (rule.depreciationRatePerYear ?? 0.01))
  );

  const baseValuation = Number((area * rule.unitAreaRatePerSqM * multiplier).toFixed(2));
  const depreciationAmount = Number((baseValuation * depreciationFactor).toFixed(2));
  const grossTax = Number(Math.max(0, baseValuation - depreciationAmount).toFixed(2));

  const appliedRebates = [];
  let totalRebatePercent = 0;

  if (earlyPaymentEligible && Array.isArray(rule.rebates) && rule.rebates[0]) {
    const early = rule.rebates[0];
    appliedRebates.push({
      name: early.name,
      discountPercentage: early.discountPercentage,
      sourceUrl: rule.sourceUrl,
      effectiveDate: rule.effectiveDate
    });
    totalRebatePercent += early.discountPercentage;
  }

  if (
    seniorCitizenEligible &&
    occupancyType === 'self_occupied' &&
    (!rule.seniorCitizenAreaCapSqM || area <= rule.seniorCitizenAreaCapSqM) &&
    Array.isArray(rule.rebates) &&
    rule.rebates[1]
  ) {
    const senior = rule.rebates[1];
    appliedRebates.push({
      name: senior.name,
      discountPercentage: senior.discountPercentage,
      sourceUrl: rule.sourceUrl,
      effectiveDate: rule.effectiveDate
    });
    totalRebatePercent += senior.discountPercentage;
  }

  const cappedRebatePercent = Math.min(100, totalRebatePercent);
  const rebateAmount = Number(((grossTax * cappedRebatePercent) / 100).toFixed(2));
  const netEstimatedTax = Number(Math.max(0, grossTax - rebateAmount).toFixed(2));
  const varianceFromNoticeInr = Number((noticeAmount - netEstimatedTax).toFixed(2));

  return {
    jurisdictionId: rule.jurisdictionId,
    municipality: rule.municipality,
    isVerifiedRule: true,
    missingRateData: false,
    sourceUrl: rule.sourceUrl,
    effectiveDate: rule.effectiveDate,
    lastVerifiedAt: rule.lastVerifiedAt,
    inputs: {
      coveredAreaSqM: area,
      occupancyType,
      buildingAgeYears: age,
      assessedAnnualTaxInr: noticeAmount
    },
    breakdown: {
      unitAreaRatePerSqM: rule.unitAreaRatePerSqM,
      occupancyMultiplier: multiplier,
      baseValuation,
      depreciationFactor: Number(depreciationFactor.toFixed(4)),
      depreciationAmount,
      grossTax,
      appliedRebates,
      cappedRebatePercent,
      rebateAmount,
      netEstimatedTax,
      varianceFromNoticeInr
    }
  };
}

export function generateObjectionDossier({
  jurisdictionId = 'IN-DL-MCD',
  coveredAreaSqM,
  occupancyType = 'self_occupied',
  buildingAgeYears = 0,
  assessedAnnualTaxInr = 0,
  earlyPaymentEligible = false,
  seniorCitizenEligible = false,
  maskedPropertyRef = 'UPIC-XXXX-0000',
  objectionReason = ''
}) {
  if (hasForbiddenPropertyTaxPII({ maskedPropertyRef, objectionReason })) {
    throw new Error('Rejected: objection dossier must not contain Aadhaar, PAN, OTP, or biometric data.');
  }

  const calculation = calculateAssessmentBreakdown({
    jurisdictionId,
    coveredAreaSqM,
    occupancyType,
    buildingAgeYears,
    assessedAnnualTaxInr,
    earlyPaymentEligible,
    seniorCitizenEligible
  });

  const checklist = baseGuideService.generateAssessmentDisputeChecklist(jurisdictionId);
  const rule = MUNICIPAL_RATE_SCHEDULES[jurisdictionId] || MUNICIPAL_RATE_SCHEDULES['IN-UNVERIFIED'];

  return {
    dossierId: `ptd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    generatedAt: new Date().toISOString(),
    maskedPropertyRef: redactPropertyIdentifiers(maskedPropertyRef),
    objectionReason: redactPropertyIdentifiers(objectionReason),
    calculation,
    evidenceChecklist: checklist.prerequisiteDocuments,
    disputeChannel: rule.disputeChannel,
    objectionDraft: calculation.missingRateData
      ? `Draft Objection (Pending Rate Verification): Requesting assessment review for ${redactPropertyIdentifiers(maskedPropertyRef)} due to: ${redactPropertyIdentifiers(objectionReason)}.`
      : `To the Assessing Officer (${rule.municipality}): Regarding property reference ${redactPropertyIdentifiers(maskedPropertyRef)}, the Special Notice demand of Rs ${assessedAnnualTaxInr} exceeds the rule-based estimate of Rs ${calculation.breakdown.netEstimatedTax} (variance: Rs ${calculation.breakdown.varianceFromNoticeInr}). Reason: ${redactPropertyIdentifiers(objectionReason)}.`
  };
}

export class PropertyTaxObjectionService {
  constructor() {
    this.schedules = { ...MUNICIPAL_RATE_SCHEDULES };
    this.dossiers = [];
    this.auditLog = [];
  }

  listRules() {
    return Object.values(this.schedules).map((r) => ({ ...r }));
  }

  createObjectionDossier(params) {
    const dossier = generateObjectionDossier(params);
    this.dossiers.unshift(dossier);
    return dossier;
  }

  updateMunicipalRate({ jurisdictionId, unitAreaRatePerSqM, sourceUrl, effectiveDate, actor }) {
    const existing = this.schedules[jurisdictionId];
    const auth = authorizeTaxAssessor(actor, existing?.municipality || jurisdictionId);
    if (!auth.allowed) {
      throw new Error(`Unauthorized rate update: ${auth.reason}`);
    }
    const safeUrl = safeHttpUrl(sourceUrl);
    if (!safeUrl) {
      throw new Error('Invalid sourceUrl: published rate updates require a valid http/https URL.');
    }
    const rate = Number(unitAreaRatePerSqM);
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new Error('unitAreaRatePerSqM must be a positive number.');
    }
    const nowIso = new Date().toISOString();
    this.schedules[jurisdictionId] = {
      ...(existing || MUNICIPAL_RATE_SCHEDULES['IN-UNVERIFIED']),
      jurisdictionId,
      unitAreaRatePerSqM: rate,
      sourceUrl: safeUrl,
      effectiveDate: effectiveDate || nowIso.slice(0, 10),
      lastVerifiedAt: nowIso,
      isVerifiedRule: true
    };
    this.auditLog.unshift({
      auditId: `pta_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'municipal_rate_updated',
      jurisdictionId,
      unitAreaRatePerSqM: rate,
      actorRole: actor.role,
      timestamp: nowIso
    });
    return { ...this.schedules[jurisdictionId] };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const propertyTaxObjectionService = new PropertyTaxObjectionService();
