/**
 * Issuers and document types for the document verification workflow (#2757).
 *
 * SYNTHETIC DATA. Every issuer below is a made-up demo office. None of them is a real
 * government office, and no real office has agreed to publish fingerprints in this log.
 * They exist so the workflow can be tried and tested end to end.
 *
 * A deployment replaces this list with its own registry (see
 * docs/document-verification-workflow.md, "Issuer and document-type configuration"):
 * either `createDocumentVerificationHandler({ issuers })` or the server-only
 * DOCUMENT_VERIFICATION_ISSUERS_JSON variable. `validateIssuerRegistry()` in
 * src/services/documentVerificationWorkflow.js refuses a non-synthetic issuer that does
 * not cite an official https .gov.in or .nic.in source with the date it was checked.
 *
 * Document type ids are the values written to the log (`docType`). Their labels live in
 * src/data/documentVerificationStrings.js so they can be translated.
 */

export const DOCUMENT_TYPE_IDS = Object.freeze([
  'birth_certificate',
  'death_certificate',
  'residence_certificate',
  'income_certificate',
  'caste_certificate',
  'trade_licence',
  'property_tax_receipt',
]);

export const DEMO_ISSUERS = Object.freeze([
  Object.freeze({
    id: 'demo-municipal-office-a',
    name: 'Demo Municipal Office A (synthetic)',
    synthetic: true,
    status: 'active',
    docTypes: Object.freeze(['birth_certificate', 'death_certificate', 'trade_licence', 'property_tax_receipt']),
    // A real registry entry carries the office's published channel and its source.
    conventionalChannel: null,
    source: null,
  }),
  Object.freeze({
    id: 'demo-revenue-office-b',
    name: 'Demo Revenue Office B (synthetic)',
    synthetic: true,
    status: 'active',
    docTypes: Object.freeze(['residence_certificate', 'income_certificate', 'caste_certificate']),
    conventionalChannel: null,
    source: null,
  }),
  Object.freeze({
    id: 'demo-closed-office-c',
    name: 'Demo Office C, suspended (synthetic)',
    synthetic: true,
    status: 'suspended',
    docTypes: Object.freeze(['residence_certificate']),
    conventionalChannel: null,
    source: null,
  }),
]);
