/**
 * src/services/evidenceCustodyLedgerExtension.js
 *
 * Civic Evidence Bundle Integrity and Chain-of-Custody Ledger (#1425).
 *
 * Extends `verifiableEvidenceBundleContract.js` and `verifiableEvidenceBundleService.js`
 * without replacing them. Provides:
 *   1. Append-only, hash-chained Chain-of-Custody Ledger per bundle.
 *   2. Original preservation guarantees (original entryHash & attachment sha256
 *      are never overwritten when transformations or redactions occur).
 *   3. Transformation recording (CAPTURED, IMPORTED, ANNOTATED, REDACTED,
 *      TRANSFORMED, EXPORTED, VERIFIED).
 *   4. Selective redaction with PII screening & redacted artifact hashing.
 *   5. Custody chain verification (detects broken links, tampered events, or
 *      mismatched original hashes).
 *   6. Import/export hash + custody verification with statutory disclaimer
 *      explicitly avoiding authenticity claims.
 *
 * Governance additions (#2766), all recorded as events in the same hash-chained ledger:
 *   7. Versioned consent records per purpose, with withdrawal history.
 *   8. Human review decisions, supervisor overrides, appeals and appeal outcomes.
 *   9. Corrections that append a new entry and supersede the old one without changing it.
 *  10. Optional ECDSA signatures with a trusted signer registry, key rotation and revocation.
 *  11. Auditable deletion (attachment bytes, redacted views, whole bundle with a tombstone),
 *      retention evaluation and role permissions.
 *  12. Reliability: idempotency keys, a read-back check after every write, storage status,
 *      ledger backup and verified restore, server verification with retry and on-device
 *      fallback, and manual (paper) custody transcription.
 */

import {
  GENESIS_PREV_HASH,
  STATUTORY_EVIDENCE_DISCLAIMER,
  IDENTITY_AND_AUTHENTICITY_NOTICE,
  CUSTODY_SIGNATURE_ALGORITHM,
  canonicalizeJson,
  computeSha256Hex,
  signCustodyDigest,
  verifyCustodyDigestSignature,
  verifyBundleIntegrity,
} from '../data/verifiableEvidenceBundleContract.js';
import {
  getBundleById,
  saveBundle,
  safeGetItem,
  safeSetItem,
  deleteBundle,
  deleteAttachmentFile,
  getAttachmentFile,
} from './verifiableEvidenceBundleStorage.js';
import {
  importBundleArchive,
  exportBundleAsJson,
  addEvidenceEntry,
  getBundle,
} from './verifiableEvidenceBundleService.js';
import { inspectStringForPII } from './piiLeakageGuardService.js';
import { withCsrfHeaders } from '../utils/csrf.js';

// ---------------------------------------------------------------------------
// CONSTANTS
// ---------------------------------------------------------------------------

export const CUSTODY_LEDGER_STORAGE_KEY = 'civic_evidence_custody_ledgers_v1';
export const CUSTODY_SCHEMA_VERSION = '1.0.0';

export const CUSTODY_EVENT_TYPES = Object.freeze({
  CAPTURED: 'CAPTURED',
  IMPORTED: 'IMPORTED',
  ANNOTATED: 'ANNOTATED',
  REDACTED: 'REDACTED',
  TRANSFORMED: 'TRANSFORMED',
  EXPORTED: 'EXPORTED',
  VERIFIED: 'VERIFIED',
  // Governance events (#2766). Their details live in `metadata.governance`.
  CONSENT_GRANTED: 'CONSENT_GRANTED',
  CONSENT_WITHDRAWN: 'CONSENT_WITHDRAWN',
  REVIEW_DECISION: 'REVIEW_DECISION',
  REVIEW_OVERRIDE: 'REVIEW_OVERRIDE',
  APPEAL_FILED: 'APPEAL_FILED',
  APPEAL_DECISION: 'APPEAL_DECISION',
  SUPERSEDED: 'SUPERSEDED',
  DELETED: 'DELETED',
});

export const CUSTODY_STATUS = Object.freeze({
  VERIFIED: 'CUSTODY_VERIFIED',
  TAMPERED: 'CUSTODY_TAMPERED',
  BROKEN_CHAIN: 'CUSTODY_BROKEN_CHAIN',
  UNINITIALIZED: 'CUSTODY_UNINITIALIZED',
});

// ---------------------------------------------------------------------------
// PII GUARD FOR CUSTODY LOGS & ANNOTATIONS
// ---------------------------------------------------------------------------

const AADHAAR_REGEX = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const PAN_REGEX = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const PHONE_REGEX = /(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/;

/**
 * Checks a string or object for forbidden PII (Aadhaar, PAN, phone, etc.).
 * Returns array of detected field categories or null if clean.
 */
export function detectForbiddenPII(input) {
  // SHA-256 hex digests are not personal data, but about 3% of them contain a 10-digit run
  // that the phone pattern matches. Mask them so hashes in events never cause a false rejection (#2766).
  const str = (typeof input === 'string' ? input : JSON.stringify(input || {})).replace(
    /\b[a-fA-F0-9]{64}\b/g,
    '[sha256]'
  );
  try {
    const res = inspectStringForPII(str);
    if (res && res.hasPII) {
      return res.detectedFields || ['pii'];
    }
  } catch {
    // Fallback to regex checks
  }
  const found = [];
  if (AADHAAR_REGEX.test(str)) found.push('aadhaar');
  if (PAN_REGEX.test(str)) found.push('pan');
  if (PHONE_REGEX.test(str)) found.push('phone');
  return found.length > 0 ? found : null;
}

/**
 * Redacts common PII patterns from a string, returning { redactedText, patternsRedacted }.
 */
export function redactPIIPatterns(text = '') {
  if (typeof text !== 'string') return { redactedText: '', patternsRedacted: [] };
  const patternsRedacted = [];
  let out = text;
  if (AADHAAR_REGEX.test(out)) {
    out = out.replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[REDACTED:AADHAAR]');
    patternsRedacted.push('aadhaar');
  }
  if (PAN_REGEX.test(out)) {
    out = out.replace(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/gi, '[REDACTED:PAN]');
    patternsRedacted.push('pan');
  }
  if (PHONE_REGEX.test(out)) {
    out = out.replace(/(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, '[REDACTED:PHONE]');
    patternsRedacted.push('phone');
  }
  return { redactedText: out, patternsRedacted };
}

// ---------------------------------------------------------------------------
// STORAGE HELPERS (PER-BUNDLE CUSTODY LEDGER)
// ---------------------------------------------------------------------------

function readAllLedgers(customStorage = null) {
  const raw = safeGetItem(CUSTODY_LEDGER_STORAGE_KEY, customStorage);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllLedgers(ledgers, customStorage = null) {
  return safeSetItem(CUSTODY_LEDGER_STORAGE_KEY, JSON.stringify(ledgers), customStorage);
}

export function getCustodyLedger(bundleId, customStorage = null) {
  if (!bundleId) return [];
  const all = readAllLedgers(customStorage);
  return Array.isArray(all[bundleId]) ? all[bundleId] : [];
}

export function clearCustodyLedgers(customStorage = null) {
  return writeAllLedgers({}, customStorage);
}

// ---------------------------------------------------------------------------
// CRYPTOGRAPHIC CUSTODY EVENT HASHING
// ---------------------------------------------------------------------------

export async function computeCustodyEventHash(eventWithoutHash) {
  const rest = { ...(eventWithoutHash || {}) };
  delete rest.custodyEventHash;
  // A signature signs this hash, so it cannot be part of it (#2766). Events without a
  // signature hash exactly as before.
  delete rest.signature;
  return computeSha256Hex(canonicalizeJson(rest));
}

/** Thrown when a custody event could not be stored durably (#2766). */
export class CustodyPersistenceError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CustodyPersistenceError';
    this.code = 'CUSTODY_NOT_PERSISTED';
  }
}

/** Thrown when a governance action breaks a consent, review, correction or deletion rule (#2766). */
export class CustodyGovernanceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CustodyGovernanceError';
    this.code = code;
  }
}

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

function findEventByIdempotencyKey(ledger, idempotencyKey) {
  if (!idempotencyKey) return null;
  return (ledger || []).find((ev) => ev && ev.idempotencyKey === idempotencyKey) || null;
}

function assertIdempotentReplay(existing, { eventType, entryId }) {
  if (existing.eventType !== eventType || (existing.entryId || null) !== (entryId || null)) {
    throw new CustodyGovernanceError(
      'IDEMPOTENCY_KEY_REUSED',
      `Idempotency key already used for a different custody event (#${existing.sequence} ${existing.eventType}).`
    );
  }
  return existing;
}

/**
 * Appends a tamper-evident custody event to a bundle's Chain-of-Custody Ledger.
 * Rejects forbidden PII in rationale/notes so custody logs remain privacy-safe.
 *
 * Optional (#2766):
 * - `idempotencyKey`: a retry with the same key returns the stored event instead of appending twice.
 * - `signer` ({ keyId, keyVersion, privateKey }): signs the event hash; see verifyCustodyLedgerSignatures().
 * After writing, the ledger is read back; if the event is not there (storage full, blocked, or
 * overwritten by another tab) a CustodyPersistenceError is thrown instead of losing it silently.
 */
export async function recordCustodyEvent({
  bundleId,
  entryId = null,
  eventType,
  actorId = 'anonymous_local',
  rationale = '',
  originalHash = null,
  resultingHash = null,
  redactedFields = [],
  metadata = {},
  customStorage = null,
  idempotencyKey = null,
  signer = null,
}) {
  if (!bundleId) throw new Error('bundleId is required to record a custody event.');
  if (!Object.values(CUSTODY_EVENT_TYPES).includes(eventType)) {
    throw new Error(`Invalid custody eventType: ${eventType}`);
  }
  if (idempotencyKey !== null && !IDEMPOTENCY_KEY_PATTERN.test(String(idempotencyKey))) {
    throw new Error('idempotencyKey must be 8-128 characters of letters, digits, ".", "_", ":" or "-".');
  }

  const piiFound = detectForbiddenPII({ rationale, metadata });
  if (piiFound) {
    throw new Error(
      `Custody log rejected: forbidden personal data detected (${piiFound.join(', ')}). Logs must exclude PII.`
    );
  }

  // Hashing and signing are async. Another call in this tab may append in the meantime, so the
  // ledger is read again right before the (synchronous) write and the event is rebuilt if the
  // head moved. Without this, two quick calls could both take the same sequence and one would be lost.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const all = readAllLedgers(customStorage);
    const existing = Array.isArray(all[bundleId]) ? [...all[bundleId]] : [];
    const replay = findEventByIdempotencyKey(existing, idempotencyKey);
    if (replay) return assertIdempotentReplay(replay, { eventType, entryId });
    const sequence = existing.length + 1;
    const prevCustodyHash = existing.length > 0 ? existing[existing.length - 1].custodyEventHash : GENESIS_PREV_HASH;

    const candidate = {
      schemaVersion: CUSTODY_SCHEMA_VERSION,
      sequence,
      custodyEventId: `CUS-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      bundleId,
      entryId,
      eventType,
      actorId: actorId || 'anonymous_local',
      timestamp: new Date().toISOString(),
      rationale: String(rationale || '').trim().slice(0, 500),
      originalHash,
      resultingHash,
      redactedFields: Array.isArray(redactedFields) ? [...redactedFields] : [],
      metadata: metadata && typeof metadata === 'object' ? metadata : {},
      prevCustodyHash,
      // Only present when given, so events without a key hash exactly as before (#2766).
      idempotencyKey: idempotencyKey || undefined,
    };

    const custodyEventHash = await computeCustodyEventHash(candidate);
    const finalEvent = JSON.parse(JSON.stringify({ ...candidate, custodyEventHash }));
    if (signer) {
      finalEvent.signature = await buildCustodyEventSignature(custodyEventHash, signer);
    }

    const fresh = readAllLedgers(customStorage);
    const freshLedger = Array.isArray(fresh[bundleId]) ? [...fresh[bundleId]] : [];
    const freshHead = freshLedger.length > 0 ? freshLedger[freshLedger.length - 1].custodyEventHash : GENESIS_PREV_HASH;
    if (freshLedger.length !== existing.length || freshHead !== prevCustodyHash) continue;

    freshLedger.push(finalEvent);
    fresh[bundleId] = freshLedger;
    writeAllLedgers(fresh, customStorage);

    // Read-back check (#2766): safeSetItem falls back to memory when storage throws, and the
    // next read would then return the old ledger. Fail loudly instead of dropping the event.
    const persisted = getCustodyLedger(bundleId, customStorage);
    const head = persisted[persisted.length - 1];
    if (!head || head.custodyEventHash !== custodyEventHash || persisted.length !== sequence) {
      throw new CustodyPersistenceError(
        `Custody event #${sequence} (${eventType}) could not be saved. Browser storage may be full or blocked; download a custody backup before continuing.`
      );
    }
    return finalEvent;
  }
  throw new CustodyPersistenceError('The custody ledger kept changing while this event was being saved. Try again.');
}

// ---------------------------------------------------------------------------
// SELECTIVE REDACTION (PRESERVES ORIGINAL HASH)
// ---------------------------------------------------------------------------

/**
 * Applies selective redaction to a bundle entry's derived presentation view
 * while preserving the original entryHash and attachment sha256 in the
 * manifest and recording a REDACTED transformation in the custody ledger.
 *
 * @param {Object} opts
 * @returns {Promise<{ bundle: Object, custodyEvent: Object, redactedEntryView: Object }>}
 */
