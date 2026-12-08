/**
 * Geospatial jurisdiction resolver with boundary version history (#2834).
 *
 * Resolves a reported location to a ward and department using VERSIONED polygons,
 * an uncertainty buffer and a user correction route, and keeps every boundary
 * version so an old decision can be re-checked against the boundary that applied
 * at the time.
 *
 * It is a pure in-process library. Output is advisory: only a clear, inside-the-
 * polygon, outside-the-buffer match is `confident`; everything else asks for human
 * confirmation. Nothing here routes a complaint on its own.
 *
 *  - Polygons are rings of [lng, lat] in WGS84 with optional holes. Ring edges are
 *    treated as straight lines in lng/lat space. Rings that cross the antimeridian
 *    are rejected (documented limitation).
 *  - Distances to edges use a local equirectangular projection around the query
 *    point, accurate to well under a metre for the sizes involved (wards).
 *  - The registry is append-only: publishing a new version closes the previous one
 *    at the new version's `effectiveFrom`; a rollback publishes a NEW version that
 *    copies an older one.
 *
 * Boundary data in tests is SYNTHETIC (invented squares). No real boundary is shipped.
 */

export const SCHEMA_VERSION = 'jurisdiction-boundary/1';
export const RESOLVER_VERSION = '1.0.0';

export const DEFAULTS = Object.freeze({
  minBufferM: 15,
  maxBufferM: 5000,
  maxVertices: 20000,
  logPrecisionDeg: 0.01,
  maxCandidates: 5,
});

export class JurisdictionError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'JurisdictionError';
    this.code = code;
  }
}

const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LNG_EQ = 111320;
const RAD = Math.PI / 180;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;

export function isValidLatLng(lat, lng) {
  return isNum(lat) && isNum(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/* ---------------------------------------------------------------- geometry */

function project(lat0, lng0) {
  const kx = M_PER_DEG_LNG_EQ * Math.cos(lat0 * RAD);
  return ([lng, lat]) => [(lng - lng0) * kx, (lat - lat0) * M_PER_DEG_LAT];
}

function ringBBox(ring) {
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of ring) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return { minLng, maxLng, minLat, maxLat };
}

function pointSegDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Ray casting on one ring in lng/lat space. Boundary points are reported by distance, not here. */
function inRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segmentsCross(p1, p2, p3, p4) {
  const d = (a, b, c) => (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1]);
  const d1 = d(p3, p4, p1);
  const d2 = d(p3, p4, p2);
  const d3 = d(p1, p2, p3);
  const d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
}

function validateRing(ring, label) {
  if (!Array.isArray(ring) || ring.length < 4) throw new JurisdictionError(`${label} needs at least 4 points (closed).`, 'invalid_polygon');
  for (const pt of ring) {
    if (!Array.isArray(pt) || pt.length !== 2 || !isValidLatLng(pt[1], pt[0])) {
      throw new JurisdictionError(`${label} has an invalid [lng, lat] point.`, 'invalid_polygon');
    }
  }
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) throw new JurisdictionError(`${label} is not closed.`, 'invalid_polygon');
  const bb = ringBBox(ring);
  if (bb.maxLng - bb.minLng > 180) throw new JurisdictionError(`${label} spans more than 180 degrees of longitude (antimeridian rings are not supported).`, 'invalid_polygon');
  if (Math.abs(ringArea(ring)) < 1e-12) throw new JurisdictionError(`${label} has zero area.`, 'invalid_polygon');
  const n = ring.length - 1;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsCross(ring[i], ring[i + 1], ring[j], ring[j + 1])) throw new JurisdictionError(`${label} crosses itself.`, 'invalid_polygon');
    }
  }
}

/** Validates a polygon: outer ring first, then optional holes. Returns a frozen copy with its bbox. */
export function normalizePolygon(rings) {
  if (!Array.isArray(rings) || rings.length === 0) throw new JurisdictionError('A polygon needs an outer ring.', 'invalid_polygon');
  const vertices = rings.reduce((s, r) => s + (Array.isArray(r) ? r.length : 0), 0);
  if (vertices > DEFAULTS.maxVertices) throw new JurisdictionError('Polygon has too many vertices.', 'invalid_polygon');
  rings.forEach((r, i) => validateRing(r, i === 0 ? 'Outer ring' : `Hole ${i}`));
  const copy = rings.map((r) => r.map(([x, y]) => [x, y]));
  return { rings: copy, bbox: ringBBox(copy[0]) };
}

