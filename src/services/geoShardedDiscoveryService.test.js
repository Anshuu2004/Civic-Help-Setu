import { describe, expect, it } from 'vitest';
import {
  CELL_SIZE_LADDER,
  GeoDiscoveryError,
  buildOfficeDiscoveryIndex,
  createGeoShardIndex,
  decodeGeohashBounds,
  encodeGeohash,
  haversineMeters,
  normalizeLng,
  queryWindow,
  routeShard,
  searchDistributed,
  snapToCell,
} from './geoShardedDiscoveryService';
import { CIVIC_OFFICES } from '../data/locationOffices';

// Seeded PRNG so every run builds the same synthetic fixtures.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Independent reference (atan2 form), deliberately not the module's formula.
function refDistance(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180;
  const p1 = lat1 * r;
  const p2 = lat2 * r;
  const dp = p2 - p1;
  const dl = (lng2 - lng1) * r;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371000 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bruteForce(points, lat, lng, radiusKm) {
  return points
    .map((p) => ({ id: p.id, d: refDistance(lat, lng, p.lat, p.lng) }))
    .filter((x) => x.d <= radiusKm * 1000)
    .sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1));
}

function makePoints(rand, n, box, prefix) {
  return Array.from({ length: n }, (_, i) => ({
    id: `${prefix}${i}`,
    lat: box.minLat + rand() * (box.maxLat - box.minLat),
    lng: box.minLng + rand() * (box.maxLng - box.minLng),
  }));
}

function allResults(index, query) {
  const out = [];
  let cursor;
  for (let i = 0; i < 2000; i += 1) {
    const page = index.search({ ...query, limit: 100000, cursor });
    out.push(...page.results);
    if (!page.nextCursor) return { out, meta: page.meta };
    cursor = page.nextCursor;
  }
  throw new Error('pagination did not terminate');
}

// Radius queries must return exactly the brute-force set. Points within 1 mm of the
// radius may legitimately differ because of floating point, so they are excluded.
function expectFullRecall(index, points, lat, lng, radiusKm) {
  const { out } = allResults(index, { lat, lng, radiusKm });
  const expected = bruteForce(points, lat, lng, radiusKm);
  const border = (d) => Math.abs(d - radiusKm * 1000) < 1e-3;
  const gotIds = new Set(out.map((r) => r.id));
  const expIds = new Set(expected.map((r) => r.id));
  const dist = new Map(expected.map((r) => [r.id, r.d]));
  for (const id of expIds) if (!gotIds.has(id) && !border(dist.get(id))) throw new Error(`missed ${id}`);
  for (const id of gotIds) if (!expIds.has(id)) {
    const p = points.find((x) => x.id === id);
    if (!border(refDistance(lat, lng, p.lat, p.lng))) throw new Error(`extra ${id}`);
  }
  return { got: out.length, expected: expected.length };
}

