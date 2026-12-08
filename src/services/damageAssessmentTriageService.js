/**
 * Disaster damage assessment triage with satellite and field evidence fusion (#2837).
 *
 * Combines AUTHORIZED satellite-derived change layers and field observations to rank
 * zones for INSPECTION. It shows confidence, an uncertainty range and the dates of
 * every source, and requires a human inspector to validate a zone before the result
 * counts as validated.
 *
 * It never decides compensation or any benefit for a person or household. Zones are
 * areas, not people or addresses. Output carries `compensationDecision:
 * 'never_automated'` and nothing in this module can change that.
 *
 * Pure in-process library: no imagery, no model weights and no network. Satellite input
 * is a per-zone change score that an authorized pipeline has already produced; field
 * input is a severity class plus photo DIGESTS (hashes), never the photos.
 * Weights in DEFAULT_CONFIG are SYNTHETIC starting values that a deployment must tune
 * and validate against surveyed events.
 */

export const SCHEMA_VERSION = 'damage-triage/1';

export class TriageError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'TriageError';
    this.code = code;
  }
}

export const SEVERITY = Object.freeze({ none: 0, minor: 0.25, moderate: 0.5, severe: 0.75, destroyed: 1 });
export const SAT_KINDS = Object.freeze(['optical_change', 'sar_change', 'flood_extent']);

export const DEFAULT_CONFIG = Object.freeze({
  version: 1,
  satWeight: 0.4,
  fieldWeight: 0.6,
  satHalfLifeDays: 7,
  fieldHalfLifeDays: 3,
  conflictGap: 0.4,
  damageShare: 0.7,
  exposureShare: 0.3,
  confidenceHigh: 0.6,
  confidenceMedium: 0.35,
  retentionDays: 180,
  maxEvidencePerZone: 200,
});

const ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const HEX_RE = /^[0-9a-f]{8,64}$/;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const DAY = 86400000;

function hash32(text, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return h >>> 0;
}
/** Tamper-evident (not cryptographic) digest for the audit chain. */
export function chainDigest(text) {
  return hash32(text, 0x811c9dc5).toString(16).padStart(8, '0') + hash32(text, 0x9747b28c).toString(16).padStart(8, '0');
}

export const ROLE_PERMISSIONS = Object.freeze({
  gateway: ['ingest_satellite'],
  field_collector: ['add_field'],
  inspector: ['validate', 'view'],
  supervisor: ['resolve_review', 'view'],
  planner: ['view'],
  resident: ['request_review'],
  admin: ['configure', 'register', 'authorize_source', 'purge', 'view'],
  auditor: ['export'],
});
const can = (actor, perm) => Boolean(actor && ROLE_PERMISSIONS[actor.role]?.includes(perm));

