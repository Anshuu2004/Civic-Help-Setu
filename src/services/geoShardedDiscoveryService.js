/**
 * Geo-sharded nearby-service discovery (#1240).
 *
 * A pure, in-process engine that indexes points (offices, facilities, services) in
 * an adaptive geohash trie and answers radius queries without scanning the whole
 * dataset.
 *
 *  - Cells are standard base-32 geohash cells. Precision (character count) is the
 *    "cell size ladder", see CELL_SIZE_LADDER.
 *  - The first `shardPrecision` characters of a geohash are the SHARD id. Shards are
 *    the unit of routing: a shard maps to nodes with rendezvous hashing.
 *  - Inside a shard, a leaf that holds more than `splitThreshold` points splits into
 *    up to 32 child cells (hot-shard / hot-cell mitigation). Sparse rural areas stay
 *    as a single leaf.
 *  - A radius query builds a latitude/longitude window around the query circle
 *    (antimeridian and pole aware), visits only the shards and cells that intersect
 *    the window, and applies an exact haversine filter. Recall is exact, it never
 *    depends on neighbour-cell heuristics.
 *  - Results are ranked by distance, then by id, and paged with a keyset cursor.
 *
 * Privacy: events passed to `onEvent` carry only a coarse cell (default precision 4,
 * about 39 km by 20 km) and never the raw coordinates. Cursors hold a distance and an
 * id, never a coordinate.
 *
 * No storage and no network access happens here. `searchDistributed` takes an
 * injectable `runShard` function so a real deployment can call remote nodes.
 */

export const EARTH_RADIUS_M = 6371000;

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
const BASE32_INDEX = Object.fromEntries([...BASE32].map((c, i) => [c, i]));
const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const EDGE_EPSILON_DEG = 1e-9;

/**
 * Cell size ladder, by geohash precision. Sizes are at the equator and shrink in
 * east-west width towards the poles.
 */
export const CELL_SIZE_LADDER = Object.freeze([
  { precision: 1, widthKm: 5000, heightKm: 5000 },
  { precision: 2, widthKm: 1250, heightKm: 625 },
  { precision: 3, widthKm: 156, heightKm: 156 },
  { precision: 4, widthKm: 39, heightKm: 19.5 },
  { precision: 5, widthKm: 4.9, heightKm: 4.9 },
  { precision: 6, widthKm: 1.2, heightKm: 0.61 },
  { precision: 7, widthKm: 0.153, heightKm: 0.153 },
  { precision: 8, widthKm: 0.038, heightKm: 0.019 },
  { precision: 9, widthKm: 0.0048, heightKm: 0.0048 },
]);

export const DEFAULT_CONFIG = Object.freeze({
  shardPrecision: 2,
  maxPrecision: 9,
  splitThreshold: 256,
  hotShardThreshold: 50000,
  maxFanout: 64,
  maxRadiusKm: 500,
  defaultLimit: 20,
  maxLimit: 100,
  logPrecision: 4,
});

export class GeoDiscoveryError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'GeoDiscoveryError';
    this.code = code;
  }
}

const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);