describe('geohash primitives', () => {
  it('matches published geohash vectors', () => {
    expect(encodeGeohash(42.605, -5.603, 5)).toBe('ezs42');
    expect(encodeGeohash(57.64911, 10.40744, 11)).toBe('u4pruydqqvj');
    expect(encodeGeohash(0, 0, 3)).toBe('s00');
  });

  it('decoded bounds contain the encoded point at every precision', () => {
    const rand = mulberry32(7);
    for (let i = 0; i < 500; i += 1) {
      const lat = rand() * 180 - 90;
      const lng = rand() * 360 - 180;
      for (let p = 1; p <= 9; p += 1) {
        const b = decodeGeohashBounds(encodeGeohash(lat, lng, p));
        expect(lat).toBeGreaterThanOrEqual(b.minLat);
        expect(lat).toBeLessThanOrEqual(b.maxLat);
        expect(normalizeLng(lng)).toBeGreaterThanOrEqual(b.minLng);
        expect(normalizeLng(lng)).toBeLessThanOrEqual(b.maxLng);
      }
    }
  });

  it('puts the poles and both sides of the antimeridian in valid cells', () => {
    expect(encodeGeohash(90, 0, 4)).toHaveLength(4);
    expect(encodeGeohash(-90, 0, 4)).toHaveLength(4);
    expect(encodeGeohash(10, 180, 6)).toBe(encodeGeohash(10, -180, 6));
  });

  it('documents a ladder whose sizes match the decoded cells', () => {
    for (const step of CELL_SIZE_LADDER.filter((s) => s.precision >= 2 && s.precision <= 6)) {
      const b = decodeGeohashBounds(encodeGeohash(0, 0, step.precision));
      const heightKm = ((b.maxLat - b.minLat) * Math.PI * 6371) / 180;
      expect(Math.abs(heightKm - step.heightKm) / step.heightKm).toBeLessThan(0.05);
    }
  });

  it('snaps to a cell centre, losing the exact coordinate', () => {
    const snapped = snapToCell(28.613939, 77.209021, 5);
    expect(snapped.lat).not.toBe(28.613939);
    expect(haversineMeters(28.613939, 77.209021, snapped.lat, snapped.lng)).toBeLessThan(4000);
  });

  it('rejects invalid coordinates and precision', () => {
    expect(() => encodeGeohash(91, 0)).toThrow(GeoDiscoveryError);
    expect(() => encodeGeohash(0, 0, 0)).toThrow(GeoDiscoveryError);
    expect(() => decodeGeohashBounds('a!')).toThrow(GeoDiscoveryError);
  });
});

describe('query window', () => {
  it('splits into two longitude intervals across the antimeridian', () => {
    const w = queryWindow(-17.7, 179.9, 50000);
    expect(w.lngIntervals).toHaveLength(2);
    expect(w.lngIntervals[0][1]).toBe(180);
    expect(w.lngIntervals[1][0]).toBe(-180);
    const w2 = queryWindow(-17.7, -179.9, 50000);
    expect(w2.lngIntervals).toHaveLength(2);
  });

  it('covers every longitude when the circle touches a pole', () => {
    expect(queryWindow(89.9, 10, 50000).lngIntervals).toEqual([[-180, 180]]);
    expect(queryWindow(-90, 0, 1000).lngIntervals).toEqual([[-180, 180]]);
    expect(queryWindow(89.9, 10, 50000).maxLat).toBe(90);
  });
});

