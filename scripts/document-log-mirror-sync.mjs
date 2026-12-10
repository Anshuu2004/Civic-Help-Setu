/* global process */
/**
 * Pull a read-only mirror of the document transparency log up to date (#2757).
 *
 *   DOCUMENT_LOG_ID=<log id> FIREBASE_SERVICE_ACCOUNT=<mirror project's account> \
 *   DOCUMENT_LOG_PUBLIC_KEYRING='[...]' \
 *   node scripts/document-log-mirror-sync.mjs --primary https://example.org/api/document-verification
 *
 * Runs on the mirror operator's side, on a schedule, with the MIRROR's own Firestore and the
 * PUBLISHED public keyring. The mirror deployment serves the same read endpoints with
 * DOCUMENT_LOG_MODE=mirror (writes refused, no signing). New entries are stored only when the
 * primary's signed heads verify and their roots match the mirror's own replay of the whole
 * history; a rewritten history is reported as fork_detected and nothing is stored.
 *
 * Exit codes: 0 synced, 1 fork or bad checkpoint, 2 configuration or network problem.
 */
import { createKeyring } from '../src/services/documentTransparencyLogService.js';
import { DEFAULT_LOG_ID, syncMirrorFromPrimary } from '../src/services/documentVerificationWorkflow.js';
import { createHttpDocumentLogClient } from '../src/services/documentVerificationClient.js';
import { getProductionDocumentLogStore } from '../api/_lib/documentTransparencyLogStore.js';
import { parsePublicKeyring } from '../api/_lib/documentLogSigning.js';

const i = process.argv.indexOf('--primary');
const primary = i === -1 ? null : process.argv[i + 1];
if (!primary || !/^https?:\/\/\S+$/.test(primary)) {
  console.error('Usage: node scripts/document-log-mirror-sync.mjs --primary <url>');
  process.exit(64);
}
const parsed = parsePublicKeyring(process.env.DOCUMENT_LOG_PUBLIC_KEYRING);
if (!parsed.ok || !parsed.keys.length) {
  console.error('DOCUMENT_LOG_PUBLIC_KEYRING must hold the published keyring.');
  process.exit(2);
}

const client = createHttpDocumentLogClient({ baseUrl: primary.replace(/\/+$/, '') });
const unwrap = async (promise) => {
  const r = await promise;
  if (!r.ok) throw Object.assign(new Error(r.code), { code: r.code });
  return r;
};

try {
  const store = await getProductionDocumentLogStore();
  const result = await syncMirrorFromPrimary({
    store,
    logId: process.env.DOCUMENT_LOG_ID || DEFAULT_LOG_ID,
    keyring: createKeyring(parsed.keys),
    fetchCheckpoints: (from, limit) => unwrap(client.checkpoints(from, limit)),
    fetchEntries: (from, limit) => unwrap(client.exportPage(from, limit)),
  });
  console.log(JSON.stringify({ syncedAt: new Date().toISOString(), storage: store.mode, ...result }, null, 2));
  process.exit(result.ok ? 0 : 1);
} catch (err) {
  console.error(JSON.stringify({ ok: false, code: (err && err.code) || 'sync_failed' }));
  process.exit(2);
}