export function isValidLatLng(lat, lng) {
  return isFiniteNumber(lat) && isFiniteNumber(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/** Maps any longitude into [-180, 180). 180 and -180 are the same meridian. */
export function normalizeLng(lng) {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

/** Great-circle distance in metres (haversine). */
export function haversineMeters(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/* ------------------------------------------------------------------ geohash */

function gridSize(precision) {
  const totalBits = 5 * precision;
  const lngBits = Math.ceil(totalBits / 2);
  const latBits = Math.floor(totalBits / 2);
  return { lngBits, latBits, nx: 2 ** lngBits, ny: 2 ** latBits };
}

function cellIndices(lat, lng, precision) {
  const { nx, ny } = gridSize(precision);
  const ix = Math.min(nx - 1, Math.floor(((normalizeLng(lng) + 180) / 360) * nx));
  const iy = Math.min(ny - 1, Math.max(0, Math.floor(((lat + 90) / 180) * ny)));
  return { ix, iy };
}

function bitAt(value, bitFromMsb, width) {
  return Math.floor(value / 2 ** (width - 1 - bitFromMsb)) % 2;
}

function indicesToGeohash(ix, iy, precision) {
  const { lngBits, latBits } = gridSize(precision);
  let out = '';
  let chunk = 0;
  for (let i = 0; i < precision * 5; i += 1) {
    const bit = i % 2 === 0 ? bitAt(ix, i >> 1, lngBits) : bitAt(iy, i >> 1, latBits);
    chunk = chunk * 2 + bit;
    if (i % 5 === 4) {
      out += BASE32[chunk];
      chunk = 0;
    }
  }
  return out;
}

/** Standard geohash encoder. */
export function encodeGeohash(lat, lng, precision = 6) {
  if (!isValidLatLng(lat, lng)) throw new GeoDiscoveryError('Invalid coordinates.');
  if (!Number.isInteger(precision) || precision < 1 || precision > 12) {
    throw new GeoDiscoveryError('Geohash precision must be an integer from 1 to 12.');
  }
  const { ix, iy } = cellIndices(lat, lng, precision);
  return indicesToGeohash(ix, iy, precision);
}

/** Bounds of a geohash cell: { minLat, maxLat, minLng, maxLng }. */
export function decodeGeohashBounds(hash) {
  if (typeof hash !== 'string' || hash.length === 0) throw new GeoDiscoveryError('Invalid geohash.');
  let minLat = -90;
  let maxLat = 90;
  let minLng = -180;
  let maxLng = 180;
  let lngTurn = true;
  for (const ch of hash) {
    const v = BASE32_INDEX[ch];
    if (v === undefined) throw new GeoDiscoveryError(`Invalid geohash character "${ch}".`);
    for (let b = 4; b >= 0; b -= 1) {
      const bit = (v >> b) & 1;
      if (lngTurn) {
        const mid = (minLng + maxLng) / 2;
        if (bit) minLng = mid;
        else maxLng = mid;
      } else {
        const mid = (minLat + maxLat) / 2;
        if (bit) minLat = mid;
        else maxLat = mid;
      }
      lngTurn = !lngTurn;
    }
  }
  return { minLat, maxLat, minLng, maxLng };
}

/**
 * Snaps a coordinate to the centre of its geohash cell. Use it to minimise the
 * precision of a user location before it is used or stored.
 */
export function snapToCell(lat, lng, precision = 5) {
  const hash = encodeGeohash(lat, lng, precision);
  const b = decodeGeohashBounds(hash);
  return { lat: (b.minLat + b.maxLat) / 2, lng: (b.minLng + b.maxLng) / 2, cell: hash };
}

/* ------------------------------------------------------------ query window */

/**
 * Latitude/longitude window that fully contains the circle of `radiusM` around the
 * point. Longitude is returned as one or two intervals inside [-180, 180] so the
 * antimeridian never needs special handling by callers. A circle that touches a pole
 * covers every longitude.
 */
export function queryWindow(lat, lng, radiusM) {
  const r = radiusM / EARTH_RADIUS_M;
  const latRad = lat * RAD;
  const centreLng = normalizeLng(lng);
  const minLat = Math.max(-90, lat - r * DEG - EDGE_EPSILON_DEG);
  const maxLat = Math.min(90, lat + r * DEG + EDGE_EPSILON_DEG);
  const touchesPole = Math.abs(latRad) + r >= Math.PI / 2;
  let lngIntervals;
  if (touchesPole || r >= Math.PI / 2) {
    lngIntervals = [[-180, 180]];
  } else {
    const dLng = Math.asin(Math.min(1, Math.sin(r) / Math.cos(latRad))) * DEG + EDGE_EPSILON_DEG;
    if (dLng >= 180) {
      lngIntervals = [[-180, 180]];
    } else {
      const lo = centreLng - dLng;
      const hi = centreLng + dLng;
      if (lo < -180) lngIntervals = [[lo + 360, 180], [-180, hi]];
      else if (hi > 180) lngIntervals = [[lo, 180], [-180, hi - 360]];
      else lngIntervals = [[lo, hi]];
    }
  }
  return { minLat, maxLat, lngIntervals };
}

function windowIntersects(window, b) {
  if (b.maxLat < window.minLat || b.minLat > window.maxLat) return false;
  return window.lngIntervals.some(([a, z]) => b.minLng <= z && b.maxLng >= a);
}

/* ---------------------------------------------------------------- routing */

function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // murmur3 finaliser: plain FNV clusters on short, similar keys
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Deterministic shard to node assignment with rendezvous hashing. Returns up to
 * `replicas` node ids, primary first. Removing a node only moves the shards that
 * lived on it.
 */
export function routeShard(shardId, nodeIds, replicas = 1) {
  if (!Array.isArray(nodeIds) || nodeIds.length === 0) {
    throw new GeoDiscoveryError('At least one node id is required for routing.');
  }
  const unique = [...new Set(nodeIds.map(String))];
  return unique
    .map((nodeId) => ({ nodeId, score: fnv1a(`${nodeId}|${shardId}`) }))
    .sort((a, b) => b.score - a.score || (a.nodeId < b.nodeId ? -1 : 1))
    .slice(0, Math.max(1, Math.min(replicas, unique.length)))
    .map((x) => x.nodeId);
}

/* ------------------------------------------------------------------ paging */

function encodeCursor(distanceM, id) {
  return btoa(encodeURIComponent(JSON.stringify([distanceM, id])));
}

function decodeCursor(cursor) {
  try {
    const [d, id] = JSON.parse(decodeURIComponent(atob(cursor)));
    if (!isFiniteNumber(d) || typeof id !== 'string') throw new Error('bad');
    return { distanceM: d, id };
  } catch {
    throw new GeoDiscoveryError('Invalid cursor.', 'invalid_cursor');
  }
}

const roundMm = (m) => Math.round(m * 1000) / 1000;
const compareCandidates = (a, b) => a.distanceM - b.distanceM || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/* -------------------------------------------------------------- the index */

function makeNode(prefix) {
  return { prefix, level: prefix.length, bounds: decodeGeohashBounds(prefix), count: 0, entries: [], children: null };
}

export function createGeoShardIndex(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...options };
  const { shardPrecision, maxPrecision, splitThreshold } = config;
  if (!Number.isInteger(shardPrecision) || shardPrecision < 1 || shardPrecision > 3) {
    throw new GeoDiscoveryError('shardPrecision must be 1, 2 or 3.', 'invalid_config');
  }
  if (!Number.isInteger(maxPrecision) || maxPrecision <= shardPrecision || maxPrecision > 12) {
    throw new GeoDiscoveryError('maxPrecision must be an integer above shardPrecision and at most 12.', 'invalid_config');
  }
  if (!Number.isInteger(splitThreshold) || splitThreshold < 2) {
    throw new GeoDiscoveryError('splitThreshold must be an integer of at least 2.', 'invalid_config');
  }
  const mergeThreshold = Math.floor(splitThreshold / 2);
  const roots = new Map();
  const byId = new Map();
  const emit = typeof config.onEvent === 'function' ? config.onEvent : null;

  function split(node) {
    node.children = new Map();
    for (const e of node.entries) {
      const key = e.hash[node.level];
      let child = node.children.get(key);
      if (!child) {
        child = makeNode(node.prefix + key);
        node.children.set(key, child);
      }
      child.entries.push(e);
      child.count += 1;
    }
    node.entries = null;
    for (const child of node.children.values()) {
      if (child.entries.length > splitThreshold && child.level < maxPrecision) split(child);
    }
  }

  function insertInto(node, entry) {
    node.count += 1;
    if (node.entries) {
      node.entries.push(entry);
      if (node.entries.length > splitThreshold && node.level < maxPrecision) split(node);
      return;
    }
    const key = entry.hash[node.level];
    let child = node.children.get(key);
    if (!child) {
      child = makeNode(node.prefix + key);
      node.children.set(key, child);
    }
    insertInto(child, entry);
  }

  function collect(node, out = []) {
    if (node.entries) out.push(...node.entries);
    else for (const c of node.children.values()) collect(c, out);
    return out;
  }

  function removeFrom(node, entry) {
    node.count -= 1;
    if (node.entries) {
      node.entries.splice(node.entries.indexOf(entry), 1);
      return;
    }
    const key = entry.hash[node.level];
    const child = node.children.get(key);
    removeFrom(child, entry);
    if (child.count === 0) node.children.delete(key);
    if (node.count <= mergeThreshold) {
      node.entries = collect(node);
      node.children = null;
    }
  }

  function remove(id) {
    const entry = byId.get(String(id));
    if (!entry) return false;
    const shardId = entry.hash.slice(0, shardPrecision);
    const root = roots.get(shardId);
    removeFrom(root, entry);
    if (root.count === 0) roots.delete(shardId);
    byId.delete(entry.id);
    return true;
  }

  function upsert(point) {
    if (!point || typeof point !== 'object') throw new GeoDiscoveryError('Point must be an object.');
    const { id, lat, lng } = point;
    if (id === undefined || id === null || String(id) === '') throw new GeoDiscoveryError('Point id is required.');
    if (!isValidLatLng(lat, lng)) throw new GeoDiscoveryError(`Point ${id} has invalid coordinates.`);
    remove(id);
    const entry = {
      id: String(id),
      lat,
      lng: normalizeLng(lng),
      hash: encodeGeohash(lat, lng, maxPrecision),
      item: point.item === undefined ? point : point.item,
    };
    const shardId = entry.hash.slice(0, shardPrecision);
    let root = roots.get(shardId);
    if (!root) {
      root = makeNode(shardId);
      roots.set(shardId, root);
    }
    insertInto(root, entry);
    byId.set(entry.id, entry);
    return entry.hash;
  }

  function normalizeQuery(query) {
    if (!query || !isValidLatLng(query.lat, query.lng)) throw new GeoDiscoveryError('Query needs a valid lat and lng.');
    const radiusKm = query.radiusKm;
    if (!isFiniteNumber(radiusKm) || radiusKm <= 0) throw new GeoDiscoveryError('radiusKm must be a positive number.');
    if (radiusKm > config.maxRadiusKm) {
      throw new GeoDiscoveryError(`radiusKm must not exceed ${config.maxRadiusKm}.`, 'radius_too_large');
    }
    const limit = query.limit === undefined ? config.defaultLimit : query.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > config.maxLimit) {
      throw new GeoDiscoveryError(`limit must be an integer from 1 to ${config.maxLimit}.`);
    }
    let { lat, lng } = query;
    if (query.snapPrecision !== undefined) ({ lat, lng } = snapToCell(lat, lng, query.snapPrecision));
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    return {
      lat,
      lng,
      radiusM: radiusKm * 1000,
      radiusKm,
      limit,
      after,
      filter: typeof query.filter === 'function' ? query.filter : null,
    };
  }

  /** Which shards a query must touch, nearest first, bounded by maxFanout. */
  function plan(query) {
    const q = query.radiusM === undefined ? normalizeQuery(query) : query;
    const window = queryWindow(q.lat, q.lng, q.radiusM);
    const { nx, ny } = gridSize(shardPrecision);
    const iy0 = Math.max(0, Math.floor(((window.minLat + 90) / 180) * ny));
    const iy1 = Math.min(ny - 1, Math.floor(((window.maxLat + 90) / 180) * ny));
    const found = new Set();
    for (const [a, z] of window.lngIntervals) {
      const ix0 = Math.max(0, Math.floor(((a + 180) / 360) * nx));
      const ix1 = Math.min(nx - 1, Math.floor(((z + 180) / 360) * nx));
      for (let ix = ix0; ix <= ix1; ix += 1) {
        for (let iy = iy0; iy <= iy1; iy += 1) found.add(indicesToGeohash(ix, iy, shardPrecision));
      }
    }
    const ranked = [...found]
      .filter((id) => roots.has(id))
      .map((shardId) => {
        const b = roots.get(shardId).bounds;
        const d = haversineMeters(q.lat, q.lng, (b.minLat + b.maxLat) / 2, (b.minLng + b.maxLng) / 2);
        return { shardId, d };
      })
      .sort((a, b) => a.d - b.d || (a.shardId < b.shardId ? -1 : 1));
    const truncated = ranked.length > config.maxFanout;
    return {
      window,
      shards: ranked.slice(0, config.maxFanout).map((s) => s.shardId),
      candidateShardCount: ranked.length,
      truncated,
    };
  }

  /** Searches one shard. Returns unsorted in-radius candidates and scan counters. */
  function searchShard(shardId, query, preparedWindow) {
    const q = query.radiusM === undefined ? normalizeQuery(query) : query;
    const window = preparedWindow || queryWindow(q.lat, q.lng, q.radiusM);
    const root = roots.get(shardId);
    const stats = { cellsVisited: 0, scanned: 0 };
    const hits = [];
    if (!root) return { hits, stats };
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      if (!windowIntersects(window, node.bounds)) continue;
      stats.cellsVisited += 1;
      if (node.entries) {
        for (const e of node.entries) {
          stats.scanned += 1;
          const d = haversineMeters(q.lat, q.lng, e.lat, e.lng);
          if (d > q.radiusM) continue;
          if (q.filter && !q.filter(e.item)) continue;
          hits.push({ id: e.id, distanceM: roundMm(d), item: e.item });
        }
      } else {
        for (const c of node.children.values()) stack.push(c);
      }
    }
    return { hits, stats };
  }

  /** Ranks, de-duplicates and pages merged shard candidates. */
  function finalize(candidates, query) {
    const q = query.radiusM === undefined ? normalizeQuery(query) : query;
    const seen = new Set();
    let all = candidates.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
    all.sort(compareCandidates);
    if (q.after) all = all.filter((c) => compareCandidates(c, q.after) > 0);
    const page = all.slice(0, q.limit);
    const hasMore = all.length > q.limit;
    const last = page[page.length - 1];
    return {
      results: page,
      nextCursor: hasMore && last ? encodeCursor(last.distanceM, last.id) : null,
    };
  }

  function report(q, p, extra) {
    if (!emit) return;
    emit({
      type: 'geo.search',
      cell: encodeGeohash(q.lat, q.lng, config.logPrecision),
      radiusKm: q.radiusKm,
      limit: q.limit,
      shards: p.shards.length,
      truncated: p.truncated,
      ...extra,
    });
  }

  function search(query) {
    const started = Date.now();
    const q = normalizeQuery(query);
    const p = plan(q);
    const candidates = [];
    const totals = { cellsVisited: 0, scanned: 0 };
    for (const shardId of p.shards) {
      const { hits, stats } = searchShard(shardId, q, p.window);
      for (const h of hits) candidates.push(h);
      totals.cellsVisited += stats.cellsVisited;
      totals.scanned += stats.scanned;
    }
    const page = finalize(candidates, q);
    const meta = {
      shardsQueried: p.shards.length,
      truncated: p.truncated,
      cellsVisited: totals.cellsVisited,
      candidatesScanned: totals.scanned,
      inRadius: candidates.length,
    };
    report(q, p, { ...meta, results: page.results.length, durationMs: Date.now() - started });
    return { ...page, meta };
  }

  function stats() {
    const shards = [];
    for (const [shardId, root] of roots) {
      let leaves = 0;
      let depth = root.level;
      const stack = [root];
      while (stack.length) {
        const n = stack.pop();
        depth = Math.max(depth, n.level);
        if (n.entries) leaves += 1;
        else for (const c of n.children.values()) stack.push(c);
      }
      shards.push({ shardId, count: root.count, leaves, maxDepth: depth, hot: root.count > config.hotShardThreshold });
    }
    shards.sort((a, b) => b.count - a.count || (a.shardId < b.shardId ? -1 : 1));
    return {
      points: byId.size,
      shardCount: shards.length,
      hotShards: shards.filter((s) => s.hot).map((s) => s.shardId),
      shards,
    };
  }

  return {
    config,
    upsert,
    upsertMany: (points) => points.forEach(upsert),
    remove,
    has: (id) => byId.has(String(id)),
    get size() {
      return byId.size;
    },
    normalizeQuery,
    plan,
    searchShard,
    finalize,
    search,
    stats,
  };
}

/* ------------------------------------------------ distributed (injectable) */

/**
 * Runs a query across shards through an injectable `runShard(nodeId, shardId, query)`.
 * Each shard is tried on its replicas in rendezvous order, with `retries` extra
 * attempts per replica. A shard that fails everywhere is reported in `failedShards`
 * and the response is marked `degraded` instead of failing the whole search.
 * Concurrency is bounded by `maxConcurrency`.
 */
export async function searchDistributed(index, query, options = {}) {
  const {
    nodeIds = ['local'],
    replicas = 2,
    retries = 1,
    maxConcurrency = 8,
    runShard = async (_node, shardId, q) => index.searchShard(shardId, q).hits,
  } = options;
  const q = index.normalizeQuery(query);
  const p = index.plan(q);
  const candidates = [];
  const failedShards = [];
  const servedBy = {};
  let next = 0;

  async function worker() {
    while (next < p.shards.length) {
      const shardId = p.shards[next];
      next += 1;
      let served = false;
      for (const nodeId of routeShard(shardId, nodeIds, replicas)) {
        for (let attempt = 0; attempt <= retries && !served; attempt += 1) {
          try {
            const hits = await runShard(nodeId, shardId, q);
            for (const h of hits) candidates.push(h);
            servedBy[shardId] = nodeId;
            served = true;
          } catch {
            // try the next attempt or replica
          }
        }
        if (served) break;
      }
      if (!served) failedShards.push(shardId);
    }
  }

  const workers = Math.max(1, Math.min(maxConcurrency, p.shards.length));
  await Promise.all(Array.from({ length: workers }, worker));
  failedShards.sort();
  const page = index.finalize(candidates, q);
  return {
    ...page,
    meta: {
      shardsQueried: p.shards.length,
      truncated: p.truncated,
      degraded: failedShards.length > 0,
      failedShards,
      servedBy,
    },
  };
}

/* --------------------------------------------------- repository adapters */

/**
 * Builds an index from the repository office records (`coordinates: { lat, lng }`,
 * see src/data/locationOffices.js). Records without valid coordinates are skipped
 * and counted so the caller can surface the data gap.
 */
export function buildOfficeDiscoveryIndex(offices, options = {}) {
  const index = createGeoShardIndex(options);
  let skipped = 0;
  for (const office of offices || []) {
    const c = office && office.coordinates;
    if (!office || !office.id || !c || !isValidLatLng(c.lat, c.lng)) {
      skipped += 1;
      continue;
    }
    index.upsert({ id: office.id, lat: c.lat, lng: c.lng, item: office });
  }
  return { index, skipped };
}
