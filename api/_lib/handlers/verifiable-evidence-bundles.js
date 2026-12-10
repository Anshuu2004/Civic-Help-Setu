/* global process */
/**
 * api/_lib/handlers/verifiable-evidence-bundles.js
 * Stateless server-side verification and schema validation endpoint
 * for Civic Verifiable Evidence Bundles (#1160).
 *
 * Allows third-party reviewers (ombudsmen, civic organizations, legal aid)
 * to verify evidence bundle manifests and attachment hashes via REST.
 *
 * Invariants:
 * - Rate limited & abuse protected.
 * - Zero storage of citizen evidence bytes on server.
 * - Strict validation against tampered hashes, broken chains, and clock skew.
 * - Explicit statutory disclaimer in all verification responses.
 *
 * Additions (#2766), all reported in extra response fields:
 * - `governanceVerification`: consent, review, appeal, correction and deletion rules over the
 *   enclosed custody ledger. `verified` keeps its meaning (integrity of manifest and chain).
 * - `signatureVerification`: custody event signatures checked against the trusted signer list in
 *   EVIDENCE_CUSTODY_TRUSTED_SIGNERS_JSON (public keys only). Without that list, signatures are
 *   counted but not trusted.
 * - `identityNotice`: a valid hash chain is not proof of who recorded an event or that it happened.
 * - Concurrent identical requests share one verification, and each caller gets its own response.
 */

import { createRateLimiter, createSingleFlight, clientKey } from '../abuseGuard.js';
import {
  BUNDLE_SCHEMA_VERSION,
  IDENTITY_AND_AUTHENTICITY_NOTICE,
  STATUTORY_EVIDENCE_DISCLAIMER,
  computeSha256Hex,
  verifyBundleIntegrity,
  validateBundleManifest,
} from '../../../src/data/verifiableEvidenceBundleContract.js';
import {
  CUSTODY_EVENT_TYPES,
  CUSTODY_SCHEMA_VERSION,
  GOVERNANCE_SCHEMA_VERSION,
  createTrustedSignerRegistry,
  verifyCustodyGovernance,
  verifyCustodyLedger,
  verifyCustodyLedgerSignatures,
  detectForbiddenPII,
} from '../../../src/services/evidenceCustodyLedgerExtension.js';

const MAX_PAYLOAD_STRING_LENGTH = 10 * 1024 * 1024; // 10 MB payload cap

export const TRUSTED_SIGNERS_ENV = 'EVIDENCE_CUSTODY_TRUSTED_SIGNERS_JSON';

/**
 * Reads the trusted signer list once. A missing list is NOT_CONFIGURED; a list that does not
 * parse is INVALID and no signature is trusted (it never falls back to trusting anything).
 */
export function loadTrustedSigners({ trustedSigners, env } = {}) {
  try {
    if (trustedSigners) {
      const registry = Array.isArray(trustedSigners) ? createTrustedSignerRegistry(trustedSigners) : trustedSigners;
      return { status: 'CONFIGURED', registry };
    }
    const raw = env?.[TRUSTED_SIGNERS_ENV];
    if (!raw || !String(raw).trim()) return { status: 'NOT_CONFIGURED', registry: null };
    const parsed = JSON.parse(raw);
    const keys = Array.isArray(parsed) ? parsed : parsed?.keys;
    return {
      status: 'CONFIGURED',
      registry: createTrustedSignerRegistry(keys, { registryVersion: parsed?.registryVersion || 1 }),
    };
  } catch {
    return { status: 'INVALID', registry: null };
  }
}

async function buildSignatureReport(ledger, signers) {
  if (signers.status === 'CONFIGURED') {
    return { trustedSigners: signers.status, ...(await verifyCustodyLedgerSignatures(ledger, signers.registry)) };
  }
  const signedCount = ledger.filter((ev) => ev && ev.signature).length;
  return {
    trustedSigners: signers.status,
    isValid: null,
    signedCount,
    trustedCount: 0,
    unsignedCount: ledger.length - signedCount,
    errors: [],
    notice: IDENTITY_AND_AUTHENTICITY_NOTICE,
  };
}