export async function applySelectiveRedaction({
  bundleId,
  entryId,
  redactFields = [],
  redactionReason = 'Privacy redaction prior to external sharing',
  actorId = 'anonymous_local',
  customStorage = null,
}) {
  if (!bundleId || !entryId) {
    throw new Error('bundleId and entryId are required for selective redaction.');
  }
  if (!Array.isArray(redactFields) || redactFields.length === 0) {
    throw new Error('At least one field must be selected for redaction.');
  }

  const bundle = getBundleById(bundleId, actorId, customStorage);
  if (!bundle) {
    throw new Error(`Bundle "${bundleId}" not found for user.`);
  }

  const entries = Array.isArray(bundle.entries) ? bundle.entries : [];
  const entry = entries.find((e) => e.entryId === entryId);
  if (!entry) {
    throw new Error(`Evidence entry "${entryId}" not found in bundle "${bundleId}".`);
  }

  const allowedFields = new Set(['userAnnotation', 'title', 'pii_auto', 'metadata']);
  const normalizedFields = redactFields.filter((f) => allowedFields.has(f));
  if (normalizedFields.length === 0) {
    throw new Error(`Unsupported redaction fields. Allowed: ${[...allowedFields].join(', ')}`);
  }

  // Build derived redacted view WITHOUT mutating entry.entryHash or entry.attachment.sha256
  const redactedView = {
    entryId: entry.entryId,
    originalEntryHash: entry.entryHash,
    originalAttachmentSha256: entry.attachment?.sha256 || null,
    title: normalizedFields.includes('title') ? '[REDACTED:TITLE]' : entry.title,
    userAnnotation: normalizedFields.includes('userAnnotation')
      ? '[REDACTED:ANNOTATION]'
      : normalizedFields.includes('pii_auto')
        ? redactPIIPatterns(entry.userAnnotation || '').redactedText
        : entry.userAnnotation,
    metadata: normalizedFields.includes('metadata') ? { redacted: true } : entry.metadata,
    redactedFields: normalizedFields,
    redactedAt: new Date().toISOString(),
  };

  const redactedDigest = await computeSha256Hex(canonicalizeJson(redactedView));
  redactedView.redactedContentHash = redactedDigest;

  const custodyEvent = await recordCustodyEvent({
    bundleId,
    entryId,
    eventType: CUSTODY_EVENT_TYPES.REDACTED,
    actorId,
    rationale: redactionReason,
    originalHash: entry.entryHash,
    resultingHash: redactedDigest,
    redactedFields: normalizedFields,
    metadata: {
      originalAttachmentSha256: entry.attachment?.sha256 || null,
      originalPreserved: true,
    },
    customStorage,
  });

  // Store derived redaction map on bundle without altering original entries[]
  const updatedBundle = {
    ...bundle,
    redactedViews: {
      ...(bundle.redactedViews || {}),
      [entryId]: redactedView,
    },
    updatedAt: new Date().toISOString(),
  };
  const saved = saveBundle(updatedBundle, actorId, customStorage);

  return { bundle: saved, custodyEvent, redactedEntryView: redactedView };
}

// ---------------------------------------------------------------------------
// CUSTODY LEDGER VERIFICATION
// ---------------------------------------------------------------------------

/**
 * Verifies the cryptographic integrity of a bundle's Chain-of-Custody Ledger
 * and cross-checks that preserved original hashes match the bundle's entries.
 *
 * Optional (#2766), reported in extra fields and never changing `isValid` or `status`:
 * - `options.includeGovernance`: adds `governance` (consent, review, correction and deletion rules).
 * - `options.trustedSigners`: a registry from createTrustedSignerRegistry(); adds `signatureVerification`.
 */
export async function verifyCustodyLedger(bundle, ledger = [], options = {}) {
  const errors = [];
  const warnings = [];
  const extras = async (events) => {
    const out = { identityNotice: IDENTITY_AND_AUTHENTICITY_NOTICE };
    if (options?.includeGovernance) out.governance = verifyCustodyGovernance(bundle, events);
    if (options?.trustedSigners) {
      out.signatureVerification = await verifyCustodyLedgerSignatures(events, options.trustedSigners);
    }
    return out;
  };

  if (!Array.isArray(ledger) || ledger.length === 0) {
    return {
      isValid: true,
      status: CUSTODY_STATUS.UNINITIALIZED,
      eventCount: 0,
      errors,
      warnings: ['No custody events recorded yet for this bundle.'],
      verifiedAt: new Date().toISOString(),
      disclaimer: STATUTORY_EVIDENCE_DISCLAIMER,
      ...(await extras([])),
    };
  }

  const entryHashMap = new Map();
  if (bundle && Array.isArray(bundle.entries)) {
    for (const e of bundle.entries) {
      entryHashMap.set(e.entryId, e.entryHash);
    }
  }

  let expectedPrev = GENESIS_PREV_HASH;
  let status = CUSTODY_STATUS.VERIFIED;

  for (let i = 0; i < ledger.length; i += 1) {
    const ev = ledger[i];

    if (ev.sequence !== i + 1) {
      errors.push(`Custody event #${i + 1} has out-of-order sequence ${ev.sequence}.`);
      status = CUSTODY_STATUS.BROKEN_CHAIN;
    }

    if (ev.prevCustodyHash !== expectedPrev) {
      errors.push(`Custody chain broken at event #${ev.sequence} (${ev.custodyEventId}).`);
      status = CUSTODY_STATUS.BROKEN_CHAIN;
    }

    const recomputed = await computeCustodyEventHash(ev);
    if (recomputed !== ev.custodyEventHash) {
      errors.push(`Custody event #${ev.sequence} (${ev.custodyEventId}) hash mismatch — possible tampering.`);
      status = CUSTODY_STATUS.TAMPERED;
    }

    if (ev.entryId && ev.originalHash && entryHashMap.has(ev.entryId)) {
      const manifestHash = entryHashMap.get(ev.entryId);
      if (ev.originalHash !== manifestHash) {
        errors.push(
          `Original hash mismatch for entry ${ev.entryId} at custody event #${ev.sequence}.`
        );
        status = CUSTODY_STATUS.TAMPERED;
      }
    }

    expectedPrev = ev.custodyEventHash;
  }

  return {
    isValid: errors.length === 0,
    status: errors.length === 0 ? CUSTODY_STATUS.VERIFIED : status,
    eventCount: ledger.length,
    latestCustodyHash: expectedPrev,
    errors,
    warnings,
    verifiedAt: new Date().toISOString(),
    disclaimer: STATUTORY_EVIDENCE_DISCLAIMER,
    ...(await extras(ledger)),
  };
}

// ---------------------------------------------------------------------------
// EXPORT & IMPORT WITH CUSTODY VERIFICATION
// ---------------------------------------------------------------------------

/**
 * Exports a bundle with its full Chain-of-Custody Ledger and records an EXPORTED
 * custody event. Includes statutory disclaimer avoiding authenticity claims.
 */
export async function exportBundleWithCustody(
  bundleId,
  actorId = 'anonymous_local',
  includeFiles = true,
  customStorage = null,
  exportOptions = {}
) {
  const baseExport = exportBundleAsJson(bundleId, actorId, includeFiles);
  const bundle = baseExport.manifest;

  // Optional purpose binding (#2766): exportBundleForPurpose() passes the consent it relied on.
  const purposeMetadata = exportOptions?.purpose
    ? {
        purpose: exportOptions.purpose,
        consentId: exportOptions.consentId || null,
        consentVersion: exportOptions.consentVersion || null,
      }
    : {};

  await recordCustodyEvent({
    bundleId,
    eventType: CUSTODY_EVENT_TYPES.EXPORTED,
    actorId,
    rationale: includeFiles ? 'Exported portable JSON archive with attachments' : 'Exported manifest-only JSON archive',
    originalHash: bundle.chainState?.manifestSeal || null,
    resultingHash: bundle.chainState?.rootHash || null,
    metadata: { includeFiles, ...purposeMetadata },
    customStorage,
    idempotencyKey: exportOptions?.idempotencyKey || null,
  });

  const ledger = getCustodyLedger(bundleId, customStorage);
  const custodyVerification = await verifyCustodyLedger(bundle, ledger);

  const parsedBase = JSON.parse(baseExport.jsonString);
  const enrichedPayload = {
    ...parsedBase,
    custodySchemaVersion: CUSTODY_SCHEMA_VERSION,
    custodyLedger: ledger,
    custodyVerification,
    authenticityNotice:
      'Mathematical integrity and chain-of-custody logs verify data continuity only; they do NOT certify factual truth or sovereign legal authenticity.',
    identityNotice: IDENTITY_AND_AUTHENTICITY_NOTICE,
    ...(exportOptions?.purpose ? { exportPurpose: purposeMetadata } : {}),
  };

  return {
    manifest: bundle,
    custodyLedger: ledger,
    custodyVerification,
    jsonString: JSON.stringify(enrichedPayload, null, 2),
    fileName: baseExport.fileName.replace('.json', '-custody.json'),
  };
}

/**
 * Imports a JSON bundle archive, verifies both manifest/attachment hashes AND
 * the enclosed custodyLedger (if present), and records an IMPORTED event.
 *
 * The enclosed ledger replaces the one on this device. With `options.rejectLedgerConflicts`
 * (#2766) the import is refused when that would drop local events: the local ledger is newer
 * than the archive, or the two have forked. The result always carries `ledgerComparison`.
 */
export async function importBundleWithCustodyVerification(
  jsonString,
  actorId = 'anonymous_local',
  customStorage = null,
  options = {}
) {
  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err) {
    return {
      success: false,
      bundle: null,
      verification: { isValid: false, status: 'INVALID_JSON', errors: [err.message] },
      custodyVerification: null,
    };
  }

  const manifest = parsed.manifest || parsed;
  const enclosedCustody = Array.isArray(parsed.custodyLedger) ? parsed.custodyLedger : [];

  // Verify custody chain BEFORE saving if enclosed
  if (enclosedCustody.length > 0) {
    const custodyCheck = await verifyCustodyLedger(manifest, enclosedCustody);
    if (!custodyCheck.isValid) {
      return {
        success: false,
        bundle: null,
        verification: await verifyBundleIntegrity(manifest, {}),
        custodyVerification: custodyCheck,
      };
    }
  }

  const ledgerComparison = enclosedCustody.length > 0
    ? compareCustodyLedgers(getCustodyLedger(manifest?.bundleId, customStorage), enclosedCustody)
    : null;
  if (
    options?.rejectLedgerConflicts &&
    ledgerComparison &&
    [LEDGER_RELATIONS.FORKED, LEDGER_RELATIONS.LOCAL_IS_NEWER].includes(ledgerComparison.relation)
  ) {
    return {
      success: false,
      reason: 'LEDGER_CONFLICT',
      bundle: null,
      verification: await verifyBundleIntegrity(manifest, {}),
      custodyVerification: null,
      ledgerComparison,
    };
  }

  const baseImport = await importBundleArchive(jsonString, actorId);
  if (!baseImport.success) {
    return { ...baseImport, custodyVerification: null };
  }

  // Persist enclosed custody ledger if present, then append IMPORTED event
  if (enclosedCustody.length > 0) {
    const all = readAllLedgers(customStorage);
    all[baseImport.bundle.bundleId] = enclosedCustody;
    writeAllLedgers(all, customStorage);
  }

  await recordCustodyEvent({
    bundleId: baseImport.bundle.bundleId,
    eventType: CUSTODY_EVENT_TYPES.IMPORTED,
    actorId,
    rationale: 'Imported and hash-verified external evidence bundle archive',
    originalHash: baseImport.bundle.chainState?.manifestSeal || null,
    resultingHash: baseImport.bundle.chainState?.rootHash || null,
    customStorage,
  });

  const updatedLedger = getCustodyLedger(baseImport.bundle.bundleId, customStorage);
  const custodyVerification = await verifyCustodyLedger(baseImport.bundle, updatedLedger);

  return {
    success: true,
    bundle: baseImport.bundle,
    verification: baseImport.verification,
    custodyVerification,
    custodyLedger: updatedLedger,
    ledgerComparison,
  };
}

// ===========================================================================
// GOVERNANCE (#2766): consent, human review, appeals, corrections, deletion
// ===========================================================================
// Every action below is one more event in the same hash-chained custody ledger, with its details
// under `metadata.governance`. There is no second ledger. The rules are written once
// (checkGovernanceEvent) and used twice: before an event is recorded, and when any ledger is
// verified (verifyCustodyGovernance), so a ledger edited by hand or by another tool is checked too.

export const GOVERNANCE_SCHEMA_VERSION = '1.0.0';

/** Version of the consent wording shown in the workspace. Bump it when that wording changes. */
export const CONSENT_POLICY_VERSION = '2026-12-v1';

export const CONSENT_PURPOSES = Object.freeze({
  REVIEWER_VERIFICATION: 'REVIEWER_VERIFICATION',
  AUTHORITY_SUBMISSION: 'AUTHORITY_SUBMISSION',
  LEGAL_AID_SUPPORT: 'LEGAL_AID_SUPPORT',
});

export const CONSENT_PURPOSE_LABELS = Object.freeze({
  REVIEWER_VERIFICATION: 'Review by a civic reviewer',
  AUTHORITY_SUBMISSION: 'Submission to a grievance authority',
  LEGAL_AID_SUPPORT: 'Help from a legal aid clinic',
});

/** What a consent covers. The manifest and custody ledger are always needed to verify a bundle. */
export const CONSENT_SCOPES = Object.freeze({
  MANIFEST_AND_CUSTODY: 'MANIFEST_AND_CUSTODY',
  ATTACHMENT_FILES: 'ATTACHMENT_FILES',
});

export const CONSENT_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  WITHDRAWN: 'WITHDRAWN',
  SUPERSEDED: 'SUPERSEDED',
  EXPIRED: 'EXPIRED',
});