/** Creates a triage workspace for one disaster event. */
export function createDamageTriage(options = {}) {
  const now = options.now ?? (() => new Date().toISOString());
  const event = options.event;
  if (!event || !ID_RE.test(String(event.eventId ?? '')) || Number.isNaN(Date.parse(event.startedAt))) {
    throw new TriageError('event needs a safe eventId and an ISO startedAt.');
  }
  const eventStart = Date.parse(event.startedAt);
  const configs = [{ ...DEFAULT_CONFIG, ...(options.config ?? {}) }];
  let cfg = configs[0];
  const zones = new Map();
  const sources = new Map();
  const layers = new Map(); // zoneId -> []
  const layerIds = new Set();
  const field = new Map(); // zoneId -> []
  const fieldIds = new Set();
  const validations = new Map();
  const reviews = new Map();
  const events = [];
  const counters = { satAccepted: 0, satRejected: 0, fieldAccepted: 0, fieldRejected: 0 };
  let seq = 0;

  const nowMs = () => Date.parse(now());
  function log(type, actor, detail = {}) {
    const prev = events.length ? events[events.length - 1].digest : 'genesis';
    const body = { seq: (seq += 1), at: now(), type, actorId: actor?.id ?? 'system', actorRole: actor?.role ?? 'system', detail };
    events.push({ ...body, prev, digest: chainDigest(prev + JSON.stringify(body)) });
  }
  const need = (actor, perm) => {
    if (!can(actor, perm)) {
      log('access_denied', actor, { action: perm });
      throw new TriageError('Not permitted.', 'forbidden');
    }
  };
  const text = (v, min, max = 400) => {
    if (typeof v !== 'string' || v.trim().length < min) throw new TriageError(`A text of at least ${min} characters is required.`);
    return v.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, '[redacted]').replace(/\d{5,}/g, '[number]').slice(0, max);
  };
  const getZone = (id) => {
    const z = zones.get(id);
    if (!z) throw new TriageError('Zone not found.', 'not_found');
    return z;
  };

  /** Fused estimate for one zone. Pure function of stored evidence and config. */
  function assessZone(z) {
    const t = nowMs();
    const sats = layers.get(z.zoneId) ?? [];
    const flds = field.get(z.zoneId) ?? [];

    let sq = 0;
    let sSum = 0;
    for (const l of sats) {
      const age = Math.max(0, (t - Date.parse(l.capturedAt)) / DAY);
      const fresh = 0.5 ** (age / cfg.satHalfLifeDays);
      const resQ = l.resolutionM <= 10 ? 1 : l.resolutionM >= 100 ? 0.3 : 1 - (0.7 * (l.resolutionM - 10)) / 90;
      const cloudQ = l.kind === 'sar_change' ? 1 : 1 - l.cloudCover;
      const q = fresh * resQ * cloudQ;
      sq += q;
      sSum += q * l.changeScore;
    }
    const satScore = sq > 0 ? sSum / sq : null;
    const satStrength = clamp01(sq);

    // per collector, keep the strongest weighted observation so one person cannot dominate
    const perCollector = new Map();
    for (const f of flds) {
      const age = Math.max(0, (t - Date.parse(f.capturedAt)) / DAY);
      const w = 0.5 ** (age / cfg.fieldHalfLifeDays) * (f.geoAccuracyM <= 20 ? 1 : 0.5);
      const cur = perCollector.get(f.collectorRef);
      if (!cur || w > cur.w) perCollector.set(f.collectorRef, { w, v: SEVERITY[f.severity] });
    }
    const obs = [...perCollector.values()];
    const fw = obs.reduce((a, o) => a + o.w, 0);
    const fieldScore = fw > 0 ? obs.reduce((a, o) => a + o.w * o.v, 0) / fw : null;
    const fieldStrength = clamp01(fw / 2);

    const ws = cfg.satWeight * satStrength;
    const wf = cfg.fieldWeight * fieldStrength;
    const flags = [];
    let fused = null;
    let strength = 0;
    if (ws + wf > 0) {
      fused = ((satScore ?? 0) * ws + (fieldScore ?? 0) * wf) / (ws + wf);
      strength = (ws + wf) / (cfg.satWeight + cfg.fieldWeight);
    }
    const both = satScore !== null && fieldScore !== null;
    const gap = both ? Math.abs(satScore - fieldScore) : 0;
    const agreement = both ? 1 - gap : 0.5;
    let confidence = clamp01(strength * (0.5 + 0.5 * agreement));
    if (satScore === null && fieldScore !== null) flags.push('field_only');
    if (satScore !== null && fieldScore === null) flags.push('satellite_only');
    if (both && gap > cfg.conflictGap) flags.push('sources_conflict');
    if (flds.length > 0 && perCollector.size < 2) flags.push('single_collector');
    const newest = (arr) => (arr.length ? arr.map((x) => x.capturedAt).sort().pop() : null);
    const v = validations.get(z.zoneId);
    let half = (1 - confidence) * 0.5;
    let severityEstimate = fused;
    let status = fused === null ? 'unassessed' : 'estimated';
    if (v) {
      severityEstimate = SEVERITY[v.severity];
      half = 0;
      confidence = 1;
      status = 'validated';
    }
    const lowBound = severityEstimate === null ? null : clamp01(severityEstimate - half);
    const highBound = severityEstimate === null ? null : clamp01(severityEstimate + half);
    const exposure = clamp01(0.25 * z.exposure.criticalFacilities + (z.exposure.vulnerableGroupsPresent ? 0.25 : 0) + 0.15 * z.exposure.populationBand);
    // precautionary: rank by the upper bound so an uncertain zone is not pushed down
    const damagePart = highBound === null ? 0 : highBound;
    let priority = Math.round(100 * (cfg.damageShare * damagePart + cfg.exposureShare * exposure));
    if (status === 'unassessed') priority = Math.round(100 * cfg.exposureShare * exposure * 0.5);
    const openReview = [...reviews.values()].some((r) => r.zoneId === z.zoneId && r.status === 'open');
    if (openReview) flags.push('reassessment_requested');
    const confBand = status === 'validated' ? 'validated' : confidence >= cfg.confidenceHigh ? 'high' : confidence >= cfg.confidenceMedium ? 'medium' : 'low';
    return {
      zoneId: z.zoneId, cell: z.cell, status, priority, confidence: round(confidence), confidenceBand: confBand,
      severityEstimate: severityEstimate === null ? null : round(severityEstimate),
      severityRange: lowBound === null ? null : { low: round(lowBound), high: round(highBound) },
      exposure: round(exposure),
      sources: {
        satellite: sats.map((l) => ({ layerId: l.layerId, sourceId: l.sourceId, kind: l.kind, capturedAt: l.capturedAt, changeScore: l.changeScore, cloudCover: l.cloudCover })),
        field: { observations: flds.length, collectors: perCollector.size, newest: newest(flds) },
        satelliteNewest: newest(sats),
      },
      components: { satelliteScore: satScore === null ? null : round(satScore), fieldScore: fieldScore === null ? null : round(fieldScore), satelliteStrength: round(satStrength), fieldStrength: round(fieldStrength) },
      flags,
      validation: v ? { severity: v.severity, by: v.by, at: v.at } : null,
      needsHumanValidation: status !== 'validated',
      explanation: explain(status, confBand, flags, priority),
      configVersion: cfg.version,
      advisory: true,
      compensationDecision: 'never_automated',
    };
  }

  const api = {
    registerZones(actor, list) {
      need(actor, 'register');
      if (!Array.isArray(list) || list.length === 0 || list.length > 5000) throw new TriageError('zones must be a list of 1 to 5000.');
      for (const z of list) {
        if (!z || !ID_RE.test(String(z.zoneId ?? ''))) throw new TriageError('zoneId has an invalid format.');
        if (zones.has(z.zoneId)) throw new TriageError(`Zone ${z.zoneId} already exists.`, 'duplicate');
        if (!isNum(z.lat) || !isNum(z.lng) || Math.abs(z.lat) > 90 || Math.abs(z.lng) > 180) throw new TriageError('Invalid zone location.');
        const ex = z.exposure ?? {};
        const crit = ex.criticalFacilities ?? 0;
        const pop = ex.populationBand ?? 0;
        if (!Number.isInteger(crit) || crit < 0 || crit > 100) throw new TriageError('criticalFacilities must be an integer 0-100.');
        if (!Number.isInteger(pop) || pop < 0 || pop > 3) throw new TriageError('populationBand must be an integer 0-3.');
        zones.set(z.zoneId, { zoneId: z.zoneId, cell: { lat: round(z.lat, 2), lng: round(z.lng, 2) }, exposure: { criticalFacilities: crit, populationBand: pop, vulnerableGroupsPresent: Boolean(ex.vulnerableGroupsPresent) } });
        layers.set(z.zoneId, []);
        field.set(z.zoneId, []);
      }
      log('zones_registered', actor, { count: list.length });
    },

    authorizeSource(actor, { sourceId, licenseRef, kinds }) {
      need(actor, 'authorize_source');
      if (!ID_RE.test(String(sourceId ?? ''))) throw new TriageError('sourceId has an invalid format.');
      if (typeof licenseRef !== 'string' || licenseRef.trim().length < 5) throw new TriageError('licenseRef (the authorization reference) is required.');
      if (!Array.isArray(kinds) || kinds.length === 0 || kinds.some((k) => !SAT_KINDS.includes(k))) throw new TriageError('kinds must be a non-empty list of known layer kinds.');
      sources.set(sourceId, { sourceId, licenseRef: licenseRef.slice(0, 120), kinds: [...kinds], authorizedBy: actor.id });
      log('source_authorized', actor, { sourceId, kinds });
    },

    ingestSatellite(actor, layer) {
      need(actor, 'ingest_satellite');
      const reject = (reason) => { counters.satRejected += 1; return { accepted: false, reason }; };
      const l = layer ?? {};
      const src = sources.get(l.sourceId);
      if (!src) return reject('source_not_authorized');
      if (!src.kinds.includes(l.kind)) return reject('kind_not_authorized');
      if (!ID_RE.test(String(l.layerId ?? ''))) return reject('bad_layer_id');
      if (layerIds.has(l.layerId)) return reject('duplicate');
      if (!zones.has(l.zoneId)) return reject('unknown_zone');
      const t = Date.parse(l.capturedAt);
      if (Number.isNaN(t)) return reject('bad_date');
      if (t < eventStart) return reject('predates_event');
      if (t > nowMs() + 300000) return reject('date_in_future');
      if (!isNum(l.changeScore) || l.changeScore < 0 || l.changeScore > 1) return reject('bad_change_score');
      if (!isNum(l.cloudCover) || l.cloudCover < 0 || l.cloudCover > 1) return reject('bad_cloud_cover');
      if (!isNum(l.resolutionM) || l.resolutionM <= 0 || l.resolutionM > 5000) return reject('bad_resolution');
      if (l.kind !== 'sar_change' && l.cloudCover > 0.9) return reject('too_cloudy');
      layerIds.add(l.layerId);
      layers.get(l.zoneId).push({ layerId: l.layerId, sourceId: l.sourceId, kind: l.kind, zoneId: l.zoneId, capturedAt: new Date(t).toISOString(), changeScore: l.changeScore, cloudCover: l.cloudCover, resolutionM: l.resolutionM });
      counters.satAccepted += 1;
      return { accepted: true };
    },

    /** Field evidence carries a severity class and photo digests only. Raw photos are refused. */
    addFieldEvidence(actor, ev) {
      need(actor, 'add_field');
      const reject = (reason) => { counters.fieldRejected += 1; return { accepted: false, reason }; };
      const e = ev ?? {};
      if (!ID_RE.test(String(e.evidenceId ?? ''))) return reject('bad_evidence_id');
      if (fieldIds.has(e.evidenceId)) return reject('duplicate');
      if (!zones.has(e.zoneId)) return reject('unknown_zone');
      if (!(e.severity in SEVERITY)) return reject('bad_severity');
      const t = Date.parse(e.capturedAt);
      if (Number.isNaN(t)) return reject('bad_date');
      if (t < eventStart) return reject('predates_event');
      if (t > nowMs() + 300000) return reject('date_in_future');
      const g = e.geoAccuracyM ?? 50;
      if (!isNum(g) || g < 0 || g > 100000) return reject('bad_geo_accuracy');
      const digests = e.photoDigests ?? [];
      if (!Array.isArray(digests) || digests.length > 10 || digests.some((d) => typeof d !== 'string' || !HEX_RE.test(d))) return reject('photos_must_be_hex_digests');
      if (Object.keys(e).some((k) => /^(photo|image|file|blob|data)$/i.test(k))) return reject('raw_media_not_accepted');
      if ((field.get(e.zoneId) ?? []).length >= cfg.maxEvidencePerZone) return reject('zone_evidence_cap');
      fieldIds.add(e.evidenceId);
      field.get(e.zoneId).push({
        evidenceId: e.evidenceId, zoneId: e.zoneId, collectorRef: actor.id, severity: e.severity, capturedAt: new Date(t).toISOString(),
        geoAccuracyM: g, photoDigests: [...digests], note: typeof e.note === 'string' && e.note.trim() ? text(e.note, 1, 200) : '',
      });
      counters.fieldAccepted += 1;
      return { accepted: true };
    },

    /** Ranked inspection list. Unassessed zones are listed, never hidden. */
    triage(actor, { limit = 50, minPriority = 0 } = {}) {
      need(actor, 'view');
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new TriageError('limit must be 1 to 1000.');
      const all = [...zones.values()].map(assessZone).filter((z) => z.priority >= minPriority);
      all.sort((a, b) => b.priority - a.priority || (a.status === 'unassessed') - (b.status === 'unassessed') || (a.zoneId < b.zoneId ? -1 : 1));
      log('triage_viewed', actor, { count: Math.min(limit, all.length) });
      return {
        schemaVersion: SCHEMA_VERSION, eventId: event.eventId, generatedAt: now(), configVersion: cfg.version,
        zones: all.slice(0, limit), total: all.length,
        notice: 'Ranking is for scheduling inspections only. It is not a damage finding and never decides compensation or any benefit.',
        compensationDecision: 'never_automated', advisory: true,
      };
    },

    zone(actor, zoneId) {
      need(actor, 'view');
      return assessZone(getZone(zoneId));
    },

    /** An inspector confirms the severity on site. A collector cannot validate a zone they reported on. */
    validateZone(actor, zoneId, severity, rationale) {
      need(actor, 'validate');
      getZone(zoneId);
      if (!(severity in SEVERITY)) throw new TriageError('Unknown severity.');
      if ((field.get(zoneId) ?? []).some((f) => f.collectorRef === actor.id)) {
        log('access_denied', actor, { action: 'validate_own_evidence' });
        throw new TriageError('Not permitted.', 'forbidden');
      }
      validations.set(zoneId, { severity, by: actor.id, at: now(), rationale: text(rationale, 10) });
      for (const r of reviews.values()) if (r.zoneId === zoneId && r.status === 'open') r.status = 'covered_by_validation';
      log('zone_validated', actor, { zoneId, severity });
      return assessZone(zones.get(zoneId));
    },

    /** A resident or community group asks for a zone to be looked at again. No personal data is taken. */
    requestReassessment(actor, zoneId, reason) {
      need(actor, 'request_review');
      getZone(zoneId);
      const id = `rev-${String(reviews.size + 1).padStart(4, '0')}`;
      reviews.set(id, { id, zoneId, reason: text(reason, 10), by: actor.id, status: 'open' });
      log('reassessment_requested', actor, { id, zoneId });
      return { id, status: 'open' };
    },

    /** A supervisor closes the request, optionally scheduling a re-inspection (which clears the validation). */
    resolveReassessment(actor, id, reinspect, rationale) {
      need(actor, 'resolve_review');
      const r = reviews.get(id);
      if (!r) throw new TriageError('Request not found.', 'not_found');
      if (r.status !== 'open') throw new TriageError('Request already resolved.', 'bad_state');
      r.note = text(rationale, 10);
      r.status = reinspect ? 'reinspection_scheduled' : 'closed_no_change';
      if (reinspect) validations.delete(r.zoneId);
      log('reassessment_resolved', actor, { id, reinspect: Boolean(reinspect) });
      return { ...r };
    },

    /** Versioned fusion settings. Changing them needs admin; the old versions stay for rollback. */
    setConfig(actor, changes, reason) {
      need(actor, 'configure');
      const why = text(reason, 10, 200);
      const allowed = ['satWeight', 'fieldWeight', 'satHalfLifeDays', 'fieldHalfLifeDays', 'conflictGap', 'damageShare', 'exposureShare', 'confidenceHigh', 'confidenceMedium'];
      for (const [k, v] of Object.entries(changes ?? {})) {
        if (!allowed.includes(k) || !isNum(v) || v < 0 || v > 1000) throw new TriageError(`Invalid setting ${k}.`);
      }
      const next = { ...cfg, ...changes, version: configs.length + 1 };
      if (next.satWeight + next.fieldWeight <= 0) throw new TriageError('Source weights cannot both be zero.');
      if (Math.abs(next.damageShare + next.exposureShare - 1) > 1e-9) throw new TriageError('damageShare and exposureShare must add up to 1.');
      configs.push(next);
      cfg = next;
      log('config_changed', actor, { version: next.version, keys: Object.keys(changes), reason: why });
      return next.version;
    },

    rollbackConfig(actor, version, reason) {
      need(actor, 'configure');
      const why = text(reason, 10, 200);
      const target = configs[version - 1];
      if (!target) throw new TriageError('Config version not found.', 'not_found');
      const next = { ...target, version: configs.length + 1 };
      configs.push(next);
      cfg = next;
      log('config_rolled_back', actor, { to: version, version: next.version, reason: why });
      return next.version;
    },

    /** Deletes field evidence (including photo digests) older than the retention period. */
    purgeOldEvidence(actor) {
      need(actor, 'purge');
      const cutoff = nowMs() - cfg.retentionDays * DAY;
      let removed = 0;
      for (const [zid, list] of field) {
        const keep = list.filter((f) => Date.parse(f.capturedAt) >= cutoff);
        removed += list.length - keep.length;
        field.set(zid, keep);
      }
      log('retention_purge', actor, { removed, retentionDays: cfg.retentionDays });
      return { removed };
    },

    exportAudit(actor) {
      need(actor, 'export');
      log('audit_exported', actor, { count: events.length });
      return events.map((e) => JSON.parse(JSON.stringify(e)));
    },

    verifyChain() {
      let prev = 'genesis';
      for (const e of events) {
        const { prev: p, digest, ...body } = e;
        if (p !== prev || chainDigest(prev + JSON.stringify(body)) !== digest) return { ok: false, brokenAt: e.seq };
        prev = digest;
      }
      return { ok: true, length: events.length };
    },

    metrics: () => ({ ...counters, zones: zones.size, sources: sources.size, configVersion: cfg.version }),
  };
  return api;
}

function explain(status, band, flags, priority) {
  if (status === 'unassessed') return 'No satellite or field evidence yet, so no damage estimate. The zone needs a survey.';
  const parts = [];
  if (status === 'validated') parts.push('An inspector has confirmed the severity on site.');
  else parts.push(`Estimated from the available evidence (confidence ${band}). An inspector must confirm it.`);
  if (flags.includes('sources_conflict')) parts.push('Satellite and field evidence disagree, so a person should look first.');
  if (flags.includes('field_only')) parts.push('No usable satellite layer yet.');
  if (flags.includes('satellite_only')) parts.push('No field report yet.');
  if (flags.includes('single_collector')) parts.push('Only one field reporter so far.');
  if (flags.includes('reassessment_requested')) parts.push('Residents have asked for a re-check.');
  parts.push(`Inspection priority ${priority} of 100. This is not a compensation decision.`);
  return parts.join(' ');
}