/** Ring test with holes, ignoring the edge tie. */
function insideRings(lng, lat, poly) {
  if (!inRing(lng, lat, poly.rings[0])) return false;
  for (let i = 1; i < poly.rings.length; i += 1) if (inRing(lng, lat, poly.rings[i])) return false;
  return true;
}

/** Inside test with holes. Points exactly on an edge count as inside. */
export function pointInPolygon(lng, lat, poly) {
  return insideRings(lng, lat, poly) || distanceToPolygonEdgeM(lng, lat, poly) === 0;
}

/** Shortest distance in metres from a point to any ring edge of the polygon. */
export function distanceToPolygonEdgeM(lng, lat, poly) {
  const to = project(lat, lng);
  const p = [0, 0];
  let best = Infinity;
  for (const ring of poly.rings) {
    let prev = to(ring[0]);
    for (let i = 1; i < ring.length; i += 1) {
      const cur = to(ring[i]);
      const d = pointSegDist(p, prev, cur);
      if (d < best) best = d;
      prev = cur;
    }
  }
  return best;
}

/* -------------------------------------------------------------- audit chain */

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

/** Tamper-evident (not cryptographic) digest. */
export function chainDigest(text) {
  return hash32(text, 0x811c9dc5).toString(16).padStart(8, '0') + hash32(text, 0x9747b28c).toString(16).padStart(8, '0');
}

export const ROLE_PERMISSIONS = Object.freeze({
  service: ['resolve'],
  citizen: ['resolve', 'correct'],
  boundary_admin: ['publish', 'rollback', 'snapshot', 'resolve', 'purge'],
  officer: ['review', 'resolve'],
  auditor: ['export'],
});
const can = (actor, perm) => Boolean(actor && ROLE_PERMISSIONS[actor.role]?.includes(perm));

const toTime = (v) => (v === undefined || v === null ? null : Date.parse(v));

/* ----------------------------------------------------------------- registry */

/**
 * Creates the boundary registry and resolver.
 * Boundary version fields: boundaryId, version (integer, assigned), wardId, wardName,
 * department, polygon, effectiveFrom, effectiveTo (assigned when superseded), source
 * (free text, who published it and from which document), status.
 */