export const CUSTODY_ROLES = Object.freeze({
  OWNER: 'OWNER',
  REVIEWER: 'REVIEWER',
  SUPERVISOR: 'SUPERVISOR',
  APPEAL_OFFICER: 'APPEAL_OFFICER',
  AUDITOR: 'AUDITOR',
});

const T = CUSTODY_EVENT_TYPES;

/** Which role may record which governance event. Auditors only read and verify. */
export const CUSTODY_ROLE_PERMISSIONS = Object.freeze({
  OWNER: Object.freeze([T.CONSENT_GRANTED, T.CONSENT_WITHDRAWN, T.APPEAL_FILED, T.SUPERSEDED, T.DELETED]),
  REVIEWER: Object.freeze([T.REVIEW_DECISION]),
  SUPERVISOR: Object.freeze([T.REVIEW_DECISION, T.REVIEW_OVERRIDE]),
  APPEAL_OFFICER: Object.freeze([T.APPEAL_DECISION]),
  AUDITOR: Object.freeze([]),
});

export const GOVERNANCE_EVENT_TYPES = Object.freeze([
  T.CONSENT_GRANTED,
  T.CONSENT_WITHDRAWN,
  T.REVIEW_DECISION,
  T.REVIEW_OVERRIDE,
  T.APPEAL_FILED,
  T.APPEAL_DECISION,
  T.SUPERSEDED,
  T.DELETED,
]);

const HUMAN_DECISION_EVENT_TYPES = new Set([T.REVIEW_DECISION, T.REVIEW_OVERRIDE, T.APPEAL_DECISION]);

export const REVIEW_DECISIONS = Object.freeze({
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CORRECTION_REQUESTED: 'CORRECTION_REQUESTED',
});

export const REVIEW_STATUS = Object.freeze({ UNREVIEWED: 'UNREVIEWED', ...REVIEW_DECISIONS });

export const APPEAL_OUTCOMES = Object.freeze({
  DECISION_REVERSED: 'DECISION_REVERSED',
  DECISION_CONFIRMED: 'DECISION_CONFIRMED',
});

export const DELETABLE_ARTIFACTS = Object.freeze({
  ATTACHMENT_FILE: 'ATTACHMENT_FILE',
  REDACTED_VIEW: 'REDACTED_VIEW',
});

/** Ids that can never stand for the person who took a review or appeal decision. */
export const RESERVED_ACTOR_IDS = Object.freeze(['anonymous_local', 'system', 'automated', 'auto', 'bot', 'unknown']);

const ACTOR_ID_PATTERN = /^[A-Za-z0-9._:-]{2,80}$/;
const MIN_REASON_LENGTH = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export function canRolePerform(role, eventType) {
  return Boolean(CUSTODY_ROLE_PERMISSIONS[role]?.includes(eventType));
}