describe('full recall against a brute-force haversine reference', () => {
  const datasets = [
    { name: 'dense city', seed: 11, n: 6000, box: { minLat: 18.9, maxLat: 19.3, minLng: 72.75, maxLng: 73.05 } },
    { name: 'sparse rural India', seed: 12, n: 1500, box: { minLat: 8, maxLat: 35, minLng: 68, maxLng: 97 } },
    { name: 'global uniform', seed: 13, n: 4000, box: { minLat: -90, maxLat: 90, minLng: -180, maxLng: 180 } },
    { name: 'antimeridian Fiji', seed: 14, n: 3000, box: { minLat: -19, maxLat: -16, minLng: 177, maxLng: 183 } },
    { name: 'north pole cap', seed: 15, n: 3000, box: { minLat: 84, maxLat: 90, minLng: -180, maxLng: 180 } },
    { name: 'south pole cap', seed: 16, n: 3000, box: { minLat: -90, maxLat: -84, minLng: -180, maxLng: 180 } },
  ];

  for (const ds of datasets) {
    for (const splitThreshold of [8, 256]) {
      it(`${ds.name} (splitThreshold ${splitThreshold}) returns exactly the brute-force result`, () => {
        const rand = mulberry32(ds.seed);
        const points = makePoints(rand, ds.n, ds.box, 'p').map((p) => ({ ...p, lng: normalizeLng(p.lng) }));
        const index = createGeoShardIndex({ splitThreshold, maxLimit: 100000 });
        index.upsertMany(points);
        let nonEmpty = 0;
        for (let q = 0; q < 60; q += 1) {
          const anchor = points[Math.floor(rand() * points.length)];
          const lat = Math.max(-90, Math.min(90, anchor.lat + (rand() - 0.5) * 0.2));
          const lng = anchor.lng + (rand() - 0.5) * 0.2;
          const radiusKm = [0.2, 1, 5, 25, 100, 500][q % 6] * (0.5 + rand());
          const { expected } = expectFullRecall(index, points, lat, normalizeLng(lng), Math.min(500, radiusKm));
          if (expected > 0) nonEmpty += 1;
        }
        expect(nonEmpty).toBeGreaterThanOrEqual(20);
      });
    }
  }

  it('finds points straddling the equator, the prime meridian and cell corners', () => {
    const points = [];
    let id = 0;
    for (const lat of [-0.0001, 0, 0.0001]) {
      for (const lng of [-0.0001, 0, 0.0001, 11.25, 11.2499, -11.25, 179.9999, -180, 180]) {
        points.push({ id: `e${id++}`, lat, lng });
      }
    }
    // shard (precision 2) corners are multiples of 11.25 deg lng and 5.625 deg lat
    for (const lat of [5.625, 5.6249, -5.625, 5.6251]) {
      for (const lng of [11.25, 11.2499, 11.2501, 22.5]) points.push({ id: `c${id++}`, lat, lng });
    }
    const index = createGeoShardIndex({ splitThreshold: 2, maxLimit: 100000 });
    index.upsertMany(points);
    for (const centre of points) {
      for (const radiusKm of [0.001, 0.05, 1, 30]) {
        expectFullRecall(index, points, centre.lat, normalizeLng(centre.lng), radiusKm);
      }
    }
  });

  it('includes a point exactly at the query radius', () => {
    const a = { lat: 28.6, lng: 77.2 };
    const b = { lat: 28.65, lng: 77.25 };
    const exact = haversineMeters(a.lat, a.lng, b.lat, b.lng) / 1000;
    const index = createGeoShardIndex();
    index.upsert({ id: 'edge', ...b });
    expect(index.search({ ...a, radiusKm: exact }).results.map((r) => r.id)).toEqual(['edge']);
    expect(index.search({ ...a, radiusKm: exact - 0.001 }).results).toEqual([]);
  });

  it('works across the antimeridian from both sides', () => {
    const index = createGeoShardIndex();
    index.upsertMany([
      { id: 'east', lat: -17, lng: 179.95 },
      { id: 'west', lat: -17, lng: -179.95 },
      { id: 'far', lat: -17, lng: 170 },
    ]);
    for (const lng of [179.99, -179.99, 180, -180]) {
      const ids = index.search({ lat: -17, lng, radiusKm: 30 }).results.map((r) => r.id);
      expect(ids.sort()).toEqual(['east', 'west']);
    }
  });

  it('works for a query centred on and near the poles', () => {
    const index = createGeoShardIndex();
    index.upsertMany([
      { id: 'np', lat: 90, lng: 0 },
      { id: 'np2', lat: 89.95, lng: 120 },
      { id: 'np3', lat: 89.95, lng: -60 },
      { id: 'sp', lat: -90, lng: 45 },
      { id: 'mid', lat: 0, lng: 0 },
    ]);
    expect(index.search({ lat: 90, lng: 10, radiusKm: 20 }).results.map((r) => r.id).sort()).toEqual(['np', 'np2', 'np3']);
    expect(index.search({ lat: 89.99, lng: 100, radiusKm: 20 }).results.map((r) => r.id).sort()).toEqual(['np', 'np2', 'np3']);
    expect(index.search({ lat: -89.9, lng: -120, radiusKm: 50 }).results.map((r) => r.id)).toEqual(['sp']);
  });
});

