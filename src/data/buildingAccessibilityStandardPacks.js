/**
 * Jurisdiction standards packs for the public-building accessibility audit (#2751).
 *
 * This list is EMPTY on purpose. No reviewed, jurisdiction-specific pack is bundled yet.
 * The only pack the app knows without configuration is the core service's
 * SYNTHETIC-TEST-PACK, which is invented test data: it is offered in the browser demo and
 * in local development only, and the API refuses it in production and preview.
 *
 * To add a real pack (for example from India's "Harmonised Guidelines and Standards for
 * Universal Accessibility in India 2021", MoHUA), add an entry here or set
 * ACCESSIBILITY_AUDIT_STANDARDS_JSON on the server. Every entry is checked by
 * validatePackConfig() in src/services/buildingAccessibilityStandardsConfig.js:
 *
 *   {
 *     pack: {                       // the core pack format (registerStandard)
 *       id: 'IN-HG-2021-PUBLIC-BUILDINGS', version: '0.1.0', title: '...', effectiveFrom: 'YYYY-MM-DD',
 *       checks: [{ id, element, type: 'min'|'max'|'boolean', unit: 'cm'|'percent', value | expected,
 *                  impact, remediation, label,
 *                  citation: { sourceId, clause, page } }],   // required for every check
 *     },
 *     status: 'pending_review',     // or 'reviewed' once a qualified person has checked every value
 *     appliesTo: ['*'],             // or jurisdiction keys, for example ['demo-ward-a']
 *     jurisdictionLabel: 'India (national guidelines)',
 *     sources: [{ id, title, publisher, url: 'https://...', edition }],
 *     review: null,                 // 'reviewed' needs { reviewedOn, reviewerRef, reference }
 *   }
 *
 * Every number must be copied from the official document, with the clause and page in
 * `citation`. Do not copy values from summaries, other apps or the synthetic pack.
 */
export const CONFIGURED_STANDARD_PACKS = Object.freeze([]);