function makeGovernanceId(prefix) {
  const bytes = new Uint8Array(4);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  const random = Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('');
  // Base 36 keeps long digit runs out of ids, so the phone/Aadhaar guard never trips on them.
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

function normalizeActorId(actorId, label = 'actorId') {
  const id = String(actorId ?? '').trim();
  if (!ACTOR_ID_PATTERN.test(id)) {
    throw new CustodyGovernanceError(
      'INVALID_ACTOR',
      `${label} must be 2-80 letters, digits, ".", "_", ":" or "-": a pseudonymous id, not a name, phone number or e-mail address.`
    );
  }
  return id;
}

function isReservedActor(actorId) {
  return RESERVED_ACTOR_IDS.includes(String(actorId || '').toLowerCase());
}

function governanceOf(ev) {
  const g = ev?.metadata?.governance;
  return g && typeof g === 'object' ? g : null;
}

function hasReason(ev) {
  return String(ev?.rationale || '').trim().length >= MIN_REASON_LENGTH;
}

function isValidIso(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isValidConsentScope(scope) {
  const known = Object.values(CONSENT_SCOPES);
  return (
    Array.isArray(scope) &&
    scope.includes(CONSENT_SCOPES.MANIFEST_AND_CUSTODY) &&
    scope.every((s) => known.includes(s)) &&
    new Set(scope).size === scope.length
  );
}

function findEntryOrThrow(bundle, entryId) {
  const entry = (bundle?.entries || []).find((e) => e.entryId === entryId);
  if (!entry) {
    throw new CustodyGovernanceError('ENTRY_NOT_FOUND', `Evidence entry "${entryId}" is not in bundle "${bundle?.bundleId}".`);
  }
  return entry;
}

function loadBundleForGovernance(bundleId, scopeUserId, customStorage) {
  const bundle = getBundleById(bundleId, scopeUserId, customStorage);
  if (!bundle) {
    throw new CustodyGovernanceError('BUNDLE_NOT_FOUND', `Bundle "${bundleId}" is not stored for this user on this device.`);
  }
  return bundle;
}

function assertNoPII(text, label) {
  const found = detectForbiddenPII(String(text || ''));
  if (found) {
    throw new CustodyGovernanceError(
      'PERSONAL_DATA_REJECTED',
      `${label} contains personal data (${found.join(', ')}). Leave out Aadhaar, PAN and phone numbers.`
    );
  }
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------------------------------------------------------------------------
// GOVERNANCE STATE (replayed from the ledger, never stored separately)
// ---------------------------------------------------------------------------

function emptyGovernanceState() {
  return {
    consents: new Map(),
    grantsByPurpose: new Map(),
    activeConsentByPurpose: new Map(),
    decisionByEntry: new Map(),
    decisionEvents: new Map(),
    historyByEntry: new Map(),
    appeals: new Map(),
    pendingAppealByEntry: new Map(),
    appealedDecisionHashes: new Set(),
    supersededBy: new Map(),
    supersedes: new Map(),
    supersessions: [],
    bundleOwners: new Set(),
    entryOwners: new Map(),
    deletions: [],
    manualEvents: [],
    unsignedDecisionCount: 0,
  };
}

function addOwner(state, entryId, actorId) {
  if (!actorId) return;
  if (!entryId) {
    state.bundleOwners.add(actorId);
    return;
  }
  if (!state.entryOwners.has(entryId)) state.entryOwners.set(entryId, new Set());
  state.entryOwners.get(entryId).add(actorId);
}

/** The people who captured or own an entry (including earlier versions it corrects). */
function ownersOf(state, entryId) {
  const owners = new Set(state.bundleOwners);
  const seen = new Set();
  let current = entryId;
  while (current && !seen.has(current)) {
    seen.add(current);
    for (const owner of state.entryOwners.get(current) || []) owners.add(owner);
    current = state.supersedes.get(current) || null;
  }
  return owners;
}

/** Everyone who owns the bundle or captured any entry in it (for bundle-level events such as consent). */
function allOwners(state) {
  const owners = new Set(state.bundleOwners);
  for (const set of state.entryOwners.values()) for (const owner of set) owners.add(owner);
  return owners;
}

function consentStatusAt(record, atTime) {
  if (
    record.status === CONSENT_STATUS.ACTIVE &&
    record.expiresAt &&
    Date.parse(atTime) >= Date.parse(record.expiresAt)
  ) {
    return CONSENT_STATUS.EXPIRED;
  }
  return record.status;
}

function activeConsentAt(state, purpose, atTime) {
  const id = state.activeConsentByPurpose.get(purpose);
  const record = id ? state.consents.get(id) : null;
  return record && consentStatusAt(record, atTime) === CONSENT_STATUS.ACTIVE ? record : null;
}

function pushHistory(state, entryId, item) {
  if (!entryId) return;
  if (!state.historyByEntry.has(entryId)) state.historyByEntry.set(entryId, []);
  state.historyByEntry.get(entryId).push(item);
}

/**
 * The governance rules. Returns plain-language problems (empty when the event is allowed).
 * `ev` may be a stored event or a candidate that has not been recorded yet.
 */
function checkGovernanceEvent(state, ev, ctx) {
  const errors = [];
  const g = governanceOf(ev);
  if (!g) return ['it has no governance details (metadata.governance).'];
  if (!canRolePerform(g.actorRole, ev.eventType)) {
    errors.push(`role ${g.actorRole || '(none)'} may not record ${ev.eventType}.`);
  }
  if (HUMAN_DECISION_EVENT_TYPES.has(ev.eventType)) {
    if (isReservedActor(ev.actorId)) errors.push(`a decision must name the person who took it, not "${ev.actorId}".`);
    if (g.decidedBy !== 'HUMAN') errors.push('only decisions taken by a person can be recorded (decidedBy must be HUMAN).');
  }
  const owners = ev.entryId ? ownersOf(state, ev.entryId) : allOwners(state);
  const needReason = (what) => {
    if (!hasReason(ev)) errors.push(`${what} needs a reason of at least ${MIN_REASON_LENGTH} characters.`);
  };

  switch (ev.eventType) {
    case T.CONSENT_GRANTED: {
      const c = g.consent || {};
      if (!Object.values(CONSENT_PURPOSES).includes(c.purpose)) errors.push(`unknown consent purpose "${c.purpose}".`);
      if (!isValidConsentScope(c.scope)) {
        errors.push(`the consent scope must include ${CONSENT_SCOPES.MANIFEST_AND_CUSTODY} and only known scopes.`);
      }
      if (!c.consentId) errors.push('the consent has no consentId.');
      else if (state.consents.has(c.consentId)) errors.push(`consent ${c.consentId} was already granted.`);
      const expected = (state.grantsByPurpose.get(c.purpose) || []).length + 1;
      if (c.consentVersion !== expected) errors.push(`consent version ${c.consentVersion} should be ${expected}.`);
      if (c.expiresAt && !(isValidIso(c.expiresAt) && Date.parse(c.expiresAt) > Date.parse(ev.timestamp))) {
        errors.push('a consent must expire after it is given.');
      }
      if (owners.size > 0 && !owners.has(ev.actorId)) errors.push('only the person who owns the evidence can give consent.');
      break;
    }
    case T.CONSENT_WITHDRAWN: {
      const c = g.consent || {};
      const record = state.consents.get(c.consentId);
      if (!record) errors.push(`consent ${c.consentId || '(none)'} was never granted.`);
      else if (record.status !== CONSENT_STATUS.ACTIVE) errors.push(`consent ${c.consentId} is ${record.status.toLowerCase()}, not active.`);
      if (owners.size > 0 && !owners.has(ev.actorId)) errors.push('only the person who owns the evidence can withdraw consent.');
      break;
    }
    case T.REVIEW_DECISION:
    case T.REVIEW_OVERRIDE: {
      const r = g.review || {};
      if (!ctx.entryById.has(ev.entryId)) errors.push(`entry ${ev.entryId} is not in the bundle.`);
      if (!Object.values(REVIEW_DECISIONS).includes(r.decision)) errors.push(`unknown decision "${r.decision}".`);
      if (r.decision !== REVIEW_DECISIONS.APPROVED || ev.eventType === T.REVIEW_OVERRIDE) needReason('this decision');
      if (owners.has(ev.actorId)) errors.push(`${ev.actorId} captured or owns this evidence and cannot review it.`);
      if (state.supersededBy.has(ev.entryId)) errors.push(`entry ${ev.entryId} was corrected; review the corrected entry instead.`);
      if (!activeConsentAt(state, r.purpose, ev.timestamp)) {
        errors.push(`there is no active consent for: ${CONSENT_PURPOSE_LABELS[r.purpose] || r.purpose || 'this purpose'}.`);
      }
      const current = state.decisionByEntry.get(ev.entryId);
      if (ev.eventType === T.REVIEW_DECISION) {
        if (current) errors.push(`the entry already has a decision (event #${current.sequence}); use an override or an appeal.`);
      } else {
        if (!current || current.eventHash !== r.overridesEventHash) {
          errors.push('an override must refer to the current decision for the entry.');
        } else {
          if (current.actorId === ev.actorId) errors.push('a reviewer cannot override their own decision.');
          if (current.decision === r.decision) errors.push('an override must change the decision.');
        }
        if (state.pendingAppealByEntry.has(ev.entryId)) errors.push('an appeal is pending; record its outcome first.');
      }
      break;
    }
    case T.APPEAL_FILED: {
      const a = g.appeal || {};
      const current = state.decisionByEntry.get(ev.entryId);
      needReason('an appeal');
      if (!current || current.eventHash !== a.appealedEventHash) {
        errors.push('an appeal must refer to the current decision for the entry.');
      } else if (![REVIEW_DECISIONS.REJECTED, REVIEW_DECISIONS.CORRECTION_REQUESTED].includes(current.decision)) {
        errors.push('only a rejection or a correction request can be appealed.');
      } else if (state.appealedDecisionHashes.has(a.appealedEventHash)) {
        errors.push('this decision was already appealed.');
      }
      if (state.pendingAppealByEntry.has(ev.entryId)) errors.push('an appeal is already pending for this entry.');
      if (owners.size > 0 && !owners.has(ev.actorId)) errors.push('only the person who owns the evidence can appeal.');
      break;
    }
    case T.APPEAL_DECISION: {
      const a = g.appeal || {};
      const appeal = state.appeals.get(a.appealEventHash);
      if (!appeal || appeal.status !== 'PENDING') {
        errors.push('an appeal outcome must refer to a pending appeal.');
      } else {
        if (appeal.entryId !== ev.entryId) errors.push('the appeal is about another entry.');
        const appealed = state.decisionEvents.get(appeal.appealedEventHash);
        if (appealed && appealed.actorId === ev.actorId) errors.push('the person who took the appealed decision cannot decide the appeal.');
        if (appeal.appellantId === ev.actorId) errors.push('the appellant cannot decide their own appeal.');
      }
      if (owners.has(ev.actorId)) errors.push(`${ev.actorId} owns this evidence and cannot decide the appeal.`);
      if (!Object.values(APPEAL_OUTCOMES).includes(a.outcome)) errors.push(`unknown appeal outcome "${a.outcome}".`);
      needReason('an appeal outcome');
      break;
    }
    case T.SUPERSEDED: {
      const c = g.correction || {};
      const original = ctx.entryById.get(ev.entryId);
      const replacement = ctx.entryById.get(c.supersedingEntryId);
      if (!original) errors.push(`corrected entry ${ev.entryId} is not in the bundle.`);
      if (!replacement) errors.push(`correcting entry ${c.supersedingEntryId || '(none)'} is not in the bundle.`);
      if (original && replacement) {
        if (replacement.sequence <= original.sequence) errors.push('a correction must come after the entry it corrects.');
        if (ev.resultingHash !== replacement.entryHash) errors.push('resultingHash does not match the correcting entry.');
        if (replacement.metadata?.correctionOf !== original.entryId) {
          errors.push(`the correcting entry does not name ${original.entryId} in its hashed metadata.`);
        }
      }
      if (state.supersededBy.has(ev.entryId)) errors.push(`entry ${ev.entryId} was already corrected; correct its latest version.`);
      if (c.supersedingEntryId && state.supersedes.has(c.supersedingEntryId)) {
        errors.push(`entry ${c.supersedingEntryId} already corrects another entry.`);
      }
      needReason('a correction');
      if (c.requestedByReviewEventHash) {
        const request = state.decisionEvents.get(c.requestedByReviewEventHash);
        if (!request || request.entryId !== ev.entryId || request.decision !== REVIEW_DECISIONS.CORRECTION_REQUESTED) {
          errors.push('the linked review is not a correction request for this entry.');
        }
      }
      if (owners.size > 0 && !owners.has(ev.actorId)) errors.push('only the person who owns the evidence can correct it.');
      break;
    }
    case T.DELETED: {
      const d = g.deletion || {};
      if (!Object.values(DELETABLE_ARTIFACTS).includes(d.artifact)) errors.push(`unknown artifact "${d.artifact}".`);
      if (!ctx.entryById.has(ev.entryId)) errors.push(`entry ${ev.entryId} is not in the bundle.`);
      needReason('a deletion');
      if (state.pendingAppealByEntry.has(ev.entryId)) errors.push('evidence under a pending appeal cannot be deleted.');
      if (owners.size > 0 && !owners.has(ev.actorId)) errors.push('only the person who owns the evidence can delete it.');
      break;
    }
    default:
      break;
  }
  return errors;
}

function applyGovernanceEvent(state, ev) {
  if (ev.eventType === T.CAPTURED) addOwner(state, ev.entryId, ev.actorId);
  const manual = ev.metadata?.manualFallback;
  if (manual && typeof manual === 'object') {
    state.manualEvents.push({
      sequence: ev.sequence,
      eventType: ev.eventType,
      paperReference: manual.paperReference || null,
      observedAt: manual.observedAt || null,
      transcribedBy: manual.transcribedBy || ev.actorId,
    });
  }
  const g = governanceOf(ev);
  if (!GOVERNANCE_EVENT_TYPES.includes(ev.eventType) || !g) return;

  const base = {
    eventHash: ev.custodyEventHash,
    sequence: ev.sequence,
    eventType: ev.eventType,
    entryId: ev.entryId || null,
    actorId: ev.actorId,
    actorRole: g.actorRole || null,
    timestamp: ev.timestamp,
    reason: ev.rationale || '',
    signed: Boolean(ev.signature),
  };
  if (HUMAN_DECISION_EVENT_TYPES.has(ev.eventType) && !ev.signature) state.unsignedDecisionCount += 1;

  switch (ev.eventType) {
    case T.CONSENT_GRANTED: {
      const c = g.consent || {};
      const previous = state.consents.get(state.activeConsentByPurpose.get(c.purpose));
      if (previous && previous.status === CONSENT_STATUS.ACTIVE) {
        previous.status = CONSENT_STATUS.SUPERSEDED;
        previous.supersededBy = c.consentId;
        previous.supersededAt = ev.timestamp;
      }
      const record = {
        consentId: c.consentId,
        purpose: c.purpose,
        scope: Array.isArray(c.scope) ? [...c.scope] : [],
        consentVersion: c.consentVersion,
        policyVersion: c.policyVersion || null,
        status: CONSENT_STATUS.ACTIVE,
        grantedAt: ev.timestamp,
        grantedBy: ev.actorId,
        expiresAt: c.expiresAt || null,
        supersedesConsentId: c.supersedesConsentId || null,
        supersededBy: null,
        supersededAt: null,
        withdrawnAt: null,
        withdrawnBy: null,
        withdrawalReason: null,
        grantSequence: ev.sequence,
        withdrawalSequence: null,
        signed: base.signed,
      };
      state.consents.set(c.consentId, record);
      if (!state.grantsByPurpose.has(c.purpose)) state.grantsByPurpose.set(c.purpose, []);
      state.grantsByPurpose.get(c.purpose).push(c.consentId);
      state.activeConsentByPurpose.set(c.purpose, c.consentId);
      addOwner(state, null, ev.actorId);
      break;
    }
    case T.CONSENT_WITHDRAWN: {
      const record = state.consents.get(g.consent?.consentId);
      if (record) {
        record.status = CONSENT_STATUS.WITHDRAWN;
        record.withdrawnAt = ev.timestamp;
        record.withdrawnBy = ev.actorId;
        record.withdrawalReason = ev.rationale || '';
        record.withdrawalSequence = ev.sequence;
        if (state.activeConsentByPurpose.get(record.purpose) === record.consentId) {
          state.activeConsentByPurpose.delete(record.purpose);
        }
      }
      break;
    }
    case T.REVIEW_DECISION:
    case T.REVIEW_OVERRIDE: {
      const decision = {
        ...base,
        decision: g.review?.decision || null,
        purpose: g.review?.purpose || null,
        overridesEventHash: g.review?.overridesEventHash || null,
      };
      state.decisionByEntry.set(ev.entryId, decision);
      state.decisionEvents.set(ev.custodyEventHash, decision);
      pushHistory(state, ev.entryId, decision);
      break;
    }
    case T.APPEAL_FILED: {
      const appeal = {
        ...base,
        appealedEventHash: g.appeal?.appealedEventHash || null,
        appellantId: ev.actorId,
        status: 'PENDING',
        outcome: null,
        decidedBy: null,
        outcomeSequence: null,
      };
      state.appeals.set(ev.custodyEventHash, appeal);
      state.pendingAppealByEntry.set(ev.entryId, ev.custodyEventHash);
      if (appeal.appealedEventHash) state.appealedDecisionHashes.add(appeal.appealedEventHash);
      pushHistory(state, ev.entryId, { ...base, appealedEventHash: appeal.appealedEventHash });
      break;
    }
    case T.APPEAL_DECISION: {
      const appealEventHash = g.appeal?.appealEventHash || null;
      const outcome = g.appeal?.outcome || null;
      const appeal = state.appeals.get(appealEventHash);
      if (appeal) {
        appeal.status = 'DECIDED';
        appeal.outcome = outcome;
        appeal.decidedBy = ev.actorId;
        appeal.outcomeSequence = ev.sequence;
      }
      if (state.pendingAppealByEntry.get(ev.entryId) === appealEventHash) state.pendingAppealByEntry.delete(ev.entryId);
      const item = { ...base, outcome, appealEventHash };
      if (outcome === APPEAL_OUTCOMES.DECISION_REVERSED) {
        // A reversed rejection or correction request leaves the evidence accepted.
        const decision = { ...item, decision: REVIEW_DECISIONS.APPROVED, purpose: null };
        state.decisionByEntry.set(ev.entryId, decision);
        state.decisionEvents.set(ev.custodyEventHash, decision);
      }
      pushHistory(state, ev.entryId, item);
      break;
    }
    case T.SUPERSEDED: {
      const c = g.correction || {};
      const link = {
        ...base,
        supersededEntryId: ev.entryId,
        supersedingEntryId: c.supersedingEntryId || null,
        supersedingEntryHash: ev.resultingHash || null,
        requestedByReviewEventHash: c.requestedByReviewEventHash || null,
        requestedBy: c.requestedBy || null,
      };
      state.supersededBy.set(ev.entryId, link);
      if (c.supersedingEntryId) state.supersedes.set(c.supersedingEntryId, ev.entryId);
      state.supersessions.push(link);
      addOwner(state, c.supersedingEntryId, ev.actorId);
      pushHistory(state, ev.entryId, link);
      break;
    }
    case T.DELETED: {
      const deletion = {
        ...base,
        artifact: g.deletion?.artifact || null,
        deletedArtifactHash: ev.resultingHash || null,
        retentionPolicyVersion: g.deletion?.retentionPolicyVersion || null,
      };
      state.deletions.push(deletion);
      pushHistory(state, ev.entryId, deletion);
      break;
    }
    default:
      break;
  }
}

function replayGovernance(bundle, ledger) {
  const state = emptyGovernanceState();
  const ctx = { entryById: new Map((bundle?.entries || []).map((e) => [e.entryId, e])) };
  const errors = [];
  for (const ev of Array.isArray(ledger) ? ledger : []) {
    if (!ev || typeof ev !== 'object') continue;
    if (GOVERNANCE_EVENT_TYPES.includes(ev.eventType)) {
      for (const problem of checkGovernanceEvent(state, ev, ctx)) {
        errors.push(`Custody event #${ev.sequence} (${ev.eventType}): ${problem}`);
      }
    }
    applyGovernanceEvent(state, ev);
  }
  return { state, ctx, errors };
}

function consentRecordsFrom(state, now) {
  return [...state.consents.values()]
    .map((record) => ({ ...record, scope: [...record.scope], status: consentStatusAt(record, now) }))
    .sort((a, b) => a.grantSequence - b.grantSequence);
}

function reviewStateFrom(state, entryId) {
  const current = state.decisionByEntry.get(entryId) || null;
  const appeals = [...state.appeals.values()].filter((a) => a.entryId === entryId);
  const appeal = appeals[appeals.length - 1] || null;
  const superseded = state.supersededBy.get(entryId) || null;
  return {
    entryId,
    status: current ? current.decision : REVIEW_STATUS.UNREVIEWED,
    decidedBy: current?.actorId || null,
    decidedByRole: current?.actorRole || null,
    decisionEventHash: current?.eventHash || null,
    decisionSequence: current?.sequence || null,
    decisionSigned: current ? current.signed : false,
    appeal: appeal
      ? {
          status: appeal.status,
          outcome: appeal.outcome,
          appealEventHash: appeal.eventHash,
          appellantId: appeal.appellantId,
          filedAt: appeal.timestamp,
          decidedBy: appeal.decidedBy,
        }
      : null,
    supersededBy: superseded ? superseded.supersedingEntryId : null,
    history: (state.historyByEntry.get(entryId) || []).map((item) => ({ ...item })),
  };
}

/**
 * Checks the consent, review, appeal, correction and deletion rules over a whole ledger.
 * This does not replace verifyCustodyLedger(): run both. The hash chain says whether events
 * were changed; this says whether the recorded steps followed the rules.
 *
 * @returns {{ isValid: boolean, errors: string[], warnings: string[], consentRecords: Object[],
 *   reviewStates: Object, supersessions: Object[], deletions: Object[], manualEvents: Object[],
 *   unsignedDecisionCount: number, governanceSchemaVersion: string, notice: string }}
 */
export function verifyCustodyGovernance(bundle, ledger = [], { now = null } = {}) {
  const { state, errors } = replayGovernance(bundle, ledger);
  const warnings = [];
  if (state.unsignedDecisionCount > 0) {
    warnings.push(
      `${state.unsignedDecisionCount} review or appeal decision(s) are not signed. The reviewer ids were typed in and are not proven.`
    );
  }
  if (state.manualEvents.length > 0) {
    warnings.push(`${state.manualEvents.length} event(s) were copied from paper custody records after the fact.`);
  }
  const linked = new Set(state.supersedes.keys());
  for (const entry of bundle?.entries || []) {
    if (entry.metadata?.correctionOf && !linked.has(entry.entryId)) {
      warnings.push(`Entry ${entry.entryId} says it corrects ${entry.metadata.correctionOf}, but no SUPERSEDED event links them.`);
    }
  }
  const reviewStates = {};
  for (const entry of bundle?.entries || []) reviewStates[entry.entryId] = reviewStateFrom(state, entry.entryId);
  return {
    isValid: errors.length === 0,
    governanceSchemaVersion: GOVERNANCE_SCHEMA_VERSION,
    errors,
    warnings,
    consentRecords: consentRecordsFrom(state, now || new Date().toISOString()),
    reviewStates,
    supersessions: state.supersessions.map((s) => ({ ...s })),
    deletions: state.deletions.map((d) => ({ ...d })),
    manualEvents: state.manualEvents.map((m) => ({ ...m })),
    unsignedDecisionCount: state.unsignedDecisionCount,
    notice: IDENTITY_AND_AUTHENTICITY_NOTICE,
  };
}

/** All consent versions, oldest first, with their current status (ACTIVE, SUPERSEDED, WITHDRAWN, EXPIRED). */
export function getConsentHistory(ledger = [], { purpose = null, now = null } = {}) {
  const { state } = replayGovernance(null, ledger);
  const records = consentRecordsFrom(state, now || new Date().toISOString());
  return purpose ? records.filter((r) => r.purpose === purpose) : records;
}

/** The consent in force for a purpose, or null. */
export function getActiveConsent(ledger = [], purpose, { now = null } = {}) {
  return getConsentHistory(ledger, { purpose, now }).find((r) => r.status === CONSENT_STATUS.ACTIVE) || null;
}

/** Purpose limitation: throws CONSENT_REQUIRED or CONSENT_SCOPE_MISSING unless a matching consent is active. */
export function assertConsentForPurpose(ledger, purpose, { requiredScopes = [], now = null } = {}) {
  const consent = getActiveConsent(ledger, purpose, { now });
  if (!consent) {
    throw new CustodyGovernanceError(
      'CONSENT_REQUIRED',
      `There is no active consent for: ${CONSENT_PURPOSE_LABELS[purpose] || purpose}.`
    );
  }
  const missing = requiredScopes.filter((s) => !consent.scope.includes(s));
  if (missing.length > 0) {
    throw new CustodyGovernanceError('CONSENT_SCOPE_MISSING', `The consent does not cover: ${missing.join(', ')}.`);
  }
  return consent;
}

/** Review status, decision history and appeal of one entry. */
export function getReviewState(bundle, ledger, entryId) {
  const { state } = replayGovernance(bundle, ledger);
  return reviewStateFrom(state, entryId);
}

/** Every version of an entry, from the first capture to the current correction. */
export function getEntryVersionHistory(bundle, ledger, entryId) {
  const { state, ctx } = replayGovernance(bundle, ledger);
  let root = entryId;
  const back = new Set();
  while (state.supersedes.has(root) && !back.has(root)) {
    back.add(root);
    root = state.supersedes.get(root);
  }
  const versions = [];
  const visited = new Set();
  let current = root;
  while (current && !visited.has(current)) {
    visited.add(current);
    const entry = ctx.entryById.get(current) || null;
    const link = state.supersededBy.get(current) || null;
    versions.push({
      version: versions.length + 1,
      entryId: current,
      sequence: entry?.sequence ?? null,
      entryHash: entry?.entryHash ?? null,
      title: entry?.title ?? null,
      timestamp: entry?.timestamp ?? null,
      isCurrent: !link,
      supersededBy: link?.supersedingEntryId || null,
      supersededAt: link?.timestamp || null,
      correctionReason: link?.reason || null,
      correctedBy: link?.actorId || null,
      requestedBy: link?.requestedBy || null,
    });
    current = link?.supersedingEntryId || null;
  }
  return { rootEntryId: root, currentEntryId: versions[versions.length - 1]?.entryId || null, versions };
}

/** Entries that have not been superseded. `bundle.entries` itself still holds every version. */
export function getEffectiveEntries(bundle, ledger) {
  const { state } = replayGovernance(bundle, ledger);
  return (bundle?.entries || []).filter((e) => !state.supersededBy.has(e.entryId));
}

async function recordGovernedEvent({
  bundle,
  eventType,
  entryId = null,
  actorId,
  rationale = '',
  originalHash = null,
  resultingHash = null,
  governance,
  idempotencyKey = null,
  signer = null,
  customStorage = null,
}) {
  const ledger = getCustodyLedger(bundle.bundleId, customStorage);
  const replayed = findEventByIdempotencyKey(ledger, idempotencyKey);
  if (replayed) return assertIdempotentReplay(replayed, { eventType, entryId });

  const metadata = { governance: { schemaVersion: GOVERNANCE_SCHEMA_VERSION, ...governance } };
  const { state, ctx } = replayGovernance(bundle, ledger);
  const candidate = {
    sequence: ledger.length + 1,
    eventType,
    entryId,
    actorId,
    timestamp: new Date().toISOString(),
    rationale: String(rationale || '').trim().slice(0, 500),
    originalHash,
    resultingHash,
    metadata,
  };
  const problems = checkGovernanceEvent(state, candidate, ctx);
  if (problems.length > 0) {
    throw new CustodyGovernanceError('GOVERNANCE_RULE_VIOLATION', problems.map(capitalize).join(' '));
  }
  return recordCustodyEvent({
    bundleId: bundle.bundleId,
    entryId,
    eventType,
    actorId,
    rationale,
    originalHash,
    resultingHash,
    metadata,
    customStorage,
    idempotencyKey,
    signer,
  });
}

// ---------------------------------------------------------------------------
// CONSENT LIFECYCLE
// ---------------------------------------------------------------------------

/**
 * Records a new consent version for one purpose. A new grant for the same purpose supersedes
 * the previous version; earlier versions stay in the ledger.
 */
export async function grantEvidenceConsent({
  bundleId,
  ownerId,
  purpose,
  scope = [CONSENT_SCOPES.MANIFEST_AND_CUSTODY],
  expiresAt = null,
  rationale = '',
  scopeUserId = null,
  idempotencyKey = null,
  signer = null,
  customStorage = null,
} = {}) {
  const actorId = normalizeActorId(ownerId, 'ownerId');
  if (!Object.values(CONSENT_PURPOSES).includes(purpose)) {
    throw new CustodyGovernanceError('INVALID_PURPOSE', `Unknown consent purpose "${purpose}".`);
  }
  const normalizedScope = Array.isArray(scope) ? [...new Set(scope)] : [];
  if (!isValidConsentScope(normalizedScope)) {
    throw new CustodyGovernanceError(
      'INVALID_SCOPE',
      `Consent scope must include ${CONSENT_SCOPES.MANIFEST_AND_CUSTODY} and may add ${CONSENT_SCOPES.ATTACHMENT_FILES}.`
    );
  }
  if (expiresAt !== null && !isValidIso(String(expiresAt))) {
    throw new CustodyGovernanceError('INVALID_EXPIRY', 'expiresAt must be a valid date.');
  }
  const bundle = loadBundleForGovernance(bundleId, scopeUserId || actorId, customStorage);
  const history = getConsentHistory(getCustodyLedger(bundleId, customStorage), { purpose });
  const previous = history.filter((r) => r.status === CONSENT_STATUS.ACTIVE || r.status === CONSENT_STATUS.EXPIRED).pop() || null;
  const consentVersion = history.length + 1;
  const custodyEvent = await recordGovernedEvent({
    bundle,
    eventType: T.CONSENT_GRANTED,
    actorId,
    rationale: rationale || `Consent version ${consentVersion} given for: ${CONSENT_PURPOSE_LABELS[purpose]}`,
    originalHash: bundle.chainState?.manifestSeal || null,
    governance: {
      actorRole: CUSTODY_ROLES.OWNER,
      consent: {
        consentId: makeGovernanceId('CON'),
        purpose,
        scope: normalizedScope,
        consentVersion,
        policyVersion: CONSENT_POLICY_VERSION,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        supersedesConsentId: previous?.consentId || null,
      },
    },
    idempotencyKey,
    signer,
    customStorage,
  });
  const consentId = custodyEvent.metadata.governance.consent.consentId;
  const consent = getConsentHistory(getCustodyLedger(bundleId, customStorage)).find((r) => r.consentId === consentId) || null;
  return { custodyEvent, consent };
}

/** Withdraws the active consent for a purpose (or the given consentId). The grant stays in the history. */
export async function withdrawEvidenceConsent({
  bundleId,
  ownerId,
  purpose = null,
  consentId = null,
  reason = '',
  scopeUserId = null,
  idempotencyKey = null,
  signer = null,
  customStorage = null,
} = {}) {
  const actorId = normalizeActorId(ownerId, 'ownerId');
  const bundle = loadBundleForGovernance(bundleId, scopeUserId || actorId, customStorage);
  const history = getConsentHistory(getCustodyLedger(bundleId, customStorage), { purpose });
  const open = (r) => r.status === CONSENT_STATUS.ACTIVE || r.status === CONSENT_STATUS.EXPIRED;
  const target = consentId ? history.find((r) => r.consentId === consentId) : history.filter(open).pop();
  if (!target || !open(target)) {
    throw new CustodyGovernanceError('NO_ACTIVE_CONSENT', 'There is no active consent to withdraw.');
  }
  const custodyEvent = await recordGovernedEvent({
    bundle,
    eventType: T.CONSENT_WITHDRAWN,
    actorId,
    rationale: String(reason || '').trim() || 'Consent withdrawn by the evidence owner',
    governance: {
      actorRole: CUSTODY_ROLES.OWNER,
      consent: { consentId: target.consentId, purpose: target.purpose, consentVersion: target.consentVersion },
    },
    idempotencyKey,
    signer,
    customStorage,
  });
  const consent = getConsentHistory(getCustodyLedger(bundleId, customStorage)).find((r) => r.consentId === target.consentId) || null;
  return { custodyEvent, consent };
}

/**
 * Exports the bundle for one purpose. Refuses without an active consent for that purpose, leaves
 * attachment files out unless the consent covers them, and records the purpose and consent
 * version in the EXPORTED custody event.
 */
export async function exportBundleForPurpose({
  bundleId,
  ownerId,
  purpose,
  idempotencyKey = null,
  customStorage = null,
} = {}) {
  const actorId = normalizeActorId(ownerId, 'ownerId');
  const consent = assertConsentForPurpose(getCustodyLedger(bundleId, customStorage), purpose);
  const includeFiles = consent.scope.includes(CONSENT_SCOPES.ATTACHMENT_FILES);
  const exported = await exportBundleWithCustody(bundleId, actorId, includeFiles, customStorage, {
    purpose,
    consentId: consent.consentId,
    consentVersion: consent.consentVersion,
    idempotencyKey,
  });
  return { ...exported, consent, includeFiles };
}

// ---------------------------------------------------------------------------
// HUMAN REVIEW, OVERRIDES AND APPEALS
// ---------------------------------------------------------------------------

/**
 * A reviewer's decision on one entry: APPROVED, REJECTED or CORRECTION_REQUESTED.
 * Needs an active consent for the purpose, a named person (not a system id), a reason for
 * anything but approval, and a reviewer who did not capture the evidence.
 */
export async function recordReviewDecision({
  bundleId,
  entryId,
  reviewerId,
  reviewerRole = CUSTODY_ROLES.REVIEWER,
  decision,
  reason = '',
  purpose = CONSENT_PURPOSES.REVIEWER_VERIFICATION,
  scopeUserId = null,
  idempotencyKey = null,
  signer = null,
  customStorage = null,
} = {}) {
  const actorId = normalizeActorId(reviewerId, 'reviewerId');
  const bundle = loadBundleForGovernance(bundleId, scopeUserId || actorId, customStorage);
  const entry = findEntryOrThrow(bundle, entryId);
  const text = String(reason || '').trim();
  return recordGovernedEvent({
    bundle,
    eventType: T.REVIEW_DECISION,
    entryId,
    actorId,
    rationale: text || (decision === REVIEW_DECISIONS.APPROVED ? 'Approved after human review' : ''),
    originalHash: entry.entryHash,
    resultingHash: entry.entryHash,
    governance: { actorRole: reviewerRole, decidedBy: 'HUMAN', review: { decision, purpose } },
    idempotencyKey,
    signer,
    customStorage,
  });
}

/** A supervisor replaces the current decision. The overridden decision stays in the ledger. */
export async function recordReviewOverride({
  bundleId,
  entryId,
  supervisorId,
  decision,
  reason = '',
  purpose = CONSENT_PURPOSES.REVIEWER_VERIFICATION,
  overridesEventHash = null,
  scopeUserId = null,
  idempotencyKey = null,
  signer = null,
  customStorage = null,
} = {}) {
  const actorId = normalizeActorId(supervisorId, 'supervisorId');
  const bundle = loadBundleForGovernance(bundleId, scopeUserId || actorId, customStorage);
  const entry = findEntryOrThrow(bundle, entryId);
  const current = getReviewState(bundle, getCustodyLedger(bundleId, customStorage), entryId);
  return recordGovernedEvent({
    bundle,
    eventType: T.REVIEW_OVERRIDE,
    entryId,
    actorId,
    rationale: reason,
    originalHash: entry.entryHash,
    resultingHash: entry.entryHash,
    governance: {
      actorRole: CUSTODY_ROLES.SUPERVISOR,
      decidedBy: 'HUMAN',
      review: { decision, purpose, overridesEventHash: overridesEventHash || current.decisionEventHash },
    },
    idempotencyKey,
    signer,
    customStorage,
  });
}

/** The evidence owner appeals the current rejection or correction request. */
export async function fileEvidenceAppeal({
  bundleId,
  entryId,
  appellantId,
  reason = '',
  appealedEventHash = null,
  scopeUserId = null,
  idempotencyKey = null,
  signer = null,
  customStorage = null,
} = {}) {
  const actorId = normalizeActorId(appellantId, 'appellantId');
  const bundle = loadBundleForGovernance(bundleId, scopeUserId || actorId, customStorage);
  const entry = findEntryOrThrow(bundle, entryId);
  const current = getReviewState(bundle, getCustodyLedger(bundleId, customStorage), entryId);
  return recordGovernedEvent({
    bundle,
    eventType: T.APPEAL_FILED,
    entryId,
    actorId,
    rationale: reason,
    originalHash: entry.entryHash,
    resultingHash: entry.entryHash,
    governance: {
      actorRole: CUSTODY_ROLES.OWNER,
      appeal: { appealedEventHash: appealedEventHash || current.decisionEventHash },
    },
    idempotencyKey,
    signer,
    customStorage,
  });
}

/**
 * An appeal officer decides a pending appeal. DECISION_REVERSED leaves the entry APPROVED;
 * DECISION_CONFIRMED keeps the appealed decision. The officer must not be the original
 * decision maker, the appellant or the evidence owner.
 */
export async function recordAppealOutcome({
  bundleId,
  entryId,
  officerId,
  outcome,
  reason = '',
  appealEventHash = null,
  scopeUserId = null,
  idempotencyKey = null,
  signer = null,
  customStorage = null,
} = {}) {
  const actorId = normalizeActorId(officerId, 'officerId');
  const bundle = loadBundleForGovernance(bundleId, scopeUserId || actorId, customStorage);
  const entry = findEntryOrThrow(bundle, entryId);
  const current = getReviewState(bundle, getCustodyLedger(bundleId, customStorage), entryId);
  const pending = current.appeal?.status === 'PENDING' ? current.appeal.appealEventHash : null;
  return recordGovernedEvent({
    bundle,
    eventType: T.APPEAL_DECISION,
    entryId,
    actorId,
    rationale: reason,
    originalHash: entry.entryHash,
    resultingHash: entry.entryHash,
    governance: {
      actorRole: CUSTODY_ROLES.APPEAL_OFFICER,
      decidedBy: 'HUMAN',
      appeal: { appealEventHash: appealEventHash || pending, outcome },
    },
    idempotencyKey,
    signer,
    customStorage,
  });
}

// ---------------------------------------------------------------------------
// CORRECTIONS AND SUPERSESSION
// ---------------------------------------------------------------------------

/**
 * Corrects an entry without changing it: appends a new entry (through the existing
 * addEvidenceEntry) whose hashed metadata names the original, then records a SUPERSEDED event
 * from the original to the new entry with the reason and, when the correction answers a
 * reviewer's CORRECTION_REQUESTED decision, that reviewer's id and role.
 *
 * Bundle data goes through the service's default storage, like addEvidenceEntry;
 * `customStorage` applies to the custody ledger only.
 */
export async function recordEvidenceCorrection({
  bundleId,
  originalEntryId,
  correction = {},
  rawFilePayload = null,
  actorId,
  reason = '',
  reviewEventHash = null,
  scopeUserId = null,
  idempotencyKey = null,
  signer = null,
  customStorage = null,
} = {}) {
  const owner = normalizeActorId(actorId, 'actorId');
  const storageUser = scopeUserId || owner;
  const bundle = getBundle(bundleId, storageUser);
  if (!bundle) {
    throw new CustodyGovernanceError('BUNDLE_NOT_FOUND', `Bundle "${bundleId}" is not stored for this user on this device.`);
  }
  const original = findEntryOrThrow(bundle, originalEntryId);
  const ledger = getCustodyLedger(bundleId, customStorage);

  const replayed = findEventByIdempotencyKey(ledger, idempotencyKey);
  if (replayed) {
    assertIdempotentReplay(replayed, { eventType: T.SUPERSEDED, entryId: originalEntryId });
    const supersedingId = replayed.metadata?.governance?.correction?.supersedingEntryId;
    return { custodyEvent: replayed, correctedEntry: findEntryOrThrow(bundle, supersedingId), bundle };
  }

  const text = String(reason || '').trim();
  assertNoPII(text, 'The correction reason');
  const { state, ctx } = replayGovernance(bundle, ledger);
  const request = reviewEventHash ? state.decisionEvents.get(reviewEventHash) : null;
  const requestedBy = request ? { actorId: request.actorId, actorRole: request.actorRole } : null;
  const correctionLink = { requestedByReviewEventHash: reviewEventHash || null, requestedBy };

  // Check the rules against a placeholder entry first, so a refused correction appends nothing.
  const placeholder = {
    entryId: '__pending__',
    sequence: (bundle.entries || []).length + 1,
    entryHash: 'pending',
    metadata: { correctionOf: original.entryId },
  };
  const problems = checkGovernanceEvent(
    state,
    {
      sequence: ledger.length + 1,
      eventType: T.SUPERSEDED,
      entryId: original.entryId,
      actorId: owner,
      timestamp: new Date().toISOString(),
      rationale: text,
      originalHash: original.entryHash,
      resultingHash: 'pending',
      metadata: {
        governance: { actorRole: CUSTODY_ROLES.OWNER, correction: { ...correctionLink, supersedingEntryId: '__pending__' } },
      },
    },
    { entryById: new Map([...ctx.entryById, ['__pending__', placeholder]]) }
  );
  if (problems.length > 0) {
    throw new CustodyGovernanceError('GOVERNANCE_RULE_VIOLATION', problems.map(capitalize).join(' '));
  }

  const versionCount = getEntryVersionHistory(bundle, ledger, original.entryId).versions.length;
  const newAttachment = Boolean(rawFilePayload || correction.attachment);
  const correctedData = {
    title: correction.title ?? original.title,
    source: correction.source || original.source,
    provenanceTier: correction.provenanceTier || original.provenanceTier,
    userAnnotation: correction.userAnnotation ?? original.userAnnotation,
    attachment: newAttachment
      ? {
          fileName: correction.attachment?.fileName || original.attachment?.fileName || 'corrected_attachment',
          mimeType: correction.attachment?.mimeType || original.attachment?.mimeType || 'application/octet-stream',
          byteSize: correction.attachment?.byteSize || 0,
          sha256: correction.attachment?.sha256,
        }
      : original.attachment || null,
    metadata: {
      ...(correction.metadata && typeof correction.metadata === 'object' ? correction.metadata : {}),
      correctionOf: original.entryId,
      correctionVersion: versionCount + 1,
      ...(!newAttachment && original.attachment ? { attachmentCarriedFrom: original.entryId } : {}),
    },
  };
  const { bundle: updatedBundle, addedEntry } = await addEvidenceEntry(bundleId, correctedData, storageUser, rawFilePayload);

  const custodyEvent = await recordGovernedEvent({
    bundle: updatedBundle,
    eventType: T.SUPERSEDED,
    entryId: original.entryId,
    actorId: owner,
    rationale: text,
    originalHash: original.entryHash,
    resultingHash: addedEntry.entryHash,
    governance: {
      actorRole: CUSTODY_ROLES.OWNER,
      correction: { ...correctionLink, supersedingEntryId: addedEntry.entryId },
    },
    idempotencyKey,
    signer,
    customStorage,
  });
  return { custodyEvent, correctedEntry: addedEntry, bundle: updatedBundle };
}

// ---------------------------------------------------------------------------
// ACCESS, RETENTION AND AUDITABLE DELETION
// ---------------------------------------------------------------------------

export const CUSTODY_DELETION_STORAGE_KEY = 'civic_evidence_custody_deletions_v1';

export const DEFAULT_RETENTION_POLICY = Object.freeze({
  policyVersion: '1.0.0',
  // null = kept until the person deletes it, as docs/DATA_RETENTION.md says for drafts.
  attachmentFileDays: null,
  redactedViewDays: null,
});

/**
 * Returns the custody ledger only when the bundle is stored for this user. On one device this is
 * the same separation the bundle storage applies (userId scoping); it is not a security boundary
 * against code running on the same origin.
 */
export function getCustodyLedgerForActor(bundleId, actorId, customStorage = null) {
  if (!getBundleById(bundleId, actorId, customStorage)) {
    throw new CustodyGovernanceError('ACCESS_DENIED', 'This bundle is not stored for this user on this device.');
  }
  return getCustodyLedger(bundleId, customStorage);
}

/**
 * Deletes the stored attachment bytes or the redacted view of one entry and records a DELETED
 * event first. The entry itself, its hash and the attachment's sha256 stay in the manifest, so
 * the bundle still verifies and the ledger shows what was deleted, when, by whom and why.
 * Refused while an appeal on the entry is pending.
 */
export async function deleteEvidenceArtifact({
  bundleId,
  entryId,
  artifact,
  actorId,
  reason = '',
  retentionPolicyVersion = null,
  scopeUserId = null,
  idempotencyKey = null,
  signer = null,
  customStorage = null,
} = {}) {
  const owner = normalizeActorId(actorId, 'actorId');
  const storageUser = scopeUserId || owner;
  const bundle = loadBundleForGovernance(bundleId, storageUser, customStorage);
  const entry = findEntryOrThrow(bundle, entryId);
  if (!Object.values(DELETABLE_ARTIFACTS).includes(artifact)) {
    throw new CustodyGovernanceError('INVALID_ARTIFACT', `Unknown artifact "${artifact}".`);
  }
  let deletedArtifactHash;
  if (artifact === DELETABLE_ARTIFACTS.ATTACHMENT_FILE) {
    if (!entry.attachment?.sha256 || !getAttachmentFile(entryId, customStorage)) {
      throw new CustodyGovernanceError('NOTHING_TO_DELETE', 'This entry has no attachment file stored on this device.');
    }
    deletedArtifactHash = entry.attachment.sha256;
  } else {
    const view = bundle.redactedViews?.[entryId];
    if (!view) throw new CustodyGovernanceError('NOTHING_TO_DELETE', 'This entry has no redacted view.');
    deletedArtifactHash = view.redactedContentHash || null;
  }

  // Record first: if the event cannot be stored, nothing is deleted.
  const custodyEvent = await recordGovernedEvent({
    bundle,
    eventType: T.DELETED,
    entryId,
    actorId: owner,
    rationale: reason,
    originalHash: entry.entryHash,
    resultingHash: deletedArtifactHash,
    governance: { actorRole: CUSTODY_ROLES.OWNER, deletion: { artifact, retentionPolicyVersion } },
    idempotencyKey,
    signer,
    customStorage,
  });

  let removed;
  if (artifact === DELETABLE_ARTIFACTS.ATTACHMENT_FILE) {
    removed = deleteAttachmentFile(entryId, customStorage);
  } else {
    const views = { ...(bundle.redactedViews || {}) };
    delete views[entryId];
    saveBundle({ ...bundle, redactedViews: views }, storageUser, customStorage);
    removed = !getBundleById(bundleId, storageUser, customStorage)?.redactedViews?.[entryId];
  }
  if (!removed) {
    throw new CustodyPersistenceError('The deletion was recorded, but the data could not be removed from this device. Try again.');
  }
  return { custodyEvent, artifact, entryId };
}

function readDeletionRecords(customStorage) {
  try {
    const parsed = JSON.parse(safeGetItem(CUSTODY_DELETION_STORAGE_KEY, customStorage) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Deletion tombstones on this device: what was deleted and the final custody hash, no content. */
export function getCustodyDeletionRecords(customStorage = null) {
  return readDeletionRecords(customStorage);
}

/** Recomputes a tombstone's hash. */
export async function verifyDeletionTombstone(tombstone) {
  if (!tombstone || typeof tombstone !== 'object') return false;
  const rest = { ...tombstone };
  delete rest.tombstoneHash;
  return (await computeSha256Hex(canonicalizeJson(rest))) === tombstone.tombstoneHash;
}

function removeAuditRecords(bundleId, customStorage) {
  const key = 'civic_evidence_bundle_audits_v1';
  try {
    const audits = JSON.parse(safeGetItem(key, customStorage) || '[]');
    if (Array.isArray(audits)) {
      safeSetItem(key, JSON.stringify(audits.filter((a) => a?.bundleId !== bundleId)), customStorage);
    }
  } catch {
    // nothing to remove
  }
}

/**
 * Deletes a whole bundle from this device: manifest, attachment files, verification audits and
 * the custody ledger. What remains is a tombstone (bundle id, time, actor, reason, counts and
 * the final custody hash) so the deletion itself is auditable and anyone holding an exported copy
 * can match it. Refused while an appeal is pending.
 */
export async function deleteBundleWithCustodyRecord({ bundleId, actorId, reason = '', customStorage = null } = {}) {
  const owner = normalizeActorId(actorId, 'actorId');
  const text = String(reason || '').trim().slice(0, 300) || 'Deleted by the evidence owner';
  assertNoPII(text, 'The deletion reason');
  const bundle = loadBundleForGovernance(bundleId, owner, customStorage);
  const ledger = getCustodyLedger(bundleId, customStorage);
  const { state } = replayGovernance(bundle, ledger);
  if (state.pendingAppealByEntry.size > 0) {
    throw new CustodyGovernanceError(
      'LEGAL_HOLD',
      'An appeal is pending for this bundle. Record the appeal outcome before deleting it, or export a copy first.'
    );
  }

  const tombstone = {
    tombstoneVersion: '1.0.0',
    bundleId,
    deletedAt: new Date().toISOString(),
    deletedBy: owner,
    reason: text,
    entryCount: (bundle.entries || []).length,
    eventCount: ledger.length,
    finalCustodyHash: ledger.length > 0 ? ledger[ledger.length - 1].custodyEventHash : GENESIS_PREV_HASH,
    manifestSeal: bundle.chainState?.manifestSeal || null,
  };
  tombstone.tombstoneHash = await computeSha256Hex(canonicalizeJson(tombstone));

  // The tombstone is written and read back first: if it cannot be stored, nothing is deleted.
  safeSetItem(CUSTODY_DELETION_STORAGE_KEY, JSON.stringify([...readDeletionRecords(customStorage), tombstone]), customStorage);
  if (!readDeletionRecords(customStorage).some((t) => t.tombstoneHash === tombstone.tombstoneHash)) {
    throw new CustodyPersistenceError('The deletion record could not be saved, so nothing was deleted.');
  }

  const bundleDeleted = deleteBundle(bundleId, owner, customStorage);
  const all = readAllLedgers(customStorage);
  delete all[bundleId];
  writeAllLedgers(all, customStorage);
  removeAuditRecords(bundleId, customStorage);
  return { tombstone, bundleDeleted };
}

function normalizeRetentionPolicy(policy = DEFAULT_RETENTION_POLICY) {
  const out = { ...DEFAULT_RETENTION_POLICY, ...(policy || {}) };
  for (const field of ['attachmentFileDays', 'redactedViewDays']) {
    const value = out[field];
    if (value !== null && !(Number.isInteger(value) && value >= 1 && value <= 3650)) {
      throw new CustodyGovernanceError('INVALID_RETENTION_POLICY', `${field} must be null or a whole number of days from 1 to 3650.`);
    }
  }
  return out;
}

/**
 * Lists the attachment files and redacted views older than the policy allows. Entries under a
 * pending appeal are reported as `held`, not `due`. Nothing is deleted here.
 */
export function evaluateRetention({
  bundle,
  ledger = [],
  policy = DEFAULT_RETENTION_POLICY,
  now = new Date(),
  hasAttachmentFile = (entryId) => Boolean(getAttachmentFile(entryId)),
} = {}) {
  const p = normalizeRetentionPolicy(policy);
  const { state } = replayGovernance(bundle, ledger);
  const nowMs = new Date(now).getTime();
  const due = [];
  const held = [];
  const consider = (item) => (state.pendingAppealByEntry.has(item.entryId) ? held : due).push(item);
  for (const entry of bundle?.entries || []) {
    if (p.attachmentFileDays !== null && entry.attachment?.sha256 && hasAttachmentFile(entry.entryId)) {
      const ageDays = Math.floor((nowMs - Date.parse(entry.timestamp)) / DAY_MS);
      if (ageDays >= p.attachmentFileDays) {
        consider({ entryId: entry.entryId, artifact: DELETABLE_ARTIFACTS.ATTACHMENT_FILE, ageDays, limitDays: p.attachmentFileDays });
      }
    }
    const view = bundle?.redactedViews?.[entry.entryId];
    if (p.redactedViewDays !== null && view?.redactedAt) {
      const ageDays = Math.floor((nowMs - Date.parse(view.redactedAt)) / DAY_MS);
      if (ageDays >= p.redactedViewDays) {
        consider({ entryId: entry.entryId, artifact: DELETABLE_ARTIFACTS.REDACTED_VIEW, ageDays, limitDays: p.redactedViewDays });
      }
    }
  }
  return { policy: p, evaluatedAt: new Date(nowMs).toISOString(), due, held };
}

/** Deletes what evaluateRetention() reports as due, one audited DELETED event per item. */
export async function applyRetentionPolicy({
  bundleId,
  actorId,
  policy = DEFAULT_RETENTION_POLICY,
  now = new Date(),
  scopeUserId = null,
  customStorage = null,
} = {}) {
  const owner = normalizeActorId(actorId, 'actorId');
  const bundle = loadBundleForGovernance(bundleId, scopeUserId || owner, customStorage);
  const { due, held, policy: p } = evaluateRetention({
    bundle,
    ledger: getCustodyLedger(bundleId, customStorage),
    policy,
    now,
    hasAttachmentFile: (entryId) => Boolean(getAttachmentFile(entryId, customStorage)),
  });
  const deleted = [];
  for (const item of due) {
    const { custodyEvent } = await deleteEvidenceArtifact({
      bundleId,
      entryId: item.entryId,
      artifact: item.artifact,
      actorId: owner,
      reason: `Retention limit reached: ${item.ageDays} days old, limit ${item.limitDays} days`,
      retentionPolicyVersion: p.policyVersion,
      scopeUserId,
      customStorage,
    });
    deleted.push(custodyEvent);
  }
  return { deleted, held, policy: p };
}

// ---------------------------------------------------------------------------
// SIGNING AND KEY GOVERNANCE
// ---------------------------------------------------------------------------

export const SIGNATURE_STATUS = Object.freeze({
  TRUSTED: 'TRUSTED',
  UNSIGNED: 'UNSIGNED',
  UNSUPPORTED_ALGORITHM: 'UNSUPPORTED_ALGORITHM',
  DIGEST_MISMATCH: 'DIGEST_MISMATCH',
  UNKNOWN_KEY: 'UNKNOWN_KEY',
  INVALID_SIGNATURE: 'INVALID_SIGNATURE',
  REVOKED_KEY: 'REVOKED_KEY',
  KEY_NOT_VALID_AT_EVENT_TIME: 'KEY_NOT_VALID_AT_EVENT_TIME',
  SIGNER_MISMATCH: 'SIGNER_MISMATCH',
  ROLE_NOT_ALLOWED: 'ROLE_NOT_ALLOWED',
});

export const SIGNING_KEY_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  ROTATED: 'ROTATED',
  REVOKED: 'REVOKED',
});

const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{3,64}$/;

async function buildCustodyEventSignature(custodyEventHash, signer) {
  if (!signer?.privateKey || !KEY_ID_PATTERN.test(String(signer.keyId || ''))) {
    throw new Error('A signer needs a keyId (3-64 letters, digits, ".", "_" or "-"), a keyVersion and a privateKey.');
  }
  const keyVersion = Number(signer.keyVersion || 1);
  if (!Number.isInteger(keyVersion) || keyVersion < 1) throw new Error('signer.keyVersion must be a positive whole number.');
  return {
    algorithm: CUSTODY_SIGNATURE_ALGORITHM,
    keyId: String(signer.keyId),
    keyVersion,
    signedDigest: custodyEventHash,
    value: await signCustodyDigest(signer.privateKey, custodyEventHash),
  };
}

function normalizeSignerKey(key, index) {
  const where = `Trusted signer key #${index + 1}`;
  if (!key || typeof key !== 'object') throw new Error(`${where} must be an object.`);
  if (!KEY_ID_PATTERN.test(String(key.keyId || ''))) throw new Error(`${where} has an invalid keyId.`);
  const keyVersion = Number(key.keyVersion);
  if (!Number.isInteger(keyVersion) || keyVersion < 1) throw new Error(`${where} needs a positive whole keyVersion.`);
  const jwk = key.publicKeyJwk;
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) {
    throw new Error(`${where} needs an EC P-256 public key (JWK with kty, crv, x, y).`);
  }
  if (jwk.d) throw new Error(`${where} contains a private key. A trusted signer list holds public keys only.`);
  if (!ACTOR_ID_PATTERN.test(String(key.actorId || ''))) throw new Error(`${where} needs the signer's pseudonymous actorId.`);
  const roles = Array.isArray(key.roles) ? key.roles : [];
  if (roles.length === 0 || !roles.every((r) => Object.values(CUSTODY_ROLES).includes(r))) {
    throw new Error(`${where} needs one or more roles from: ${Object.values(CUSTODY_ROLES).join(', ')}.`);
  }
  const status = key.status || SIGNING_KEY_STATUS.ACTIVE;
  if (!Object.values(SIGNING_KEY_STATUS).includes(status)) throw new Error(`${where} has an unknown status.`);
  if (!isValidIso(String(key.validFrom || ''))) throw new Error(`${where} needs a validFrom date.`);
  if (key.validUntil && !isValidIso(String(key.validUntil))) throw new Error(`${where} has an invalid validUntil date.`);
  return {
    keyId: String(key.keyId),
    keyVersion,
    actorId: String(key.actorId),
    roles: [...roles],
    publicKeyJwk: { kty: 'EC', crv: 'P-256', x: String(jwk.x), y: String(jwk.y) },
    validFrom: new Date(key.validFrom).toISOString(),
    validUntil: key.validUntil ? new Date(key.validUntil).toISOString() : null,
    status,
    revokedAt: key.revokedAt ? new Date(key.revokedAt).toISOString() : null,
    revocationReason: key.revocationReason || null,
  };
}

/**
 * A versioned list of trusted public keys. Each key is bound to one pseudonymous actor id and to
 * the roles it may sign for. Throws on a malformed key, a duplicate keyId/keyVersion or a private key.
 */
export function createTrustedSignerRegistry(keys = [], { registryVersion = 1 } = {}) {
  if (!Array.isArray(keys)) throw new Error('A trusted signer registry is a list of keys.');
  const normalized = keys.map(normalizeSignerKey);
  const ids = new Set();
  for (const key of normalized) {
    const id = `${key.keyId}@${key.keyVersion}`;
    if (ids.has(id)) throw new Error(`Trusted signer key ${id} is listed twice.`);
    ids.add(id);
  }
  return Object.freeze({
    registryVersion: Number(registryVersion) || 1,
    keys: Object.freeze(normalized.map((k) => Object.freeze(k))),
  });
}

/**
 * Rotates a key: the active version becomes ROTATED and stops being valid at `rotatedAt`; a new
 * version with the new public key becomes ACTIVE. Events signed before the rotation still verify.
 */
export function rotateTrustedSigningKey(registry, { keyId, publicKeyJwk, rotatedAt = new Date().toISOString() } = {}) {
  const active = (registry?.keys || [])
    .filter((k) => k.keyId === keyId && k.status === SIGNING_KEY_STATUS.ACTIVE)
    .sort((a, b) => b.keyVersion - a.keyVersion)[0];
  if (!active) throw new Error(`No active key "${keyId}" to rotate.`);
  const at = new Date(rotatedAt).toISOString();
  const keys = registry.keys.map((k) => (k === active ? { ...k, status: SIGNING_KEY_STATUS.ROTATED, validUntil: at } : { ...k }));
  keys.push({
    ...active,
    keyVersion: Math.max(...registry.keys.filter((k) => k.keyId === keyId).map((k) => k.keyVersion)) + 1,
    publicKeyJwk,
    validFrom: at,
    validUntil: null,
    status: SIGNING_KEY_STATUS.ACTIVE,
    revokedAt: null,
    revocationReason: null,
  });
  return createTrustedSignerRegistry(keys, { registryVersion: registry.registryVersion + 1 });
}

/** Revokes a key version, for example after it leaked. Every signature by it stops being trusted. */
export function revokeTrustedSigningKey(registry, { keyId, keyVersion, revokedAt = new Date().toISOString(), reason = '' } = {}) {
  let found = false;
  const keys = (registry?.keys || []).map((k) => {
    if (k.keyId === keyId && k.keyVersion === Number(keyVersion)) {
      found = true;
      return { ...k, status: SIGNING_KEY_STATUS.REVOKED, revokedAt: new Date(revokedAt).toISOString(), revocationReason: reason || null };
    }
    return { ...k };
  });
  if (!found) throw new Error(`Key ${keyId}@${keyVersion} is not in the registry.`);
  return createTrustedSignerRegistry(keys, { registryVersion: registry.registryVersion + 1 });
}

/**
 * Checks one event's signature against a trusted signer registry. A TRUSTED result means the
 * holder of a listed key, bound to this actor id and role, signed this exact event. It does not
 * prove the person's legal identity or that the reported facts are true.
 */
export async function verifyCustodyEventSignature(event, registry) {
  const signature = event?.signature;
  if (!signature) return { status: SIGNATURE_STATUS.UNSIGNED };
  const ref = { keyId: signature.keyId || null, keyVersion: Number(signature.keyVersion) || null };
  if (signature.algorithm !== CUSTODY_SIGNATURE_ALGORITHM) return { status: SIGNATURE_STATUS.UNSUPPORTED_ALGORITHM, ...ref };
  const digest = await computeCustodyEventHash(event);
  if (signature.signedDigest !== digest || event.custodyEventHash !== digest) {
    return { status: SIGNATURE_STATUS.DIGEST_MISMATCH, ...ref };
  }
  const key = (registry?.keys || []).find((k) => k.keyId === ref.keyId && k.keyVersion === ref.keyVersion);
  if (!key) return { status: SIGNATURE_STATUS.UNKNOWN_KEY, ...ref };
  if (!(await verifyCustodyDigestSignature(key.publicKeyJwk, digest, signature.value))) {
    return { status: SIGNATURE_STATUS.INVALID_SIGNATURE, ...ref };
  }
  if (key.status === SIGNING_KEY_STATUS.REVOKED) return { status: SIGNATURE_STATUS.REVOKED_KEY, ...ref };
  const at = Date.parse(event.timestamp);
  if (Date.parse(key.validFrom) > at || (key.validUntil && at >= Date.parse(key.validUntil))) {
    return { status: SIGNATURE_STATUS.KEY_NOT_VALID_AT_EVENT_TIME, ...ref };
  }
  if (key.actorId !== event.actorId) return { status: SIGNATURE_STATUS.SIGNER_MISMATCH, ...ref };
  const role = governanceOf(event)?.actorRole || null;
  if (role && !key.roles.includes(role)) return { status: SIGNATURE_STATUS.ROLE_NOT_ALLOWED, ...ref };
  return { status: SIGNATURE_STATUS.TRUSTED, ...ref, actorId: key.actorId, role };
}

/**
 * Checks every signature in a ledger. Unsigned events are counted, not failed, unless their type
 * is in `requireSignedEventTypes`. Any signature that is present but not TRUSTED is an error.
 */
export async function verifyCustodyLedgerSignatures(ledger = [], registry = null, { requireSignedEventTypes = [] } = {}) {
  const results = [];
  const errors = [];
  for (const ev of Array.isArray(ledger) ? ledger : []) {
    const result = await verifyCustodyEventSignature(ev, registry);
    results.push({ sequence: ev?.sequence, eventType: ev?.eventType, ...result });
    if (result.status !== SIGNATURE_STATUS.UNSIGNED && result.status !== SIGNATURE_STATUS.TRUSTED) {
      errors.push(`Custody event #${ev?.sequence} (${ev?.eventType}) signature: ${result.status}.`);
    }
    if (result.status === SIGNATURE_STATUS.UNSIGNED && requireSignedEventTypes.includes(ev?.eventType)) {
      errors.push(`Custody event #${ev?.sequence} (${ev?.eventType}) must be signed by a trusted key.`);
    }
  }
  const count = (status) => results.filter((r) => r.status === status).length;
  return {
    isValid: errors.length === 0,
    registryVersion: registry?.registryVersion ?? null,
    signedCount: results.length - count(SIGNATURE_STATUS.UNSIGNED),
    trustedCount: count(SIGNATURE_STATUS.TRUSTED),
    unsignedCount: count(SIGNATURE_STATUS.UNSIGNED),
    results,
    errors,
    notice: IDENTITY_AND_AUTHENTICITY_NOTICE,
  };
}

// ---------------------------------------------------------------------------
// RELIABILITY: STORAGE STATUS, BACKUP AND RECOVERY, RETRY, MANUAL FALLBACK
// ---------------------------------------------------------------------------

export const CUSTODY_PERSISTENCE_MODES = Object.freeze({
  LOCAL_STORAGE: 'LOCAL_STORAGE',
  CUSTOM_STORAGE: 'CUSTOM_STORAGE',
  MEMORY_ONLY: 'MEMORY_ONLY',
});

/**
 * Where custody events are being saved right now. MEMORY_ONLY is the degraded mode: events are
 * lost when the page closes, and the workspace asks the person to download a backup.
 */
export function getCustodyPersistenceStatus(customStorage = null) {
  let storage;
  try {
    storage = customStorage || (typeof window !== 'undefined' ? window.localStorage : null);
  } catch {
    storage = null;
  }
  if (!storage) {
    return {
      mode: CUSTODY_PERSISTENCE_MODES.MEMORY_ONLY,
      durable: false,
      message: 'No browser storage is available. Custody events are kept in memory only and are lost when this page closes. Download a custody backup.',
    };
  }
  const probeKey = '__civic_custody_probe__';
  try {
    storage.setItem(probeKey, '1');
    const ok = storage.getItem(probeKey) === '1';
    storage.removeItem(probeKey);
    if (ok) {
      return {
        mode: customStorage ? CUSTODY_PERSISTENCE_MODES.CUSTOM_STORAGE : CUSTODY_PERSISTENCE_MODES.LOCAL_STORAGE,
        durable: true,
        message: 'Custody events are saved in this browser on this device. Clearing browser data deletes them, so keep a backup.',
      };
    }
  } catch {
    // storage full or blocked: degraded mode below
  }
  return {
    mode: CUSTODY_PERSISTENCE_MODES.MEMORY_ONLY,
    durable: false,
    message: 'Browser storage is full or blocked, so new custody events cannot be saved. Download a custody backup now.',
  };
}

/** Asks the browser not to evict this site's storage under pressure (navigator.storage.persist). */
export async function requestPersistentCustodyStorage() {
  const manager = typeof navigator !== 'undefined' ? navigator.storage : null;
  if (!manager?.persist) return { supported: false, persisted: false };
  try {
    const already = manager.persisted ? await manager.persisted() : false;
    return { supported: true, persisted: Boolean(already || (await manager.persist())) };
  } catch {
    return { supported: true, persisted: false };
  }
}

export const LEDGER_RELATIONS = Object.freeze({
  IDENTICAL: 'IDENTICAL',
  LOCAL_EMPTY: 'LOCAL_EMPTY',
  INCOMING_IS_NEWER: 'INCOMING_IS_NEWER',
  LOCAL_IS_NEWER: 'LOCAL_IS_NEWER',
  FORKED: 'FORKED',
});

/** Compares two copies of one bundle's ledger event by event (by custody event hash). */
export function compareCustodyLedgers(localLedger = [], incomingLedger = []) {
  const local = Array.isArray(localLedger) ? localLedger : [];
  const incoming = Array.isArray(incomingLedger) ? incomingLedger : [];
  let forkAtSequence = null;
  for (let i = 0; i < Math.min(local.length, incoming.length); i += 1) {
    if (local[i]?.custodyEventHash !== incoming[i]?.custodyEventHash) {
      forkAtSequence = i + 1;
      break;
    }
  }
  let relation;
  if (forkAtSequence !== null) relation = LEDGER_RELATIONS.FORKED;
  else if (local.length === incoming.length) relation = LEDGER_RELATIONS.IDENTICAL;
  else if (local.length === 0) relation = LEDGER_RELATIONS.LOCAL_EMPTY;
  else if (incoming.length > local.length) relation = LEDGER_RELATIONS.INCOMING_IS_NEWER;
  else relation = LEDGER_RELATIONS.LOCAL_IS_NEWER;
  return {
    relation,
    localCount: local.length,
    incomingCount: incoming.length,
    forkAtSequence,
    localHead: local[local.length - 1]?.custodyEventHash || null,
    incomingHead: incoming[incoming.length - 1]?.custodyEventHash || null,
  };
}

export const CUSTODY_BACKUP_TYPE = 'CIVIC_EVIDENCE_CUSTODY_LEDGER_BACKUP';

/** A ledger-only backup (no evidence files), small enough to keep next to the bundle archive. */
export function createCustodyLedgerBackup(bundleId, customStorage = null) {
  const ledger = getCustodyLedger(bundleId, customStorage);
  const backup = {
    backupType: CUSTODY_BACKUP_TYPE,
    backupVersion: '1.0.0',
    custodySchemaVersion: CUSTODY_SCHEMA_VERSION,
    bundleId,
    createdAt: new Date().toISOString(),
    eventCount: ledger.length,
    headHash: ledger[ledger.length - 1]?.custodyEventHash || GENESIS_PREV_HASH,
    ledger,
    notice: IDENTITY_AND_AUTHENTICITY_NOTICE,
  };
  return {
    backup,
    jsonString: JSON.stringify(backup, null, 2),
    fileName: `custody-ledger-${bundleId}-${ledger.length}-events.json`,
  };
}

/**
 * Restores a ledger backup after verifying it against the bundle. Only restores when this device
 * has no ledger or an older copy of the same chain; a newer or forked local ledger is never
 * overwritten (the result says which, for a manual decision). Records a VERIFIED event afterwards.
 */
export async function restoreCustodyLedgerFromBackup(
  jsonString,
  { actorId = 'anonymous_local', scopeUserId = null, bundle = null, customStorage = null } = {}
) {
  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    return { restored: false, reason: 'INVALID_JSON' };
  }
  if (parsed?.backupType !== CUSTODY_BACKUP_TYPE || !parsed.bundleId || !Array.isArray(parsed.ledger)) {
    return { restored: false, reason: 'NOT_A_CUSTODY_BACKUP' };
  }
  const target = bundle || getBundleById(parsed.bundleId, scopeUserId || actorId, customStorage);
  if (!target) return { restored: false, reason: 'BUNDLE_NOT_FOUND' };
  const verification = await verifyCustodyLedger(target, parsed.ledger);
  const head = parsed.ledger[parsed.ledger.length - 1]?.custodyEventHash || GENESIS_PREV_HASH;
  if (!verification.isValid || (parsed.headHash && parsed.headHash !== head)) {
    return { restored: false, reason: 'BACKUP_FAILED_VERIFICATION', verification };
  }
  const comparison = compareCustodyLedgers(getCustodyLedger(parsed.bundleId, customStorage), parsed.ledger);
  const refusals = {
    [LEDGER_RELATIONS.IDENTICAL]: 'ALREADY_UP_TO_DATE',
    [LEDGER_RELATIONS.LOCAL_IS_NEWER]: 'LOCAL_IS_NEWER',
    [LEDGER_RELATIONS.FORKED]: 'LEDGER_FORK',
  };
  if (refusals[comparison.relation]) {
    return { restored: false, reason: refusals[comparison.relation], comparison, verification };
  }

  const all = readAllLedgers(customStorage);
  all[parsed.bundleId] = parsed.ledger;
  writeAllLedgers(all, customStorage);
  if (compareCustodyLedgers(getCustodyLedger(parsed.bundleId, customStorage), parsed.ledger).relation !== LEDGER_RELATIONS.IDENTICAL) {
    throw new CustodyPersistenceError('The restored custody ledger could not be saved on this device.');
  }
  const custodyEvent = await recordCustodyEvent({
    bundleId: parsed.bundleId,
    eventType: T.VERIFIED,
    actorId: actorId || 'anonymous_local',
    rationale: `Restored ${parsed.ledger.length} custody events from a verified backup`,
    metadata: { restoredFromBackup: true, restoredEventCount: parsed.ledger.length, backupCreatedAt: parsed.createdAt || null },
    customStorage,
  });
  return { restored: true, reason: null, comparison, verification, custodyEvent };
}

const RETRYABLE_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Verifies a bundle with the server endpoint, retrying network errors, 408, 425, 429 and 5xx with
 * exponential backoff (honouring Retry-After). Verification is read-only, so retries are safe.
 * When the server stays unavailable, the same checks run on this device instead
 * (`mode: 'LOCAL_FALLBACK'`, `degraded: true`). Other answers (200, 400, 413, 422) are final.
 */
export async function verifyBundleWithServerFallback({
  manifest,
  custodyLedger = [],
  enclosedFiles = null,
  endpoint = '/api/verifiable-evidence-bundles',
  fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null,
  maxAttempts = 3,
  baseDelayMs = 500,
  maxDelayMs = 5000,
  sleep = defaultSleep,
} = {}) {
  const body = JSON.stringify({ manifest, custodyLedger, ...(enclosedFiles ? { enclosedFiles } : {}) });
  const attempts = [];
  if (typeof fetchImpl === 'function') {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      let retryAfterSeconds = NaN;
      try {
        const response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: withCsrfHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'same-origin',
          body,
        });
        let payload = null;
        try {
          payload = await response.json();
        } catch {
          payload = null;
        }
        attempts.push({ attempt, outcome: `HTTP_${response.status}` });
        if (!RETRYABLE_HTTP_STATUS.has(response.status) && payload && typeof payload === 'object') {
          return { mode: 'SERVER', degraded: false, httpStatus: response.status, attempts, result: payload };
        }
        retryAfterSeconds = Number(response.headers?.get?.('Retry-After'));
      } catch {
        attempts.push({ attempt, outcome: 'NETWORK_ERROR' });
      }
      if (attempt < maxAttempts) {
        const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
        await sleep(retryAfterSeconds > 0 ? Math.min(maxDelayMs, retryAfterSeconds * 1000) : backoff);
      }
    }
  }

  const rawFiles = {};
  for (const [key, value] of Object.entries(enclosedFiles || {})) rawFiles[key] = value?.payload || value;
  const verification = await verifyBundleIntegrity(manifest, rawFiles);
  const ledger = Array.isArray(custodyLedger) ? custodyLedger : [];
  const custodyVerification = ledger.length > 0 ? await verifyCustodyLedger(manifest, ledger, { includeGovernance: true }) : null;
  return {
    mode: 'LOCAL_FALLBACK',
    degraded: true,
    httpStatus: null,
    attempts,
    result: {
      verified: verification.isValid && (custodyVerification ? custodyVerification.isValid : true),
      status: verification.status,
      errors: verification.errors,
      warnings: verification.warnings,
      custodyVerification,
      governanceVerification: custodyVerification?.governance || null,
      disclaimer: STATUTORY_EVIDENCE_DISCLAIMER,
      identityNotice: IDENTITY_AND_AUTHENTICITY_NOTICE,
    },
  };
}

