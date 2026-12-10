/**
 * Connects the complaint triage workflow (#2752) to the existing grievance department
 * routing service (src/services/grievanceDepartmentRoutingService.js, #1445).
 *
 * No new classifier is added. When a deployment has not supplied a trained and
 * calibrated model for the core triage service, the core's `classify` hook is given
 * the routing service's existing phrase rules:
 *   - `routingEvidence` runs `classifyGrievanceDepartments` on redacted text and keeps
 *     the ranked departments, evidence phrases and the official rule's provenance.
 *   - `createKeywordClassifier` turns that into the `{ category, confidence, margin,
 *     runnerUp }` shape the core expects.
 *
 * The phrase scores are not calibrated probabilities. They are capped just below the
 * core's high-confidence threshold, so a phrase match alone can never reach the
 * "department intake" disposition: a person always confirms the suggestion. The phrase
 * lists are English only, so the classifier declares the Latin script only and the
 * core sends other scripts to language review.
 */
import { DEPARTMENT_CATALOG, classifyGrievanceDepartments, verifyDepartmentRuleProvenance } from './grievanceDepartmentRoutingService.js';
import { GRIEVANCE_CATEGORIES } from './grievanceClassificationService.js';
import { CATEGORIES, DEFAULT_POLICY } from './multilingualComplaintTriageService.js';
import { DEPARTMENT_ROUTING_CATEGORY } from '../data/complaintTriageAreas.js';

export const KEYWORD_CLASSIFIER = Object.freeze({
  id: 'grievance-department-routing-phrases',
  source: 'src/services/grievanceDepartmentRoutingService.js',
  scripts: Object.freeze(['latin']),
  calibrated: false,
});

/** Routing service category -> core triage category. Categories the core lacks become "other". */
const CATEGORY_BY_ROUTING = Object.freeze({
  [GRIEVANCE_CATEGORIES.ROADS_AND_INFRASTRUCTURE]: 'road_damage',
  [GRIEVANCE_CATEGORIES.MUNICIPAL_SANITATION]: 'sanitation_waste',
  [GRIEVANCE_CATEGORIES.WATER_AND_SEWERAGE]: 'water_supply',
  [GRIEVANCE_CATEGORIES.ELECTRICITY_AND_POWER]: 'other',
  [GRIEVANCE_CATEGORIES.PUBLIC_TRANSPORT]: 'other',
});

/** Phrases that pick a narrower core category than their routing category. */
const CATEGORY_BY_PHRASE = Object.freeze({
  'sewer overflow': 'drainage_flooding',
  manhole: 'drainage_flooding',
  'drainage blockage': 'drainage_flooding',
  streetlight: 'street_lighting',
});

export function triageCategoryFor(routingCategory, evidencePhrases = []) {
  for (const phrase of evidencePhrases) {
    if (CATEGORY_BY_PHRASE[phrase]) return CATEGORY_BY_PHRASE[phrase];
  }
  const mapped = CATEGORY_BY_ROUTING[routingCategory];
  return CATEGORIES.includes(mapped) ? mapped : 'other';
}

const CATALOG_BY_CATEGORY = new Map(DEPARTMENT_CATALOG.map((entry) => [entry.category, entry]));

/**
 * The official rule behind a routing category, checked with the routing service's own
 * provenance check. `appliesToArea` is true only when the area declares the rule's
 * jurisdiction; the synthetic demo areas declare none.
 */
export function ruleFor(routingCategory, area) {
  const entry = CATALOG_BY_CATEGORY.get(routingCategory);
  if (!entry) return null;
  const provenance = verifyDepartmentRuleProvenance(entry.officialRule);
  return {
    source: provenance.source,
    ruleJurisdiction: provenance.jurisdiction,
    lastVerifiedAt: provenance.lastVerifiedAt,
    status: provenance.status,
    appliesToArea: Boolean(area && area.routingJurisdiction && area.routingJurisdiction === provenance.jurisdiction),
    departmentName: entry.department,
  };
}

/** The routing rule for one of the placeholder department ids, or null. */
export function ruleForDepartment(departmentId, area) {
  const routingCategory = DEPARTMENT_ROUTING_CATEGORY[departmentId];
  return routingCategory ? ruleFor(routingCategory, area) : null;
}

/**
 * Ranked departments from the grievance routing service for already redacted text.
 * Never throws: a failure is reported as `{ available: false }`.
 */
export function routingEvidence(redactedText, area = null) {
  try {
    const result = classifyGrievanceDepartments({ description: redactedText, jurisdiction: (area && area.routingJurisdiction) || 'UNSPECIFIED' });
    const ranked = result.usedDeterministicFallback
      ? []
      : result.rankedDepartments.slice(0, 4).map((d) => ({
          routingCategory: d.category,
          category: triageCategoryFor(d.category, d.evidencePhrases),
          department: d.department,
          phraseScore: d.confidence,
          evidencePhrases: d.evidencePhrases.slice(0, 8),
          rule: ruleFor(d.category, area),
        }));
    return {
      available: true,
      source: KEYWORD_CLASSIFIER.source,
      matched: ranked.length > 0,
      multiDepartment: Boolean(result.isMultiDepartment),
      ranked,
    };
  } catch {
    return { available: false, source: KEYWORD_CLASSIFIER.source, matched: false, multiDepartment: false, ranked: [] };
  }
}

/**
 * A `classify` function for the core `triageComplaint`. No phrase match gives
 * category "other" with confidence 0, which the core sends to general triage.
 */
export function createKeywordClassifier({ policy = DEFAULT_POLICY } = {}) {
  const cap = Math.max(0, Math.round((policy.highConfidence - 0.01) * 1000) / 1000);
  return function classify(redactedText) {
    const evidence = routingEvidence(redactedText);
    if (!evidence.available) throw new Error('routing_unavailable');
    if (!evidence.matched) return { category: 'other', confidence: 0, margin: 0, runnerUp: null };
    const [top, second] = evidence.ranked;
    const first = Math.min(top.phraseScore, cap);
    const next = second ? Math.min(second.phraseScore, cap) : 0;
    return { category: top.category, confidence: first, margin: Math.max(0, first - next), runnerUp: second ? second.category : null };
  };
}