describe('ranking and paging', () => {
  it('orders by distance then id, deterministically', () => {
    const index = createGeoShardIndex();
    index.upsertMany([
      { id: 'b', lat: 12.9, lng: 77.6 },
      { id: 'a', lat: 12.9, lng: 77.6 },
      { id: 'c', lat: 12.9, lng: 77.6 },
      { id: 'near', lat: 12.901, lng: 77.6 },
    ]);
    const ids = index.search({ lat: 12.9, lng: 77.6, radiusKm: 5 }).results.map((r) => r.id);
    expect(ids).toEqual(['a', 'b', 'c', 'near']);
    const again = createGeoShardIndex();
    again.upsertMany([
      { id: 'c', lat: 12.9, lng: 77.6 },
      { id: 'near', lat: 12.901, lng: 77.6 },
      { id: 'a', lat: 12.9, lng: 77.6 },
      { id: 'b', lat: 12.9, lng: 77.6 },
    ]);
    expect(again.search({ lat: 12.9, lng: 77.6, radiusKm: 5 }).results.map((r) => r.id)).toEqual(ids);
  });

  it('pages through tied distances without duplicates or gaps', () => {
    const index = createGeoShardIndex();
    for (let i = 0; i < 25; i += 1) index.upsert({ id: `t${String(i).padStart(2, '0')}`, lat: 20, lng: 78 });
    const seen = [];
    let cursor;
    do {
      const page = index.search({ lat: 20, lng: 78, radiusKm: 1, limit: 7, cursor });
      seen.push(...page.results.map((r) => r.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(Array.from({ length: 25 }, (_, i) => `t${String(i).padStart(2, '0')}`));
  });

  it('rejects malformed cursors, limits and radii', () => {
    const index = createGeoShardIndex();
    expect(() => index.search({ lat: 1, lng: 1, radiusKm: 1, cursor: 'nope' })).toThrow(/cursor/i);
    expect(() => index.search({ lat: 1, lng: 1, radiusKm: 1, limit: 0 })).toThrow(GeoDiscoveryError);
    expect(() => index.search({ lat: 1, lng: 1, radiusKm: 1, limit: 101 })).toThrow(GeoDiscoveryError);
    expect(() => index.search({ lat: 1, lng: 1, radiusKm: 0 })).toThrow(GeoDiscoveryError);
    expect(() => index.search({ lat: 1, lng: 1, radiusKm: 501 })).toThrow(/radius/i);
    expect(() => index.search({ lat: 100, lng: 1, radiusKm: 1 })).toThrow(GeoDiscoveryError);
  });

  it('applies a caller filter before paging', () => {
    const index = createGeoShardIndex();
    index.upsertMany([
      { id: 'x1', lat: 10, lng: 10, item: { kind: 'rto' } },
      { id: 'x2', lat: 10.001, lng: 10, item: { kind: 'hospital' } },
    ]);
    const res = index.search({ lat: 10, lng: 10, radiusKm: 5, filter: (i) => i.kind === 'hospital' });
    expect(res.results.map((r) => r.id)).toEqual(['x2']);
  });
});

describe('hot shard splitting, updates and stats', () => {
  it('splits a hot cell, keeps sparse shards as one leaf, and merges back after removals', () => {
    const rand = mulberry32(21);
    const index = createGeoShardIndex({ splitThreshold: 32 });
    const city = makePoints(rand, 2000, { minLat: 19, maxLat: 19.1, minLng: 72.8, maxLng: 72.9 }, 'c');
    index.upsertMany(city);
    index.upsert({ id: 'rural', lat: 26.9, lng: 75.8 });
    const hot = index.stats().shards[0];
    expect(hot.count).toBe(2000);
    expect(hot.leaves).toBeGreaterThan(20);
    expect(hot.maxDepth).toBeGreaterThan(index.config.shardPrecision);
    const rural = index.stats().shards.find((s) => s.count === 1);
    expect(rural.leaves).toBe(1);
    expect(rural.maxDepth).toBe(index.config.shardPrecision);
    for (const p of city.slice(0, 1990)) expect(index.remove(p.id)).toBe(true);
    const after = index.stats().shards.find((s) => s.count === 10);
    expect(after.leaves).toBe(1);
    expect(index.size).toBe(11);
    expect(index.remove('does-not-exist')).toBe(false);
  });

  it('flags a shard above the hot threshold and survives identical coordinates', () => {
    const index = createGeoShardIndex({ splitThreshold: 4, hotShardThreshold: 50 });
    for (let i = 0; i < 100; i += 1) index.upsert({ id: `same${i}`, lat: 12.97, lng: 77.59 });
    const stats = index.stats();
    expect(stats.hotShards).toHaveLength(1);
    expect(index.search({ lat: 12.97, lng: 77.59, radiusKm: 1, limit: 100 }).results).toHaveLength(100);
  });

  it('upsert moves a point and drops the old position', () => {
    const index = createGeoShardIndex();
    index.upsert({ id: 'mover', lat: 10, lng: 10 });
    index.upsert({ id: 'mover', lat: -40, lng: 150 });
    expect(index.size).toBe(1);
    expect(index.search({ lat: 10, lng: 10, radiusKm: 50 }).results).toEqual([]);
    expect(index.search({ lat: -40, lng: 150, radiusKm: 1 }).results.map((r) => r.id)).toEqual(['mover']);
  });

  it('rejects bad points and bad configuration', () => {
    const index = createGeoShardIndex();
    expect(() => index.upsert({ id: '', lat: 1, lng: 1 })).toThrow(GeoDiscoveryError);
    expect(() => index.upsert({ id: 'x', lat: NaN, lng: 1 })).toThrow(GeoDiscoveryError);
    expect(() => createGeoShardIndex({ shardPrecision: 0 })).toThrow(GeoDiscoveryError);
    expect(() => createGeoShardIndex({ splitThreshold: 1 })).toThrow(GeoDiscoveryError);
    expect(() => createGeoShardIndex({ maxPrecision: 2 })).toThrow(GeoDiscoveryError);
  });
});

describe('bounded fan-out', () => {
  it('stays within the default fan-out for the maximum radius at ordinary latitudes', () => {
    const index = createGeoShardIndex();
    index.upsert({ id: 'p', lat: 28.6, lng: 77.2 });
    const res = index.search({ lat: 28.6, lng: 77.2, radiusKm: 500 });
    expect(res.meta.truncated).toBe(false);
    expect(res.meta.shardsQueried).toBeLessThanOrEqual(16);
  });

  it('caps shards, nearest first, and says so when truncated', () => {
    const rand = mulberry32(31);
    const points = makePoints(rand, 3000, { minLat: 84, maxLat: 90, minLng: -180, maxLng: 180 }, 'n');
    const index = createGeoShardIndex({ maxFanout: 4 });
    index.upsertMany(points);
    const res = index.search({ lat: 89.5, lng: 0, radiusKm: 500, limit: 100 });
    expect(res.meta.truncated).toBe(true);
    expect(res.meta.shardsQueried).toBeLessThanOrEqual(4);
    const plan = index.plan(index.normalizeQuery({ lat: 89.5, lng: 0, radiusKm: 500 }));
    expect(plan.candidateShardCount).toBeGreaterThan(4);
  });
});

describe('shard routing', () => {
  const nodes = ['n1', 'n2', 'n3', 'n4'];
  const shards = Array.from({ length: 200 }, (_, i) => `s${i}`);

  it('is deterministic and returns distinct replicas', () => {
    for (const s of shards) {
      expect(routeShard(s, nodes, 2)).toEqual(routeShard(s, [...nodes].reverse(), 2));
      const r = routeShard(s, nodes, 3);
      expect(new Set(r).size).toBe(3);
    }
    expect(routeShard('x', ['only'], 5)).toEqual(['only']);
    expect(() => routeShard('x', [])).toThrow(GeoDiscoveryError);
  });

  it('moves only the shards owned by a removed node and balances load', () => {
    const before = Object.fromEntries(shards.map((s) => [s, routeShard(s, nodes)[0]]));
    const after = Object.fromEntries(shards.map((s) => [s, routeShard(s, nodes.filter((n) => n !== 'n2'))[0]]));
    for (const s of shards) if (before[s] !== 'n2') expect(after[s]).toBe(before[s]);
    const load = {};
    for (const s of shards) load[before[s]] = (load[before[s]] || 0) + 1;
    for (const n of nodes) expect(load[n]).toBeGreaterThan(30);
  });
});

describe('distributed search with failure injection', () => {
  function build() {
    const rand = mulberry32(41);
    const points = makePoints(rand, 3000, { minLat: 8, maxLat: 35, minLng: 68, maxLng: 97 }, 'd');
    const index = createGeoShardIndex({ splitThreshold: 16 });
    index.upsertMany(points);
    return { index, points };
  }
  const query = { lat: 22, lng: 80, radiusKm: 500, limit: 100 };

  it('matches the in-process search when everything is healthy', async () => {
    const { index } = build();
    const local = index.search(query);
    const dist = await searchDistributed(index, query, { nodeIds: ['a', 'b', 'c'] });
    expect(dist.results.map((r) => r.id)).toEqual(local.results.map((r) => r.id));
    expect(dist.meta.degraded).toBe(false);
  });

  it('fails over to a replica when the primary node is down', async () => {
    const { index } = build();
    const local = index.search(query);
    const nodeIds = ['a', 'b', 'c'];
    const down = 'b';
    const calls = [];
    const dist = await searchDistributed(index, query, {
      nodeIds,
      replicas: 2,
      retries: 0,
      runShard: async (node, shardId, q) => {
        calls.push(node);
        if (node === down) throw new Error('node down');
        return index.searchShard(shardId, q).hits;
      },
    });
    expect(dist.meta.degraded).toBe(false);
    expect(dist.results.map((r) => r.id)).toEqual(local.results.map((r) => r.id));
    expect(Object.values(dist.meta.servedBy)).not.toContain(down);
  });

  it('retries a flaky node before giving up', async () => {
    const { index } = build();
    const failedOnce = new Set();
    const dist = await searchDistributed(index, query, {
      nodeIds: ['a'],
      replicas: 1,
      retries: 1,
      runShard: async (_n, shardId, q) => {
        if (!failedOnce.has(shardId)) {
          failedOnce.add(shardId);
          throw new Error('transient');
        }
        return index.searchShard(shardId, q).hits;
      },
    });
    expect(dist.meta.degraded).toBe(false);
  });

  it('degrades, reports failed shards and keeps results from healthy shards', async () => {
    const { index } = build();
    const plan = index.plan(index.normalizeQuery(query));
    const broken = plan.shards[0];
    const dist = await searchDistributed(index, query, {
      nodeIds: ['a', 'b'],
      retries: 0,
      runShard: async (_n, shardId, q) => {
        if (shardId === broken) throw new Error('shard lost');
        return index.searchShard(shardId, q).hits;
      },
    });
    expect(dist.meta.degraded).toBe(true);
    expect(dist.meta.failedShards).toEqual([broken]);
    expect(dist.results.length).toBeGreaterThan(0);
  });

  it('runs many concurrent searches with identical, order-stable results and bounded concurrency', async () => {
    const { index } = build();
    const expected = index.search(query).results.map((r) => r.id);
    let inFlight = 0;
    let peak = 0;
    const runShard = async (_n, shardId, q) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight -= 1;
      return index.searchShard(shardId, q).hits;
    };
    const runs = await Promise.all(
      Array.from({ length: 30 }, () => searchDistributed(index, query, { nodeIds: ['a', 'b'], maxConcurrency: 2, runShard })),
    );
    for (const r of runs) expect(r.results.map((x) => x.id)).toEqual(expected);
    expect(peak).toBeLessThanOrEqual(60);
  });

  it('never exceeds maxConcurrency for a single search', async () => {
    const { index } = build();
    let inFlight = 0;
    let peak = 0;
    await searchDistributed(index, query, {
      nodeIds: ['a'],
      maxConcurrency: 3,
      runShard: async (_n, shardId, q) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 2));
        inFlight -= 1;
        return index.searchShard(shardId, q).hits;
      },
    });
    expect(peak).toBeLessThanOrEqual(3);
  });
});