/** Custody steps that may be copied in from a paper custody form. */
export const MANUAL_EVENT_TYPES = Object.freeze([T.CAPTURED, T.ANNOTATED, T.TRANSFORMED, T.EXPORTED, T.IMPORTED, T.VERIFIED]);

const PAPER_REFERENCE_PATTERN = /^[A-Za-z0-9/._-]{3,40}$/;

/**
 * Manual fallback: copies a step from a paper custody form into the ledger once the app is
 * usable again. The event is marked `metadata.manualFallback` with the form reference and the
 * time written on paper; the event's own timestamp stays the time it was typed in. Copying the
 * same form line twice returns the first event (default idempotency key).
 */
export async function recordManualCustodyEntry({
  bundleId,
  entryId = null,
  eventType,
  actorId,
  rationale = '',
  paperReference,
  observedAt,
  scopeUserId = null,
  idempotencyKey = null,
  customStorage = null,
} = {}) {
  const actor = normalizeActorId(actorId, 'actorId');
  if (!MANUAL_EVENT_TYPES.includes(eventType)) {
    throw new CustodyGovernanceError(
      'INVALID_EVENT_TYPE',
      'Only capture, annotation, transformation, export, import and verification steps can be copied from paper. Consent, review, correction and deletion have their own forms.'
    );
  }
  if (!PAPER_REFERENCE_PATTERN.test(String(paperReference || ''))) {
    throw new CustodyGovernanceError('INVALID_PAPER_REFERENCE', 'The paper form reference must be 3-40 letters, digits, "/", ".", "_" or "-".');
  }
  if (!isValidIso(String(observedAt || '')) || Date.parse(observedAt) > Date.now() + 5 * 60 * 1000) {
    throw new CustodyGovernanceError('INVALID_OBSERVED_AT', 'The time written on the paper form must be a valid date that is not in the future.');
  }
  if (String(rationale || '').trim().length < MIN_REASON_LENGTH) {
    throw new CustodyGovernanceError('REASON_REQUIRED', 'Describe what the paper record says.');
  }
  const bundle = loadBundleForGovernance(bundleId, scopeUserId || actor, customStorage);
  const entry = entryId ? findEntryOrThrow(bundle, entryId) : null;
  return recordCustodyEvent({
    bundleId,
    entryId,
    eventType,
    actorId: actor,
    rationale,
    originalHash: entry?.entryHash || null,
    resultingHash: entry?.entryHash || null,
    metadata: {
      manualFallback: {
        paperReference: String(paperReference),
        observedAt: new Date(observedAt).toISOString(),
        transcribedAt: new Date().toISOString(),
        transcribedBy: actor,
      },
    },
    idempotencyKey: idempotencyKey || `manual:${eventType}:${entryId || 'bundle'}:${String(paperReference).replace(/\//g, '.')}`,
    customStorage,
  });
}
