import { withApiErrorContract } from './errorContract.js';
/**
 * api/import-batches.js
 * Server-side endpoint for the staged civic dataset import console.
 *
 * Supports:
 *  - CSV and JSON uploads
 *  - Schema mapping and field validation
 *  - Dry-run previews with valid/invalid/duplicate classification
 *  - Approval and batch rollback
 *  - Rollback snapshot management
 *
 * Enforces:
 *  - Rate limiting per IP
 *  - Zero PII: Rejects submissions containing personal identifiers
 *  - File size limits
 *  - Row count limits
 *  - Method-based routing (GET for listing/preview, POST for actions)
 *  - Authentication & authorization via Clerk roles
 *  - Deterministic error codes for UI translation
 */

import { createRateLimiter, createSingleFlight } from './abuseGuard.js';
import { withRequestSecurity } from './requestSecurity.js';
import importValidationService, {
  detectImportFormat,
  csvToImportRecords,
  jsonToImportRecords,
  buildImportPreview,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
} from '../../src/services/importValidationService.js';
import { importBatchService } from '../../src/services/importBatchService.js';
import { checkPermission, getCurrentActor, setCurrentActor } from '../../src/services/accessControl.js';
import { MOCK_SERVICES } from '../../src/data/services.js';

const rateLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 1000 });
const singleFlight = createSingleFlight();

const getRequestActor = (req) => {
  if (req.user && typeof req.user === 'object') {
    return {
      id: req.user.id || 'user',
      role: String(req.user.role || 'citizen').trim(),
      username: req.user.username || req.user.email || 'Maintainer',
    };
  }
  const roleHeader = req.headers?.['x-user-role'] ?? req.headers?.['x-actor-role'];
  if (!roleHeader) return null;
  return {
    id: String(req.headers?.['x-user-id'] || req.headers?.['x-actor-id'] || 'api-user'),
    role: String(roleHeader).trim(),
    username: String(req.headers?.['x-user-name'] || 'Maintainer'),
  };
};

/**
 * Main handler for import batches API.
 * Routes based on HTTP method and action.
 * Exported as default for Vercel serverless function integration.
 */
async function handler(req, res) {
  res.setHeader('content-type', 'application/json; charset=utf-8');

  // 1. Rate Limiting
  const ip =
    req.headers['x-forwarded-for']?.split(',')?.[0]?.trim() ||
    req.headers['x-real-ip'] ||
    req.socket?.remoteAddress ||
    '127.0.0.1';

  const { allowed, retryAfterSeconds } = rateLimiter.take(ip);
  if (!allowed) {
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
      ok: false,
      error: 'Submission rate limit exceeded. Please wait before submitting another import.',
      retryAfterSeconds,
    });
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('allow', 'GET, POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed. Use GET or POST.' });
  }

  // 2. Maintainer Authorization (services.import)
  const actor = getRequestActor(req);
  const perm = checkPermission('services.import', actor);
  if (perm === 'unauthenticated') {
    return res.status(401).json({
      ok: false,
      error: 'unauthorized',
      message: 'Authentication required for service directory import operations.',
    });
  }
  if (perm !== 'ok') {
    return res.status(403).json({
      ok: false,
      error: 'forbidden',
      message: 'Import actions are restricted to authorized maintainers.',
    });
  }

  // 3. Body Parsing & Single-Flight execution
  const body = req.body || {};
  const flightKey = `${ip}:${body.batchId || 'any'}`;

  return singleFlight.run(flightKey, async () => {
    const previousActor = getCurrentActor();
    setCurrentActor(actor);
    try {
      // 4. Route based on method
      if (req.method === 'GET') {
        try {
          const batches = importBatchService.listBatches();
          return res.status(200).json({
            ok: true,
            batches,
          });
        } catch {
          return res.status(500).json({
            ok: false,
            error: 'Failed to retrieve import batches',
          });
        }
      }

      // POST: Process import operations
      const action = body.action; // upload, preview, execute, approve, rollback, create-snapshot

      switch (action) {
        case 'upload': {
          return _handleUpload(req, res, ip, body);
        }

        case 'preview': {
          return _handlePreview(res, body);
        }

        case 'execute': {
          return _handleExecute(res, body);
        }

        case 'approve': {
          return _handleApprove(res, body, actor);
        }

        case 'create-snapshot': {
          return _handleCreateSnapshot(res, body);
        }

        case 'rollback': {
          return _handleRollback(res, body);
        }

        default: {
          return res.status(400).json({
            ok: false,
            error: `Unknown action: ${action}`,
          });
        }
      }
    } catch (err) {
      logError(err);
      return res.status(500).json({
        ok: false,
        error: 'An unexpected error occurred during the import operation',
      });
    } finally {
      setCurrentActor(previousActor);
    }
  });
}