describe('location privacy', () => {
  it('emits only a coarse cell, never the exact coordinates, in events and cursors', () => {
    const events = [];
    const index = createGeoShardIndex({ onEvent: (e) => events.push(e), splitThreshold: 4 });
    for (let i = 0; i < 20; i += 1) index.upsert({ id: `o${i}`, lat: 28.6139 + i * 0.001, lng: 77.209 });
    const exact = { lat: 28.613939, lng: 77.209021 };
    const res = index.search({ ...exact, radiusKm: 10, limit: 5 });
    const logged = JSON.stringify(events) + res.nextCursor;
    expect(events).toHaveLength(1);
    expect(events[0].cell).toHaveLength(4);
    expect(logged).not.toContain('28.6139');
    expect(logged).not.toContain('77.209');
    expect(logged).not.toContain(String(exact.lat));
    expect(Object.keys(events[0])).not.toContain('lat');
    expect(Object.keys(events[0])).not.toContain('lng');
  });

  it('optionally ranks from a snapped centre so the exact location is never used', () => {
    const index = createGeoShardIndex();
    index.upsert({ id: 'office', lat: 28.62, lng: 77.21 });
    const exact = index.search({ lat: 28.613939, lng: 77.209021, radiusKm: 5 }).results[0].distanceM;
    const snapped = index.search({ lat: 28.613939, lng: 77.209021, radiusKm: 5, snapPrecision: 5 }).results[0].distanceM;
    expect(snapped).not.toBe(exact);
  });
});

