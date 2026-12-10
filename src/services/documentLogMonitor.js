/**
 * Consistency and staleness checks between two views of the document transparency log
 * (#2757): the primary log and an independent read-only mirror, or two monitors.
 *
 * Uses the core's own `verifySignedHead` and `verifyConsistency`
 * (src/services/documentTransparencyLogService.js). Pure: the caller fetches the heads and
 * the consistency proof, so the same check runs in the citizen page, in tests and in
 * scripts/document-log-monitor.mjs.
 *
 * Outcomes:
 *   consistent    same tree, or the older head is a proven prefix of the newer one and
 *                 neither view is older than allowed
 *   lagging       one view is behind by more entries or time than allowed, but consistent
 *   stale         a head is older than maxHeadAgeMs (a revocation could be hidden)
 *   inconsistent  the two views cannot both be honest: a fork, or a newer head that is not
 *                 an extension of the older one. Never "the document is forged".
 *   unverifiable  a signature, key or proof could not be checked
 */
import { DEFAULT_CONFIG, verifyConsistency, verifySignedHead } from './documentTransparencyLogService.js';

export const MONITOR_DEFAULTS = Object.freeze({ maxHeadAgeMs: DEFAULT_CONFIG.maxHeadAgeMs, maxLagEntries: 1000, maxLagMs: 6 * 3600 * 1000 });

/**
 * primary, mirror: signed heads { head, signature }.
 * proof: consistency path between the smaller and the larger size (from the larger view),
 *        or null when the sizes are equal.
 */
export async function compareTreeHeads({ primary, mirror, proof = null, keyring, now = Date.now(), options = {}, verifier } = {}) {
  const cfg = { ...MONITOR_DEFAULTS, ...options };
  const problems = [];
  const result = (status, extra = {}) => ({ status, problems, ...extra });
  for (const [name, signed] of [['primary', primary], ['mirror', mirror]]) {
    const check = await verifySignedHead(signed, keyring, verifier);
    if (!check.ok) problems.push(`${name}_${check.reason}`);
  }
  if (problems.length) return result('unverifiable');
  const p = primary.head;
  const m = mirror.head;
  if (p.logId !== m.logId) return result('inconsistent', { problems: ['different_log'] });

  const lagEntries = Math.abs(p.size - m.size);
  if (p.size === m.size) {
    if (p.rootHash !== m.rootHash) return result('inconsistent', { problems: ['fork_same_size'], lagEntries });
  } else {
    const older = p.size < m.size ? p : m;
    const newer = p.size < m.size ? m : p;
    const path = proof && Array.isArray(proof.path) ? proof.path : null;
    if (!path) return result('unverifiable', { problems: ['consistency_proof_missing'], lagEntries });
    if (!verifyConsistency(older.size, newer.size, older.rootHash, newer.rootHash, path)) return result('inconsistent', { problems: ['fork_not_an_extension'], lagEntries });
  }

  const ages = { primaryAgeMs: now - p.at, mirrorAgeMs: now - m.at };
  if (ages.primaryAgeMs > cfg.maxHeadAgeMs) problems.push('primary_stale');
  if (ages.mirrorAgeMs > cfg.maxHeadAgeMs) problems.push('mirror_stale');
  if (ages.primaryAgeMs < -5 * 60 * 1000 || ages.mirrorAgeMs < -5 * 60 * 1000) problems.push('head_from_future');
  if (problems.length) return result('stale', { lagEntries, ...ages });
  if (m.size < p.size && (lagEntries > cfg.maxLagEntries || p.at - m.at > cfg.maxLagMs)) return result('lagging', { problems: ['mirror_behind'], lagEntries, ...ages });
  if (p.size < m.size) return result('lagging', { problems: ['primary_behind_mirror'], lagEntries, ...ages });
  return result('consistent', { lagEntries, ...ages });
}

/**
 * Fetch both heads and the needed proof through two clients with `head()` and
 * `consistency(from, to)` methods, then compare. Network failures give `unreachable`.
 */
export async function checkViewConsistency({ primaryClient, mirrorClient, keyring, now = Date.now(), options = {} }) {
  const [p, m] = await Promise.all([primaryClient.head(), mirrorClient.head()]);
  if (!p || !p.ok) return { status: 'unreachable', problems: ['primary_unreachable'] };
  if (!m || !m.ok) return { status: 'unreachable', problems: ['mirror_unreachable'] };
  const primary = p.signedHead;
  const mirror = m.signedHead;
  let proof = null;
  if (primary.head.size !== mirror.head.size) {
    const larger = primary.head.size > mirror.head.size ? primaryClient : mirrorClient;
    const from = Math.min(primary.head.size, mirror.head.size);
    const to = Math.max(primary.head.size, mirror.head.size);
    const c = await larger.consistency(from, to);
    proof = c && c.ok ? c : null;
  }
  return compareTreeHeads({ primary, mirror, proof, keyring, now, options });
}