export function createJurisdictionRegistry(options = {}) {
  const now = options.now ?? (() => new Date().toISOString());
  const config = { ...DEFAULTS, ...options };
  const versions = new Map(); // boundaryId -> [version records], ascending
  const events = [];
  const corrections = new Map();
  const overrides = new Map(); // caseRef -> accepted correction
  let seq = 0;
  let registryRevision = 0;

  function log(type, actor, detail = {}) {
    const prev = events.length ? events[events.length - 1].digest : 'genesis';
    const body = { seq: (seq += 1), at: now(), type, actorId: actor?.id ?? 'system', actorRole: actor?.role ?? 'system', detail };
    events.push({ ...body, prev, digest: chainDigest(prev + JSON.stringify(body)) });
  }
  const deny = (actor, action) => {
    log('access_denied', actor, { action });
    throw new JurisdictionError('Not permitted.', 'forbidden');
  };

  function addVersion(actor, input, action, extra = {}) {
    if (!input || typeof input !== 'object') throw new JurisdictionError('Boundary input is required.');
    const { boundaryId, wardId, department, source } = input;
    for (const [k, v] of Object.entries({ boundaryId, wardId, department })) {
      if (typeof v !== 'string' || !ID_RE.test(v)) throw new JurisdictionError(`${k} must be 1-64 characters of letters, digits, dot, dash or underscore.`);
    }
    if (typeof source !== 'string' || source.trim().length < 5) throw new JurisdictionError('A source description of at least 5 characters is required.');
    const effectiveFrom = toTime(input.effectiveFrom);
    if (effectiveFrom === null || Number.isNaN(effectiveFrom)) throw new JurisdictionError('effectiveFrom must be an ISO date string.');
    const polygon = normalizePolygon(input.polygon);
    const list = versions.get(boundaryId) ?? [];
    const last = list[list.length - 1];
    if (last && effectiveFrom <= Date.parse(last.effectiveFrom)) throw new JurisdictionError('effectiveFrom must be after the current version.', 'out_of_order');
    if (last) last.effectiveTo = new Date(effectiveFrom).toISOString();
    const record = {
      schemaVersion: SCHEMA_VERSION,
      boundaryId,
      version: list.length + 1,
      wardId,
      wardName: typeof input.wardName === 'string' ? input.wardName.slice(0, 120) : wardId,
      department,
      polygon,
      effectiveFrom: new Date(effectiveFrom).toISOString(),
      effectiveTo: null,
      source: source.trim().slice(0, 300),
      publishedBy: actor.id,
      publishedAt: now(),
      ...extra,
    };
    list.push(record);
    versions.set(boundaryId, list);
    registryRevision += 1;
    log(action, actor, { boundaryId, version: record.version, wardId, effectiveFrom: record.effectiveFrom, vertices: polygon.rings.reduce((s, r) => s + r.length, 0) });
    return summary(record);
  }

  const summary = (r) => ({
    boundaryId: r.boundaryId, version: r.version, wardId: r.wardId, wardName: r.wardName, department: r.department,
    effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo, source: r.source, rollbackOf: r.rollbackOf ?? null,
  });

  function activeAt(timeMs) {
    const out = [];
    for (const list of versions.values()) {
      for (const v of list) {
        const from = Date.parse(v.effectiveFrom);
        const to = v.effectiveTo ? Date.parse(v.effectiveTo) : Infinity;
        if (timeMs >= from && timeMs < to) out.push(v);
      }
    }
    return out;
  }

  const api = {
    publishBoundary(actor, input) {
      if (!can(actor, 'publish')) deny(actor, 'publish');
      return addVersion(actor, input, 'boundary_published');
    },

    /** Re-publishes an older version as a NEW version; history is never edited. */
    rollbackBoundary(actor, boundaryId, toVersion, effectiveFrom, reason) {
      if (!can(actor, 'rollback')) deny(actor, 'rollback');
      const list = versions.get(boundaryId);
      const target = list?.find((v) => v.version === toVersion);
      if (!target) throw new JurisdictionError('Boundary version not found.', 'not_found');
      if (typeof reason !== 'string' || reason.trim().length < 10) throw new JurisdictionError('A reason of at least 10 characters is required.');
      return addVersion(actor, {
        boundaryId, wardId: target.wardId, wardName: target.wardName, department: target.department,
        polygon: target.polygon.rings, effectiveFrom, source: `rollback to v${toVersion}: ${reason.trim().slice(0, 200)}`,
      }, 'boundary_rolled_back', { rollbackOf: toVersion });
    },

    history(boundaryId) {
      return (versions.get(boundaryId) ?? []).map(summary);
    },

    /**
     * Resolves a location. `accuracyM` is the reported GPS accuracy; the buffer is
     * max(accuracyM, minBufferM). `at` selects the boundary versions in force at that
     * time (default now), which is how an old decision is re-checked.
     */
    resolve(actor, query) {
      if (!can(actor, 'resolve')) deny(actor, 'resolve');
      const { lat, lng } = query ?? {};
      if (!isValidLatLng(lat, lng)) throw new JurisdictionError('Invalid coordinates.');
      const accuracyM = query.accuracyM === undefined ? 0 : query.accuracyM;
      if (!isNum(accuracyM) || accuracyM < 0) throw new JurisdictionError('accuracyM must be a non-negative number.');
      const atMs = query.at === undefined ? Date.parse(now()) : Date.parse(query.at);
      if (Number.isNaN(atMs)) throw new JurisdictionError('at must be an ISO date string.');
      const bufferM = Math.min(config.maxBufferM, Math.max(config.minBufferM, accuracyM));
      const meta = {
        schemaVersion: SCHEMA_VERSION,
        resolverVersion: RESOLVER_VERSION,
        registryRevision,
        evaluatedAt: new Date(atMs).toISOString(),
        bufferM,
        advisory: true,
        autoActionTaken: false,
      };

      const live = activeAt(atMs);
      if (live.length === 0) {
        log('resolve_unavailable', actor, { cell: coarse(lat, lng, config.logPrecisionDeg) });
        return {
          ...meta, status: 'unavailable', candidates: [], needsHumanConfirmation: true, route: 'manual_triage',
          explanation: 'No boundary data was in force for that date, so the location cannot be matched. Please choose the ward yourself or ask the office; a person will confirm.',
        };
      }

      const kLat = bufferM / M_PER_DEG_LAT;
      const kLng = bufferM / (M_PER_DEG_LNG_EQ * Math.max(0.01, Math.cos(lat * RAD)));
      const candidates = [];
      for (const v of live) {
        const bb = v.polygon.bbox;
        if (lat < bb.minLat - kLat || lat > bb.maxLat + kLat || lng < bb.minLng - kLng || lng > bb.maxLng + kLng) continue;
        const edgeM = distanceToPolygonEdgeM(lng, lat, v.polygon);
        const inside = edgeM === 0 || insideRings(lng, lat, v.polygon);
        if (!inside && edgeM > bufferM) continue;
        candidates.push({
          boundaryId: v.boundaryId, boundaryVersion: v.version, wardId: v.wardId, wardName: v.wardName, department: v.department,
          inside, edgeDistanceM: Math.round(edgeM * 10) / 10, withinBuffer: edgeM <= bufferM,
        });
      }
      candidates.sort((a, b) => Number(b.inside) - Number(a.inside) || a.edgeDistanceM - b.edgeDistanceM || (a.boundaryId < b.boundaryId ? -1 : 1));
      const top = candidates.slice(0, config.maxCandidates);

      const insideOnes = candidates.filter((c) => c.inside);
      let status;
      let explanation;
      if (candidates.length === 0) {
        status = 'no_match';
        explanation = 'The location is outside every ward boundary, even allowing for GPS accuracy. A person will confirm the right office.';
      } else if (insideOnes.length > 1) {
        status = 'overlap';
        explanation = 'The location falls inside more than one boundary. That is a data problem, so a person must decide.';
      } else if (candidates.length === 1 && insideOnes.length === 1 && insideOnes[0].edgeDistanceM > bufferM) {
        status = 'confident';
        explanation = `The location is inside ${insideOnes[0].wardName}, ${Math.round(insideOnes[0].edgeDistanceM)} m from the nearest edge. This is a suggestion; you can correct it.`;
      } else {
        status = 'ambiguous';
        explanation = 'The location is close to a ward boundary, so more than one ward is possible. Please check the suggested wards and confirm.';
      }
      log('resolved', actor, { status, cell: coarse(lat, lng, config.logPrecisionDeg), candidates: top.map((c) => `${c.boundaryId}@v${c.boundaryVersion}`) });
      return { ...meta, status, candidates: top, needsHumanConfirmation: status !== 'confident', explanation };
    },

    /** A citizen or officer proposes a different ward for a case. It does not change any boundary. */
    submitCorrection(actor, caseRef, proposedWardId, reason) {
      if (!can(actor, 'correct')) deny(actor, 'correct');
      if (typeof caseRef !== 'string' || !ID_RE.test(caseRef)) throw new JurisdictionError('caseRef has an invalid format.');
      if (typeof proposedWardId !== 'string' || !ID_RE.test(proposedWardId)) throw new JurisdictionError('proposedWardId has an invalid format.');
      if (typeof reason !== 'string' || reason.trim().length < 10) throw new JurisdictionError('A reason of at least 10 characters is required.');
      const id = `cor-${String(corrections.size + 1).padStart(4, '0')}`;
      corrections.set(id, { id, caseRef, proposedWardId, reason: reason.replace(/[0-9]{5,}/g, '[number]').slice(0, 500), submittedBy: actor.id, submittedAt: now(), status: 'pending' });
      log('correction_submitted', actor, { id, caseRef, proposedWardId });
      return { id, status: 'pending' };
    },

    reviewCorrection(actor, id, accept, rationale) {
      if (!can(actor, 'review')) deny(actor, 'review');
      const c = corrections.get(id);
      if (!c) throw new JurisdictionError('Correction not found.', 'not_found');
      if (c.status !== 'pending') throw new JurisdictionError('Correction already reviewed.', 'bad_state');
      if (c.submittedBy === actor.id) deny(actor, 'review_own_correction');
      if (typeof rationale !== 'string' || rationale.trim().length < 10) throw new JurisdictionError('A rationale of at least 10 characters is required.');
      c.status = accept ? 'accepted' : 'rejected';
      c.reviewedBy = actor.id;
      if (accept) overrides.set(c.caseRef, { wardId: c.proposedWardId, correctionId: id });
      log('correction_reviewed', actor, { id, accepted: Boolean(accept) });
      return { ...c };
    },

    /** Deletes reviewed corrections (and their overrides) older than `maxAgeDays`. Pending ones are kept. */
    purgeReviewedCorrections(actor, maxAgeDays) {
      if (!can(actor, 'purge')) deny(actor, 'purge');
      if (!isNum(maxAgeDays) || maxAgeDays < 0) throw new JurisdictionError('maxAgeDays must be a non-negative number.');
      const cutoff = Date.parse(now()) - maxAgeDays * 86400000;
      let removed = 0;
      for (const [id, c] of corrections) {
        if (c.status !== 'pending' && Date.parse(c.submittedAt) < cutoff) {
          corrections.delete(id);
          if (overrides.get(c.caseRef)?.correctionId === id) overrides.delete(c.caseRef);
          removed += 1;
        }
      }
      log('corrections_purged', actor, { removed, maxAgeDays });
      return { removed };
    },

    /** The accepted human override for a case, if any. Callers prefer it over the automatic result. */
    overrideFor(caseRef) {
      return overrides.get(caseRef) ?? null;
    },

    /** Snapshot for last-known-good fallback and offline use. */
    exportSnapshot(actor) {
      if (!can(actor, 'snapshot')) deny(actor, 'snapshot');
      const data = JSON.stringify([...versions.entries()]);
      log('snapshot_exported', actor, { registryRevision });
      return { schemaVersion: SCHEMA_VERSION, registryRevision, data, digest: chainDigest(data) };
    },

    importSnapshot(actor, snapshot) {
      if (!can(actor, 'snapshot')) deny(actor, 'snapshot');
      if (!snapshot || snapshot.schemaVersion !== SCHEMA_VERSION || chainDigest(String(snapshot.data)) !== snapshot.digest) {
        log('snapshot_rejected', actor, {});
        throw new JurisdictionError('Snapshot failed its integrity check.', 'bad_snapshot');
      }
      const entries = JSON.parse(snapshot.data);
      for (const [, list] of entries) for (const v of list) normalizePolygon(v.polygon.rings);
      versions.clear();
      for (const [k, list] of entries) versions.set(k, list);
      registryRevision = snapshot.registryRevision;
      log('snapshot_imported', actor, { registryRevision });
    },

    exportAudit(actor) {
      if (!can(actor, 'export')) deny(actor, 'export');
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

    stats: () => ({ boundaries: versions.size, versions: [...versions.values()].reduce((s, l) => s + l.length, 0), registryRevision }),
  };
  return api;
}

/** Rounds a coordinate to a coarse grid for logs so the exact location is never stored. */
function coarse(lat, lng, step) {
  const r = (v) => (Math.round(v / step) * step).toFixed(2);
  return `${r(lat)},${r(lng)}`;
}

/**
 * Tries the primary registry and falls back to a last-known-good registry when the
 * primary throws (for example a failed load). The result says which one answered.
 */
export function resolveWithFallback(actor, query, primary, fallback, retries = 1) {
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return { ...primary.resolve(actor, query), source: 'primary' };
    } catch (err) {
      if (err instanceof JurisdictionError && err.code !== 'unexpected') throw err;
      lastError = err;
    }
  }
  if (fallback) return { ...fallback.resolve(actor, query), source: 'fallback', degraded: true, primaryError: String(lastError?.message ?? 'unknown').slice(0, 100) };
  throw lastError;
}