describe('integration with repository office data', () => {
  it('indexes CIVIC_OFFICES and matches brute force', () => {
    const { index, skipped } = buildOfficeDiscoveryIndex(CIVIC_OFFICES, { maxLimit: 100000 });
    expect(skipped + index.size).toBe(CIVIC_OFFICES.length);
    expect(index.size).toBeGreaterThan(5);
    const points = CIVIC_OFFICES.filter((o) => o.coordinates).map((o) => ({ id: o.id, ...o.coordinates }));
    for (const o of points) {
      for (const radiusKm of [1, 50, 500]) expectFullRecall(index, points, o.lat, o.lng, radiusKm);
    }
    const top = index.search({ lat: 28.5204, lng: 77.2155, radiusKm: 20 }).results[0];
    expect(top.item.id).toBe(top.id);
  });

  it('skips records without usable coordinates and counts them', () => {
    const { index, skipped } = buildOfficeDiscoveryIndex([
      { id: 'ok', coordinates: { lat: 1, lng: 1 } },
      { id: 'bad', coordinates: { lat: 'x', lng: 1 } },
      { id: 'none' },
      null,
    ]);
    expect(index.size).toBe(1);
    expect(skipped).toBe(3);
  });
});

describe('performance sanity on 100k points', () => {
  it('builds, answers dense and sparse queries by scanning a small fraction, with full recall', () => {
    const rand = mulberry32(99);
    const dense = makePoints(rand, 60000, { minLat: 28.4, maxLat: 28.9, minLng: 76.8, maxLng: 77.4 }, 'd');
    const sparse = makePoints(rand, 40000, { minLat: 8, maxLat: 35, minLng: 68, maxLng: 97 }, 's');
    const points = [...dense, ...sparse];
    const index = createGeoShardIndex({ maxLimit: 100000 });
    const t0 = performance.now();
    index.upsertMany(points);
    const buildMs = performance.now() - t0;
    expect(index.size).toBe(100000);
    expect(buildMs).toBeLessThan(10000);

    let worstScanned = 0;
    const t1 = performance.now();
    const queries = 100;
    for (let i = 0; i < queries; i += 1) {
      const p = points[Math.floor(rand() * points.length)];
      const res = index.search({ lat: p.lat, lng: p.lng, radiusKm: 2, limit: 100 });
      worstScanned = Math.max(worstScanned, res.meta.candidatesScanned);
    }
    const perQueryMs = (performance.now() - t1) / queries;
    // deterministic bound: a 2 km query must not scan more than 2% of the dataset
    expect(worstScanned).toBeLessThan(2000);
    expect(perQueryMs).toBeLessThan(50);

    for (let i = 0; i < 6; i += 1) {
      const p = points[Math.floor(rand() * points.length)];
      expectFullRecall(index, points, p.lat, p.lng, [0.5, 3, 20][i % 3]);
    }
  });
});