export function createVerifiableEvidenceBundlesHandler({
  rateLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 1000 }),
  singleFlight = createSingleFlight(),
  trustedSigners = null,
  env = process.env,
} = {}) {
  let signers = null;
  const getSigners = () => {
    if (!signers) signers = loadTrustedSigners({ trustedSigners, env });
    return signers;
  };

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, max-age=0');

    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Client-Version');
      return res.status(204).end();
    }

    // GET: Health and schema capabilities
    if (req.method === 'GET') {
      return res.status(200).json({
        service: 'civic-verifiable-evidence-verifier',
        status: 'OPERATIONAL',
        supportedSchemaVersions: [BUNDLE_SCHEMA_VERSION],
        custodySchemaVersion: CUSTODY_SCHEMA_VERSION,
        governanceSchemaVersion: GOVERNANCE_SCHEMA_VERSION,
        custodyEventTypes: Object.values(CUSTODY_EVENT_TYPES),
        trustedSigners: getSigners().status,
        disclaimer: STATUTORY_EVIDENCE_DISCLAIMER,
        identityNotice: IDENTITY_AND_AUTHENTICITY_NOTICE,
        documentationUrl: 'https://github.com/GoldRay19/Civic-Help-Setu/issues/1425',
      });
    }

    // POST: Verify bundle manifest & optional attachments
    if (req.method === 'POST') {
      const ip = clientKey(req.headers) || 'direct-client';
      const limitDecision = rateLimiter.take(ip);

      if (!limitDecision.allowed) {
        res.setHeader('Retry-After', String(limitDecision.retryAfterSeconds));
        return res.status(429).json({
          error: 'Too Many Requests',
          message: 'Rate limit exceeded. Please wait before submitting additional bundles.',
        });
      }

      const rawBody = req.body;
      if (!rawBody || typeof rawBody !== 'object') {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Request body must be a valid JSON object containing an evidence bundle or archive.',
        });
      }

      // Safety check on serialized payload size
      let serialized;
      try {
        serialized = JSON.stringify(rawBody);
        if (serialized.length > MAX_PAYLOAD_STRING_LENGTH) {
          return res.status(413).json({
            error: 'Payload Too Large',
            message: `Bundle payload exceeds maximum allowed size of ${Math.round(MAX_PAYLOAD_STRING_LENGTH / (1024 * 1024))} MB.`,
          });
        }
      } catch {
        return res.status(400).json({ error: 'Bad Request', message: 'Unable to serialize request body.' });
      }

      const manifest = rawBody.manifest || rawBody;
      const enclosedFiles = rawBody.enclosedFiles || {};
      const custodyLedger = Array.isArray(rawBody.custodyLedger) ? rawBody.custodyLedger : null;

      if (custodyLedger) {
        const pii = detectForbiddenPII(custodyLedger);
        if (pii) {
          return res.status(400).json({
            error: 'Privacy Policy Violation',
            message: `Custody ledger contains forbidden personal data (${pii.join(', ')}). Logs must exclude Aadhaar, PAN, and personal phone numbers.`,
            disclaimer: STATUTORY_EVIDENCE_DISCLAIMER,
          });
        }
      }

      const manifestValidation = validateBundleManifest(manifest);
      if (!manifestValidation.isValid) {
        return res.status(400).json({
          error: 'Schema Validation Failed',
          errors: manifestValidation.errors,
          disclaimer: STATUTORY_EVIDENCE_DISCLAIMER,
        });
      }

      // The key covers the whole body (manifest, files and custody ledger), so only identical
      // requests share a result. The shared work returns { status, body } and every caller writes
      // its own response: before #2766 the second caller's response was never sent.
      const bodyDigest = await computeSha256Hex(serialized);
      const idempotencyKey = `${manifest.bundleId || 'unknown'}:${bodyDigest}`;

      const outcome = await singleFlight.run(idempotencyKey, async () => {
        try {
          const rawFiles = {};
          Object.keys(enclosedFiles).forEach((k) => {
            rawFiles[k] = enclosedFiles[k].payload || enclosedFiles[k];
          });

          const verification = await verifyBundleIntegrity(manifest, rawFiles);
          const custodyVerification = custodyLedger
            ? await verifyCustodyLedger(manifest, custodyLedger)
            : null;
          const governanceVerification = custodyLedger ? verifyCustodyGovernance(manifest, custodyLedger) : null;
          const signatureVerification = custodyLedger ? await buildSignatureReport(custodyLedger, getSigners()) : null;

          const allValid = verification.isValid && (custodyVerification ? custodyVerification.isValid : true);

          const responsePayload = {
            success: allValid,
            verified: allValid,
            bundleId: manifest.bundleId,
            complaintId: manifest.complaintId,
            status: verification.status,
            chainState: manifest.chainState,
            checkedEntriesCount: verification.checkedEntriesCount,
            errors: verification.errors,
            warnings: verification.warnings,
            verifiedAt: verification.verifiedAt,
            custodyVerification,
            governanceValid: governanceVerification ? governanceVerification.isValid : null,
            governanceVerification,
            signatureVerification,
            disclaimer: STATUTORY_EVIDENCE_DISCLAIMER,
            identityNotice: IDENTITY_AND_AUTHENTICITY_NOTICE,
          };

          return { status: allValid ? 200 : 422, body: responsePayload };
        } catch (err) {
          return {
            status: 500,
            body: {
              error: 'Verification Execution Error',
              message: err.message || 'An error occurred during cryptographic verification.',
            },
          };
        }
      });

      return res.status(outcome.status).json(outcome.body);
    }

    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return res.status(405).json({ error: 'Method Not Allowed' });
  };
}

const handler = createVerifiableEvidenceBundlesHandler();

export default handler;