/** Handle CSV/JSON upload - create a new batch */
function _handleUpload(req, res, ip, body) {
  const { fileText, fileName } = body;

  if (!fileText || typeof fileText !== 'string') {
    return res.status(400).json({
      ok: false,
      error: 'No file content provided',
    });
  }

  if (!fileName || typeof fileName !== 'string') {
    return res.status(400).json({
      ok: false,
      error: 'No file name provided',
    });
  }

  // Check file size
  const fileSize = new Blob([fileText]).size;
  if (fileSize > MAX_IMPORT_BYTES) {
    return res.status(400).json({
      ok: false,
      error: `File is larger than ${MAX_IMPORT_BYTES / 1024} KB limit`,
    });
  }

  // Detect format and parse
  const format = detectImportFormat(fileName, fileText);
  const preview = buildImportPreview(fileText, { fileName, existingServices: MOCK_SERVICES });
  if (preview.fileErrors.length > 0) {
    return res.status(400).json({
      ok: false,
      error: preview.fileErrors[0],
      fileErrors: preview.fileErrors,
    });
  }
  if (preview.total === 0) {
    return res.status(400).json({
      ok: false,
      error: 'No service records found in the file',
    });
  }
  if (preview.total > MAX_IMPORT_ROWS) {
    return res.status(400).json({
      ok: false,
      error: `File has ${preview.total} records; the limit is ${MAX_IMPORT_ROWS} per import`,
    });
  }

  // Create a new import batch
  const createResult = importBatchService.createBatch({
    title: `Import from ${fileName}`,
    sourceFile: fileName,
    sourceFormat: format,
  });

  if (!createResult.ok) {
    return res.status(500).json({
      ok: false,
      error: 'Failed to create import batch',
    });
  }

  const batch = createResult.batch;
  const records = format === 'json' ? jsonToImportRecords(fileText) : csvToImportRecords(fileText);

  // Add all records to the batch as rows
  for (const { row, raw } of records) {
    importBatchService.addRow(batch.id, {
      rowNumber: row,
      source: format,
      rawData: raw,
      status: 'pending',
    });
  }

  // Update batch status
  importBatchService.updateBatchStatus(batch.id, 'uploaded', {
    approvalEvent: {
      action: 'uploaded',
      batchId: batch.id,
      notes: `Uploaded ${records.length} records from ${fileName}`,
      actor: 'system',
    },
  });

  return res.status(201).json({
    ok: true,
    batchId: batch.id,
    format,
    totalRecords: records.length,
    preview,
    rowsAdded: records.length,
  });
}

/** Handle preview action - dry-run validation */
function _handlePreview(res, body) {
  const { fileName = '', fileText } = body;

  if (!fileText || typeof fileText !== 'string') {
    return res.status(400).json({
      ok: false,
      error: 'No file content provided for preview',
    });
  }

  const preview = buildImportPreview(fileText, { fileName, existingServices: MOCK_SERVICES });

  if (preview.fileErrors.length > 0) {
    return res.status(400).json({
      ok: false,
      error: 'File validation failed',
      fileErrors: preview.fileErrors,
    });
  }

  if (preview.total === 0) {
    return res.status(400).json({
      ok: false,
      error: 'No service records found in the file',
    });
  }

  return res.status(200).json({
    ok: true,
    preview,
  });
}

/** Handle execute import - accept valid records after confirmation */
async function _handleExecute(res, body) {
  const { batchId, previewReport, confirmed } = body;
  if (!confirmed) {
    return res.status(400).json({
      ok: false,
      error: 'Explicit confirmation is required before applying valid import records',
    });
  }

  const batches = importBatchService.listBatches();
  const batch = batches.find((b) => b.id === batchId);
  if (!batch) {
    return res.status(404).json({
      ok: false,
      error: 'Batch not found',
    });
  }

  const report = previewReport || { fileName: batch.sourceFile || '', valid: [], invalid: [], duplicates: [] };
  const result = importValidationService.executeImport(report, batchId);

  return res.status(result.ok ? 200 : 400).json({
    ok: result.ok,
    imported: result.imported,
    invalid: result.invalid,
    duplicates: result.duplicates,
    batch: result.batch,
    error: result.error,
    message: result.message,
  });
}

/** Handle approve batch action */
async function _handleApprove(res, body, actor) {
  const { batchId, notes } = body;

  const result = await importBatchService.updateBatchStatus(batchId, 'approved', {
    approvalEvent: {
      action: 'approved',
      batchId,
      notes: notes || 'Import batch approved for publication',
      actor: actor?.username || 'maintainer',
    },
  });

  return res.status(result.ok ? 200 : 400).json({
    ok: result.ok,
    batch: result.batch,
    message: result.message,
  });
}

/** Handle create snapshot action */
async function _handleCreateSnapshot(res, body) {
  const { batchId } = body;
  const batch = importBatchService.getBatch(batchId);
  if (!batch) {
    return res.status(404).json({
      ok: false,
      error: 'Batch not found',
    });
  }

  const result = await importBatchService.createRollbackSnapshot({
    batchId,
    snapshotType: 'post_validation',
    title: `Snapshot before ${new Date().toLocaleDateString()}`,
    description: `Automated snapshot taken before modification. ${batch.validRows || 0} valid rows, ${batch.invalidRows || 0} invalid rows`,
    rowCount: (batch.validRows || 0) + (batch.invalidRows || 0),
    fieldMappings: batch.fieldMappings || [],
  });
  return res.status(200).json({
    ok: result.ok,
    snapshot: result.snapshot,
  });
}

/** Handle rollback snapshot action */
async function _handleRollback(res, body) {
  const { snapshotId } = body;

  const result = await importBatchService.rollbackToSnapshot(snapshotId);

  return res.status(result.ok ? 200 : 400).json({
    ok: result.ok,
    batch: result.batch,
    snapshot: result.snapshot,
    message: result.message,
  });
}

/** Log errors (placeholder for structured logging) */
const logError = (err) => {
  console.error('[import-batches] Error:', err);
};
export default withApiErrorContract(withRequestSecurity(handler, { allowMissingOrigin: true }));
