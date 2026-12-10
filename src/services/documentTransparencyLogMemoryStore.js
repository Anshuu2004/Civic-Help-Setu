/**
 * In-memory storage for the document transparency log workflow (#2757).
 *
 * Same interface as FirestoreDocumentLogStore in api/_lib/documentTransparencyLogStore.js.
 * Used by tests, local development and the in-browser demo. Data is lost when the
 * process or tab ends. It is never used in production (the API answers 503 instead).
 *
 * Records are append-only: `appendRecord` accepts only the next sequence number, so two
 * writers cannot both append at the same position (the loser gets `conflict` and resyncs).
 */

export class LogStoreError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'LogStoreError';
    this.code = code;
  }
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const MAX_AUDIT = 5000;

/** Shape checks shared by both stores, so a bad record never reaches storage. */
export function assertRecordShape(record) {
  const okShape =
    record &&
    Number.isInteger(record.seq) &&
    record.seq >= 0 &&
    record.entry &&
    typeof record.entry.type === 'string' &&
    typeof record.by === 'string' &&
    Number.isFinite(record.loggedAt) &&
    typeof record.leafHash === 'string' &&
    typeof record.issuerId === 'string';
  if (!okShape) throw new LogStoreError('bad_record');
}

export function assertCheckpointShape(signed) {
  const h = signed && signed.head;
  const okShape = h && typeof h.logId === 'string' && Number.isInteger(h.size) && typeof h.rootHash === 'string' && Number.isFinite(h.at) && typeof h.keyId === 'string' && typeof signed.signature === 'string';
  if (!okShape) throw new LogStoreError('bad_checkpoint');
}

/** A newer head must not be smaller or older than the latest stored one. */
export const checkpointGoesBack = (latest, signed) => Boolean(latest && (signed.head.size < latest.head.size || signed.head.at < latest.head.at));

export function createMemoryDocumentLogStore() {
  const records = [];
  const checkpoints = [];
  const audit = [];
  return {
    mode: 'memory',

    async getMeta() {
      return { size: records.length, checkpointCount: checkpoints.length };
    },

    async readRecords(fromSeq, limit) {
      return records.slice(fromSeq, fromSeq + limit).map(clone);
    },

    async appendRecord(record) {
      assertRecordShape(record);
      if (record.seq !== records.length) throw new LogStoreError('conflict');
      records.push(clone(record));
    },

    async listRecords({ issuerId = null, before = null, limit = 50 } = {}) {
      const out = [];
      for (let i = records.length - 1; i >= 0 && out.length < limit; i -= 1) {
        const r = records[i];
        if (before !== null && r.seq >= before) continue;
        if (issuerId && r.issuerId !== issuerId) continue;
        out.push(clone(r));
      }
      return out;
    },

    async latestCheckpoint() {
      return checkpoints.length ? clone(checkpoints[checkpoints.length - 1]) : null;
    },

    async listCheckpoints(from, limit) {
      return checkpoints.slice(from, from + limit).map(clone);
    },

    async appendCheckpoint(signed) {
      assertCheckpointShape(signed);
      const latest = checkpoints.length ? checkpoints[checkpoints.length - 1] : null;
      if (checkpointGoesBack(latest, signed)) return { stored: false, latest: clone(latest) };
      const index = checkpoints.length;
      checkpoints.push({ index, head: clone(signed.head), signature: signed.signature });
      return { stored: true, index };
    },

    async appendAudit(event) {
      audit.push(clone(event));
      if (audit.length > MAX_AUDIT) audit.shift();
    },

    async listAudit({ limit = 100 } = {}) {
      return audit.slice(-limit).reverse().map(clone);
    },
  };
}
