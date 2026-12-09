/**
 * Explainable ward resource-allocation optimizer (#2769).
 *
 * A pure, deterministic, dependency-free engine that RECOMMENDS how many crews (and the
 * equipment they need) to send to each ward and service category for the coming week.
 *
 *  - Inputs are aggregates per ward and category (open, overdue and high-severity ticket
 *    counts, median age, number of sensitive sites, forecast new tickets, share of last
 *    week's load that was served). No complainant or household data is accepted.
 *  - Priority is a transparent weighted sum of six published factors. The default weights
 *    are POLICY ASSUMPTIONS, not learned from data; they are configurable and validated,
 *    and every recommendation shows the factor breakdown.
 *  - Allocation is constrained optimisation of "priority-weighted tickets served" under
 *    the available crews and equipment, a per-ward share cap and an optional equity floor.
 *    With one crew pool the marginal gain of each extra crew is non-increasing, so the
 *    greedy rule used here is exactly optimal; `tests` compare it with exhaustive search.
 *    Equipment coupling between crew types is handled sequentially (documented).
 *  - Evaluation: the plan is compared with an equal split and a proportional-to-load split,
 *    and a seeded sensitivity run (inputs perturbed by +-10 percent) reports how stable each
 *    allocation is.
 *  - The result is ADVISORY (`requiresHumanApproval: true`). Officials can override a cell
 *    with a recorded reason; approval needs a different person from the planner.
 *
 * No storage, network or UI. Wire it later. Dates are passed in (`asOf`) so results are
 * reproducible.
 */

export const SCHEMA_VERSION = 'ward-resource-demand/1';
export const OPTIMIZER_VERSION = 'ward-resource-allocation/1';
export const RULESET_VERSION = 'ward-resource-rules/1';

export const SERVICE_CATEGORIES = Object.freeze([
  'sanitation',
  'waste_collection',
  'drainage',
  'road_maintenance',
  'street_lighting',
  'water_supply',
]);

export const FACTOR_NAMES = Object.freeze(['overdue', 'severity', 'sensitive_sites', 'age', 'forecast_pressure', 'equity_gap']);

/** Published default rules. These are assumptions to be set by the municipality. */
export const DEFAULT_RULES = Object.freeze({
  version: RULESET_VERSION,
  weights: Object.freeze({
    overdue: 0.25,
    severity: 0.25,
    sensitive_sites: 0.15,
    age: 0.1,
    forecast_pressure: 0.1,
    equity_gap: 0.15,
  }),
  sensitiveSiteCap: 5,
  ageCapDays: 30,
  priorityFloor: 0.05,
  maxWardShare: 0.5,
  equityFloor: true,
  staleAfterDays: 14,
  maxOverrideRatio: 2,
  sensitivityRuns: 20,
  sensitivitySpread: 0.1,
  maxCells: 5000,
});

const DEMAND_KEYS = new Set([
  'wardId',
  'category',
  'openTickets',
  'overdueTickets',
  'highSeverityTickets',
  'medianAgeDays',
  'sensitiveSiteCount',
  'forecastNewTickets',
  'prevCoverageRatio',
  'sourceId',
  'sourceTimestamp',
]);

const FORBIDDEN_KEY_PATTERN =
  /(name|phone|mobile|email|aadhaar|aadhar|pan|address|household|family|complainant|citizen|user|ticketid|device|lat|lng|lon|geo|biometric|caste|religion)/i;

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const DAY_MS = 86400000;
const EPS = 1e-9;

export const ROLES = Object.freeze(['public', 'ward_officer', 'planner', 'approver', 'admin']);

const PERMISSIONS = Object.freeze({
  public: ['view_public'],
  ward_officer: ['view_public', 'view_ward', 'submit_correction'],
  planner: ['view_public', 'view_ward', 'view_all', 'propose', 'override', 'export', 'submit_correction'],
  approver: ['view_public', 'view_ward', 'view_all', 'approve', 'export'],
  admin: ['view_public', 'view_ward', 'view_all', 'propose', 'override', 'approve', 'export', 'submit_correction', 'resolve_correction', 'read_audit'],
});

export function can(role, action) {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, role) && PERMISSIONS[role].includes(action);
}

function round(value, digits = 3) {
  if (!Number.isFinite(value)) return 0;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function parseTimestamp(value) {
  if (typeof value !== 'string') return null;
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/.test(value)) return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

function mergeRules(rules) {
  return { ...DEFAULT_RULES, ...(rules || {}), weights: { ...DEFAULT_RULES.weights, ...((rules && rules.weights) || {}) } };
}

// ---------------------------------------------------------------------------------
// Rules and input validation
// ---------------------------------------------------------------------------------

export function validateRules(rules) {
  const r = mergeRules(rules);
  const errors = [];
  let sum = 0;
  for (const name of FACTOR_NAMES) {
    const w = r.weights[name];
    if (!Number.isFinite(w) || w < 0 || w > 1) errors.push(`invalid_weight:${name}`);
    else sum += w;
  }
  for (const key of Object.keys(r.weights)) if (!FACTOR_NAMES.includes(key)) errors.push(`unknown_weight:${key}`);
  if (errors.length === 0 && Math.abs(sum - 1) > 1e-6) errors.push('weights_must_sum_to_1');
  if (!(r.maxWardShare > 0 && r.maxWardShare <= 1)) errors.push('invalid_max_ward_share');
  if (!(r.sensitiveSiteCap >= 1)) errors.push('invalid_sensitive_site_cap');
  if (!(r.ageCapDays >= 1)) errors.push('invalid_age_cap');
  if (!(r.priorityFloor >= 0 && r.priorityFloor <= 1)) errors.push('invalid_priority_floor');
  return { ok: errors.length === 0, errors, rules: r };
}

export function validateDemandRecord(record) {
  const errors = [];
  if (record === null || typeof record !== 'object' || Array.isArray(record)) return { ok: false, errors: ['record_not_object'] };
  for (const key of Object.keys(record)) {
    if (DEMAND_KEYS.has(key)) continue;
    errors.push(FORBIDDEN_KEY_PATTERN.test(key) ? `forbidden_personal_field:${key}` : `unknown_field:${key}`);
  }
  if (typeof record.wardId !== 'string' || !ID_PATTERN.test(record.wardId)) errors.push('invalid_ward_id');
  if (!SERVICE_CATEGORIES.includes(record.category)) errors.push('invalid_category');
  const int = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  if (!int(record.openTickets, 1000000)) errors.push('invalid_open_tickets');
  if (!int(record.overdueTickets, 1000000)) errors.push('invalid_overdue_tickets');
  else if (int(record.openTickets, 1000000) && record.overdueTickets > record.openTickets) errors.push('overdue_exceeds_open');
  if (!int(record.highSeverityTickets, 1000000)) errors.push('invalid_high_severity_tickets');
  else if (int(record.openTickets, 1000000) && record.highSeverityTickets > record.openTickets) errors.push('severity_exceeds_open');
  if (!int(record.medianAgeDays, 3650)) errors.push('invalid_median_age');
  if (!int(record.sensitiveSiteCount, 1000)) errors.push('invalid_sensitive_site_count');
  if (!int(record.forecastNewTickets, 1000000)) errors.push('invalid_forecast');
  if (!(typeof record.prevCoverageRatio === 'number' && record.prevCoverageRatio >= 0 && record.prevCoverageRatio <= 1)) {
    errors.push('invalid_prev_coverage');
  }
  if (typeof record.sourceId !== 'string' || record.sourceId.length === 0 || record.sourceId.length > 64) errors.push('invalid_source_id');
  if (parseTimestamp(record.sourceTimestamp) === null) errors.push('invalid_source_timestamp');
  return { ok: errors.length === 0, errors };
}

export function validateCrewTypes(crewTypes) {
  const errors = [];
  if (!Array.isArray(crewTypes) || crewTypes.length === 0) return { ok: false, errors: ['crew_types_required'] };
  const ids = new Set();
  const cats = new Set();
  crewTypes.forEach((c, i) => {
    if (!c || typeof c !== 'object') {
      errors.push(`crew_${i}:not_object`);
      return;
    }
    if (typeof c.id !== 'string' || !ID_PATTERN.test(c.id)) errors.push(`crew_${i}:invalid_id`);
    else if (ids.has(c.id)) errors.push(`crew_${i}:duplicate_id`);
    else ids.add(c.id);
    if (!SERVICE_CATEGORIES.includes(c.category)) errors.push(`crew_${i}:invalid_category`);
    else if (cats.has(c.category)) errors.push(`crew_${i}:category_already_served`);
    else cats.add(c.category);
    if (!Number.isInteger(c.ticketsPerCrewPerWeek) || c.ticketsPerCrewPerWeek < 1 || c.ticketsPerCrewPerWeek > 1000) errors.push(`crew_${i}:invalid_capacity`);
    if (!Number.isInteger(c.available) || c.available < 0 || c.available > 10000) errors.push(`crew_${i}:invalid_available`);
    if (c.requiresEquipment !== undefined) {
      const q = c.requiresEquipment;
      if (!q || typeof q.type !== 'string' || !ID_PATTERN.test(q.type) || !Number.isInteger(q.perCrew) || q.perCrew < 1 || q.perCrew > 100) {
        errors.push(`crew_${i}:invalid_equipment_requirement`);
      }
    }
  });
  return { ok: errors.length === 0, errors };
}

export function normalizeDemand(records, rulesInput) {
  const rules = mergeRules(rulesInput);
  if (!Array.isArray(records)) throw new TypeError('records_must_be_array');
  if (records.length > rules.maxCells) throw new RangeError('too_many_records');
  const accepted = [];
  const rejected = [];
  const seen = new Map();
  let duplicatesDropped = 0;
  records.forEach((record, index) => {
    const check = validateDemandRecord(record);
    if (!check.ok) {
      rejected.push({ index, reasons: check.errors });
      return;
    }
    const key = `${record.wardId}|${record.category}`;
    const sig = JSON.stringify([...DEMAND_KEYS].sort().map((k) => record[k]));
    if (seen.has(key)) {
      if (seen.get(key) === sig) duplicatesDropped += 1;
      else rejected.push({ index, reasons: ['conflicting_duplicate'] });
      return;
    }
    seen.set(key, sig);
    const clean = {};
    for (const k of DEMAND_KEYS) clean[k] = record[k];
    accepted.push(clean);
  });
  accepted.sort((a, b) => (a.wardId + a.category < b.wardId + b.category ? -1 : 1));
  return { accepted, rejected, duplicatesDropped };
}

// ---------------------------------------------------------------------------------
// Priority scoring (transparent)
// ---------------------------------------------------------------------------------

export function scoreCell(record, rulesInput) {
  const rules = mergeRules(rulesInput);
  const open = Math.max(record.openTickets, 1);
  const raw = {
    overdue: record.overdueTickets / open,
    severity: record.highSeverityTickets / open,
    sensitive_sites: Math.min(1, record.sensitiveSiteCount / rules.sensitiveSiteCap),
    age: Math.min(1, record.medianAgeDays / rules.ageCapDays),
    forecast_pressure: Math.min(1, record.forecastNewTickets / open),
    equity_gap: 1 - record.prevCoverageRatio,
  };
  const factors = FACTOR_NAMES.map((name) => {
    const value = Math.min(1, Math.max(0, raw[name]));
    const weight = rules.weights[name];
    return { name, value: round(value, 4), weight, contribution: round(value * weight, 4) };
  });
  const weighted = factors.reduce((s, f) => s + f.contribution, 0);
  const priority = round(Math.max(rules.priorityFloor, weighted), 4);
  return { priority, factors };
}

// ---------------------------------------------------------------------------------
// Optimiser
// ---------------------------------------------------------------------------------

function cellValue(cell, units, capacity) {
  const served = Math.min(cell.load, units * capacity);
  return { served, value: cell.priority * served };
}

function marginal(cell, unitsNow, capacity) {
  return cell.priority * Math.max(0, Math.min(capacity, cell.load - unitsNow * capacity));
}

function maxUsefulUnits(cell, capacity) {
  return Math.ceil(cell.load / capacity);
}

/**
 * Allocate `available` crew units across `cells` (each {key, wardId, priority, load}).
 * Returns Map key -> units. Deterministic: ties go to higher priority, then key order.
 */
export function allocateUnits(cells, available, capacity, options = {}) {
  const rules = mergeRules(options);
  const alloc = new Map(cells.map((c) => [c.key, 0]));
  const wardUnits = new Map();
  let left = available;
  const totalCap = Math.max(1, Math.floor(rules.maxWardShare * available + EPS));
  const canTake = (cell) =>
    alloc.get(cell.key) < maxUsefulUnits(cell, capacity) && (wardUnits.get(cell.wardId) || 0) < totalCap;
  const give = (cell) => {
    alloc.set(cell.key, alloc.get(cell.key) + 1);
    wardUnits.set(cell.wardId, (wardUnits.get(cell.wardId) || 0) + 1);
    left -= 1;
  };
  const order = [...cells].sort((a, b) => b.priority - a.priority || (a.key < b.key ? -1 : 1));
  if (rules.equityFloor) {
    for (const cell of order) {
      if (left <= 0) break;
      if (cell.load > 0 && canTake(cell)) give(cell);
    }
  }
  while (left > 0) {
    let best = null;
    let bestGain = 0;
    for (const cell of order) {
      if (!canTake(cell)) continue;
      const g = marginal(cell, alloc.get(cell.key), capacity);
      if (g > bestGain + EPS) {
        best = cell;
        bestGain = g;
      }
    }
    if (best === null) break;
    give(best);
  }
  return alloc;
}

function objective(cells, alloc, capacity) {
  let value = 0;
  let served = 0;
  let load = 0;
  for (const c of cells) {
    const r = cellValue(c, alloc.get(c.key) || 0, capacity);
    value += r.value;
    served += r.served;
    load += c.load;
  }
  return { value: round(value, 3), served: round(served, 1), load, coverage: load === 0 ? 1 : round(served / load, 4) };
}

function equalSplit(cells, available, capacity) {
  const alloc = new Map(cells.map((c) => [c.key, 0]));
  const order = [...cells].sort((a, b) => (a.key < b.key ? -1 : 1));
  let left = available;
  let progressed = true;
  while (left > 0 && progressed) {
    progressed = false;
    for (const c of order) {
      if (left <= 0) break;
      if (alloc.get(c.key) < maxUsefulUnits(c, capacity)) {
        alloc.set(c.key, alloc.get(c.key) + 1);
        left -= 1;
        progressed = true;
      }
    }
  }
  return alloc;
}

function proportionalSplit(cells, available, capacity) {
  const alloc = new Map(cells.map((c) => [c.key, 0]));
  const total = cells.reduce((s, c) => s + c.load, 0);
  if (total === 0) return alloc;
  const shares = cells.map((c) => ({ c, exact: (available * c.load) / total }));
  let used = 0;
  for (const s of shares) {
    const n = Math.min(Math.floor(s.exact), maxUsefulUnits(s.c, capacity));
    alloc.set(s.c.key, n);
    used += n;
  }
  const rem = shares
    .map((s) => ({ ...s, frac: s.exact - Math.floor(s.exact) }))
    .sort((a, b) => b.frac - a.frac || (a.c.key < b.c.key ? -1 : 1));
  for (const s of rem) {
    if (used >= available) break;
    if (alloc.get(s.c.key) < maxUsefulUnits(s.c, capacity)) {
      alloc.set(s.c.key, alloc.get(s.c.key) + 1);
      used += 1;
    }
  }
  return alloc;
}

function seededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function buildCells(records, rules, wardFilter) {
  return records
    .filter((r) => !wardFilter || wardFilter.has(r.wardId))
    .map((r) => {
      const s = scoreCell(r, rules);
      return {
        key: `${r.wardId}|${r.category}`,
        wardId: r.wardId,
        category: r.category,
        load: r.openTickets + r.forecastNewTickets,
        priority: s.priority,
        factors: s.factors,
        record: r,
      };
    });
}

function effectiveUnits(crew, equipmentLeft) {
  if (!crew.requiresEquipment) return { units: crew.available, blockedBy: null };
  const have = equipmentLeft[crew.requiresEquipment.type] || 0;
  const byEquipment = Math.floor(have / crew.requiresEquipment.perCrew);
  return byEquipment >= crew.available ? { units: crew.available, blockedBy: null } : { units: byEquipment, blockedBy: crew.requiresEquipment.type };
}

/**
 * Build a recommended allocation plan.
 *
 * @param {object} input {demand, crewTypes, equipment?, rules?, asOf?, wardIds?}
 */
export function buildPlan(input) {
  const checkedRules = validateRules(input.rules);
  if (!checkedRules.ok) throw new RangeError(`invalid_rules:${checkedRules.errors.join(',')}`);
  const rules = checkedRules.rules;
  const crewCheck = validateCrewTypes(input.crewTypes);
  if (!crewCheck.ok) throw new RangeError(`invalid_crew_types:${crewCheck.errors.join(',')}`);
  const equipment = input.equipment || {};
  for (const [k, v] of Object.entries(equipment)) {
    if (!ID_PATTERN.test(k) || !Number.isInteger(v) || v < 0 || v > 100000) throw new RangeError(`invalid_equipment:${k}`);
  }

  const normalized = normalizeDemand(input.demand || [], rules);
  const wardFilter = input.wardIds && input.wardIds.length > 0 ? new Set(input.wardIds) : null;
  const equipmentLeft = { ...equipment };
  const asOfMs = input.asOf ? parseTimestamp(input.asOf) : null;

  // Freshness from the oldest source timestamp among used rows.
  const used = normalized.accepted.filter((r) => !wardFilter || wardFilter.has(r.wardId));
  let oldest = null;
  let newest = null;
  for (const r of used) {
    const t = parseTimestamp(r.sourceTimestamp);
    if (oldest === null || t < oldest) oldest = t;
    if (newest === null || t > newest) newest = t;
  }
  let freshness = { status: 'unknown', oldestAgeDays: null };
  if (asOfMs !== null && oldest !== null) {
    const age = Math.max(0, Math.round((asOfMs - oldest) / DAY_MS));
    freshness = { status: age > rules.staleAfterDays ? 'stale' : 'fresh', oldestAgeDays: age };
  }

  const assignments = [];
  const unallocated = [];
  const crewSummary = [];
  const evaluation = { byCrewType: {} };
  const sensitivity = { runs: rules.sensitivityRuns, spread: rules.sensitivitySpread, cells: [] };
  const crewsSorted = [...input.crewTypes].sort((a, b) => (a.id < b.id ? -1 : 1));

  for (const crew of crewsSorted) {
    const cells = buildCells(used.filter((r) => r.category === crew.category), rules, null);
    const { units, blockedBy } = effectiveUnits(crew, equipmentLeft);
    const alloc = allocateUnits(cells, units, crew.ticketsPerCrewPerWeek, rules);
    let unitsUsed = 0;
    for (const cell of cells) {
      const n = alloc.get(cell.key);
      unitsUsed += n;
      const served = Math.min(cell.load, n * crew.ticketsPerCrewPerWeek);
      assignments.push({
        wardId: cell.wardId,
        category: cell.category,
        crewType: crew.id,
        units: n,
        recommendedUnits: n,
        servedTickets: served,
        unmetTickets: cell.load - served,
        load: cell.load,
        priority: cell.priority,
        factors: cell.factors,
        overridden: false,
        explanation: explainCell(cell, n, crew),
      });
    }
    if (crew.requiresEquipment) {
      equipmentLeft[crew.requiresEquipment.type] = (equipmentLeft[crew.requiresEquipment.type] || 0) - unitsUsed * crew.requiresEquipment.perCrew;
    }
    const idle = units - unitsUsed;
    crewSummary.push({
      crewType: crew.id,
      category: crew.category,
      available: crew.available,
      usableGivenEquipment: units,
      equipmentBlockedBy: blockedBy,
      allocated: unitsUsed,
      idle,
      idleReason: idle > 0 ? 'no remaining demand or ward share cap reached' : null,
    });
    if (cells.length === 0 && crew.available > 0) unallocated.push({ crewType: crew.id, reason: 'no_demand_for_category' });

    // Evaluation against baselines.
    const opt = objective(cells, alloc, crew.ticketsPerCrewPerWeek);
    const eq = objective(cells, equalSplit(cells, units, crew.ticketsPerCrewPerWeek), crew.ticketsPerCrewPerWeek);
    const prop = objective(cells, proportionalSplit(cells, units, crew.ticketsPerCrewPerWeek), crew.ticketsPerCrewPerWeek);
    const best = Math.max(eq.value, prop.value);
    evaluation.byCrewType[crew.id] = {
      optimizer: opt,
      equalSplit: eq,
      proportionalToLoad: prop,
      valueGainOverBestBaseline: best > 0 ? round((opt.value - best) / best, 4) : null,
      note: 'Value is priority-weighted tickets served under the published rules, not a measured outcome.',
    };

    // Sensitivity: perturb counts with a seeded RNG, re-run, report allocation ranges.
    const rng = seededRng(1000 + crew.id.length * 7 + units);
    const lo = new Map(cells.map((c) => [c.key, alloc.get(c.key)]));
    const hi = new Map(cells.map((c) => [c.key, alloc.get(c.key)]));
    for (let run = 0; run < rules.sensitivityRuns; run += 1) {
      const perturbed = cells.map((c) => {
        const f = () => 1 + rules.sensitivitySpread * (rng() * 2 - 1);
        const open = Math.max(0, Math.round(c.record.openTickets * f()));
        const rec = {
          ...c.record,
          openTickets: open,
          overdueTickets: Math.min(open, Math.round(c.record.overdueTickets * f())),
          highSeverityTickets: Math.min(open, Math.round(c.record.highSeverityTickets * f())),
          forecastNewTickets: Math.max(0, Math.round(c.record.forecastNewTickets * f())),
        };
        const s = scoreCell(rec, rules);
        return { ...c, load: rec.openTickets + rec.forecastNewTickets, priority: s.priority };
      });
      const a = allocateUnits(perturbed, units, crew.ticketsPerCrewPerWeek, rules);
      for (const c of cells) {
        lo.set(c.key, Math.min(lo.get(c.key), a.get(c.key)));
        hi.set(c.key, Math.max(hi.get(c.key), a.get(c.key)));
      }
    }
    for (const c of cells) {
      sensitivity.cells.push({ wardId: c.wardId, category: c.category, crewType: crew.id, minUnits: lo.get(c.key), maxUnits: hi.get(c.key), stable: hi.get(c.key) - lo.get(c.key) <= 1 });
    }
  }

  const stableShare = sensitivity.cells.length === 0 ? null : round(sensitivity.cells.filter((c) => c.stable).length / sensitivity.cells.length, 3);
  const unservedWards = [...new Set(assignments.filter((a) => a.units === 0 && a.load > 0).map((a) => a.wardId))].sort();
  const fairness = {
    cellsWithDemandButNoCrew: assignments.filter((a) => a.units === 0 && a.load > 0).map((a) => ({ wardId: a.wardId, category: a.category, priority: a.priority })),
    wardsWithAnyUnservedDemand: unservedWards,
    maxWardShare: rules.maxWardShare,
  };

  const confidenceFactors = [
    { name: 'inputs_fresh', met: freshness.status === 'fresh' },
    { name: 'no_rejected_rows', met: normalized.rejected.length === 0 },
    { name: 'allocation_stable_under_perturbation', met: stableShare !== null && stableShare >= 0.8 },
    { name: 'all_demand_covered_or_explained', met: unallocated.length === 0 },
  ];
  const met = confidenceFactors.filter((f) => f.met).length;

  const plan = {
    status: 'proposed',
    requiresHumanApproval: true,
    advisory: true,
    versions: { schema: SCHEMA_VERSION, optimizer: OPTIMIZER_VERSION, rules: rules.version },
    asOf: input.asOf || null,
    rulesPublished: { weights: { ...rules.weights }, sensitiveSiteCap: rules.sensitiveSiteCap, ageCapDays: rules.ageCapDays, priorityFloor: rules.priorityFloor, maxWardShare: rules.maxWardShare, equityFloor: rules.equityFloor },
    provenance: {
      sources: [...new Set(used.map((r) => r.sourceId))].sort(),
      newestSourceTimestamp: newest === null ? null : new Date(newest).toISOString(),
      oldestSourceTimestamp: oldest === null ? null : new Date(oldest).toISOString(),
    },
    dataQuality: { rowsUsed: used.length, rowsRejected: normalized.rejected.length, rejected: normalized.rejected, duplicatesDropped: normalized.duplicatesDropped, freshness },
    assignments,
    crewSummary,
    unallocated,
    fairness,
    evaluation,
    sensitivity: { ...sensitivity, stableShare },
    confidence: { label: met >= 4 ? 'high' : met >= 2 ? 'medium' : 'low', factors: confidenceFactors },
    assumptions: [
      'Priority weights are policy assumptions published with the plan; they are not learned from data.',
      'One crew serves one category; capacity is tickets per crew per week and is the same for every ward.',
      'Load is open tickets plus the forecast of new tickets for the week.',
      'Allocation maximises priority-weighted tickets served; it is not a measured outcome.',
      'The plan is advisory and must be approved by a person. It must not be used to deny or reduce service on its own.',
    ],
    overrides: [],
    approval: null,
    manualFallback: 'If the plan is rejected or unavailable, keep last week roster and use the proportional-to-load split in evaluation as a starting point.',
  };
  plan.summary = summarizePlan(plan);
  return plan;
}

export function explainCell(cell, units, crew) {
  const top = [...cell.factors].sort((a, b) => b.contribution - a.contribution || (a.name < b.name ? -1 : 1)).slice(0, 2);
  const why = top.filter((f) => f.contribution > 0).map((f) => f.name.replace(/_/g, ' ')).join(' and ') || 'baseline priority';
  return `Ward ${cell.wardId}, ${cell.category.replace(/_/g, ' ')}: ${units} ${crew.id} crew(s) recommended for a load of ${cell.load} tickets (capacity ${crew.ticketsPerCrewPerWeek} per crew). Priority ${cell.priority}, mainly from ${why}.`;
}

export function summarizePlan(plan) {
  const total = plan.assignments.reduce((s, a) => s + a.units, 0);
  const unmet = plan.assignments.reduce((s, a) => s + a.unmetTickets, 0);
  return `Proposed plan (advisory, needs approval): ${total} crew units across ${plan.assignments.length} ward-category cells, ${unmet} tickets left unserved this week. Confidence: ${plan.confidence.label}. Input freshness: ${plan.dataQuality.freshness.status}.`;
}

// ---------------------------------------------------------------------------------
// Audit log, overrides, approval, corrections
// ---------------------------------------------------------------------------------

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Hash-chained append-only log. FNV-1a is NOT cryptographic: tamper evidence only. */
export function createAuditLog() {
  const entries = [];
  return {
    append(type, actorRole, actorId, at, details = {}) {
      const prev = entries.length === 0 ? '00000000' : entries[entries.length - 1].hash;
      const body = { seq: entries.length + 1, type, actorRole, actorId: String(actorId).slice(0, 64), at, details };
      const entry = { ...body, prev, hash: fnv1a(prev + JSON.stringify(body)) };
      entries.push(entry);
      return entry;
    },
    entries: () => entries.map((e) => ({ ...e })),
    verify() {
      let prev = '00000000';
      for (const e of entries) {
        const { prev: p, hash, ...body } = e;
        if (p !== prev || fnv1a(prev + JSON.stringify(body)) !== hash) return false;
        prev = hash;
      }
      return true;
    },
  };
}

/**
 * Official override of one cell. Total crews of that type may not exceed what is available,
 * the reason is mandatory, and the original recommendation is kept. Returns a new plan.
 */
export function applyOverride(plan, request, crewTypes, auditLog, rulesInput) {
  const rules = mergeRules(rulesInput);
  const { actorRole, actorId, wardId, category, units, reason, at } = request || {};
  if (!can(actorRole, 'override')) throw new Error('forbidden');
  if (plan.status === 'approved') throw new Error('plan_already_approved');
  if (typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 500) throw new Error('reason_required');
  if (!Number.isInteger(units) || units < 0) throw new Error('invalid_units');
  const idx = plan.assignments.findIndex((a) => a.wardId === wardId && a.category === category);
  if (idx < 0) throw new Error('cell_not_in_plan');
  const cell = plan.assignments[idx];
  const crew = (crewTypes || []).find((c) => c.id === cell.crewType);
  if (!crew) throw new Error('unknown_crew_type');
  const otherUnits = plan.assignments.filter((a, i) => a.crewType === cell.crewType && i !== idx).reduce((s, a) => s + a.units, 0);
  const summary = plan.crewSummary.find((s) => s.crewType === cell.crewType);
  if (otherUnits + units > summary.usableGivenEquipment) throw new Error('exceeds_available_crews');
  if (units > Math.max(cell.recommendedUnits, 1) * rules.maxOverrideRatio + 1) throw new Error('override_out_of_bounds');
  const served = Math.min(cell.load, units * crew.ticketsPerCrewPerWeek);
  const assignments = plan.assignments.map((a, i) =>
    i === idx ? { ...a, units, servedTickets: served, unmetTickets: cell.load - served, overridden: true } : a,
  );
  const crewSummary = plan.crewSummary.map((s) => {
    if (s.crewType !== cell.crewType) return s;
    const allocated = otherUnits + units;
    return { ...s, allocated, idle: s.usableGivenEquipment - allocated };
  });
  const record = { wardId, category, crewType: cell.crewType, from: cell.units, to: units, recommended: cell.recommendedUnits, reason: reason.trim(), actorRole, actorId: String(actorId).slice(0, 64), at };
  const next = { ...plan, assignments, crewSummary, overrides: [...plan.overrides, record], status: 'proposed' };
  next.summary = summarizePlan(next);
  if (auditLog) auditLog.append('allocation_override', actorRole, actorId, at, { wardId, category, from: cell.units, to: units });
  return next;
}

/** Approve a plan. The approver must differ from every person who proposed or overrode. */
export function approvePlan(plan, request, auditLog) {
  const { actorRole, actorId, proposedBy, at, note } = request || {};
  if (!can(actorRole, 'approve')) throw new Error('forbidden');
  if (plan.status === 'approved') throw new Error('plan_already_approved');
  const involved = new Set([proposedBy, ...plan.overrides.map((o) => o.actorId)].filter(Boolean));
  if (involved.has(String(actorId))) throw new Error('self_approval_not_allowed');
  if (typeof note !== 'string' || note.trim().length < 5) throw new Error('note_required');
  const next = { ...plan, status: 'approved', approval: { by: String(actorId).slice(0, 64), at, note: note.trim() } };
  if (auditLog) auditLog.append('plan_approved', actorRole, actorId, at, { overrides: plan.overrides.length });
  return next;
}

/** Source-data correction workflow: open -> accepted | rejected. */
export function submitCorrection(request, auditLog) {
  const { actorRole, actorId, wardId, category, field, proposedValue, reason, at } = request || {};
  if (!can(actorRole, 'submit_correction')) throw new Error('forbidden');
  if (!ID_PATTERN.test(String(wardId)) || !SERVICE_CATEGORIES.includes(category)) throw new Error('invalid_target');
  const fields = ['openTickets', 'overdueTickets', 'highSeverityTickets', 'medianAgeDays', 'sensitiveSiteCount', 'forecastNewTickets'];
  if (!fields.includes(field)) throw new Error('invalid_field');
  if (!Number.isInteger(proposedValue) || proposedValue < 0 || proposedValue > 1000000) throw new Error('invalid_value');
  if (typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 500) throw new Error('reason_required');
  const correction = {
    id: `corr-${fnv1a(`${wardId}|${category}|${field}|${proposedValue}|${at}`)}`,
    status: 'open',
    wardId,
    category,
    field,
    proposedValue,
    reason: reason.trim(),
    submittedBy: String(actorId).slice(0, 64),
    submittedAt: at,
    resolution: null,
  };
  if (auditLog) auditLog.append('correction_submitted', actorRole, actorId, at, { id: correction.id, wardId, category, field });
  return correction;
}

export function resolveCorrection(correction, decision, auditLog) {
  const { actorRole, actorId, accept, note, at } = decision || {};
  if (!can(actorRole, 'resolve_correction')) throw new Error('forbidden');
  if (correction.status !== 'open') throw new Error('already_resolved');
  if (typeof note !== 'string' || note.trim().length < 5) throw new Error('note_required');
  if (String(actorId) === correction.submittedBy) throw new Error('self_review_not_allowed');
  const next = { ...correction, status: accept ? 'accepted' : 'rejected', resolution: { by: String(actorId).slice(0, 64), at, note: note.trim() } };
  if (auditLog) auditLog.append('correction_resolved', actorRole, actorId, at, { id: correction.id, status: next.status });
  return next;
}

/** Return corrected copies of demand rows. Only accepted corrections are applied; inputs are not mutated. */
export function applyAcceptedCorrections(records, corrections, sourceId = 'correction', at = '1970-01-01T00:00:00Z') {
  const out = records.map((r) => ({ ...r }));
  for (const c of corrections.filter((x) => x.status === 'accepted')) {
    const row = out.find((r) => r.wardId === c.wardId && r.category === c.category);
    if (!row) continue;
    row[c.field] = c.proposedValue;
    if (row.overdueTickets > row.openTickets) row.overdueTickets = row.openTickets;
    if (row.highSeverityTickets > row.openTickets) row.highSeverityTickets = row.openTickets;
    row.sourceId = sourceId;
    row.sourceTimestamp = at;
  }
  return out;
}

// ---------------------------------------------------------------------------------
// Views, export, fallback
// ---------------------------------------------------------------------------------

/**
 * Role-aware projection. Public: published rules, per-ward crew totals and the summary only.
 * Ward officers see only their wards. Others see the full plan.
 */
export function projectForRole(plan, role, wardIds = []) {
  if (!ROLES.includes(role)) throw new Error('forbidden');
  if (role === 'public') {
    const perWard = {};
    for (const a of plan.assignments) perWard[a.wardId] = (perWard[a.wardId] || 0) + a.units;
    return {
      status: plan.status,
      advisory: true,
      versions: plan.versions,
      asOf: plan.asOf,
      freshness: plan.dataQuality.freshness,
      rulesPublished: plan.rulesPublished,
      assumptions: plan.assumptions,
      crewUnitsByWard: Object.fromEntries(Object.entries(perWard).sort()),
      summary: plan.summary,
    };
  }
  if (role === 'ward_officer') {
    return { ...plan, assignments: plan.assignments.filter((a) => wardIds.includes(a.wardId)), sensitivity: undefined, overrides: plan.overrides.filter((o) => wardIds.includes(o.wardId)), fairness: undefined };
  }
  return plan;
}

function csvCell(value) {
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportPlanCsv(plan, role) {
  if (!can(role, 'export')) throw new Error('forbidden');
  const header = ['ward_id', 'category', 'crew_type', 'units', 'recommended_units', 'load', 'served', 'unmet', 'priority', 'overridden', 'status', 'optimizer_version'];
  const lines = [header.join(',')];
  for (const a of plan.assignments) {
    lines.push([a.wardId, a.category, a.crewType, a.units, a.recommendedUnits, a.load, a.servedTickets, a.unmetTickets, a.priority, a.overridden, plan.status, plan.versions.optimizer].map(csvCell).join(','));
  }
  return `${lines.join('\n')}\n`;
}

/** Table rows (text alternative to any chart or map). */
export function planTableRows(plan) {
  return plan.assignments.map((a) => ({ ward: a.wardId, category: a.category, crews: a.units, load: a.load, unmet: a.unmetTickets, note: a.overridden ? `manually set (recommended ${a.recommendedUnits})` : a.explanation }));
}

/**
 * Plan with fallback. If the optimiser cannot run (bad rules, bad crew data) or no demand
 * rows are valid, return a deterministic proportional-to-load rule plan, labelled as such,
 * or a manual-fallback result when even that is impossible.
 */
function proportionalFallbackPlan(input) {
  const crewCheck = validateCrewTypes(input.crewTypes);
  if (!crewCheck.ok) return null;
  let normalized;
  try {
    normalized = normalizeDemand(input.demand || [], input.rules);
  } catch {
    return null;
  }
  if (normalized.accepted.length === 0) return null;
  const rules = mergeRules({});
  const assignments = [];
  for (const crew of [...input.crewTypes].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const cells = buildCells(normalized.accepted.filter((r) => r.category === crew.category), rules, null);
    const alloc = proportionalSplit(cells, crew.available, crew.ticketsPerCrewPerWeek);
    for (const c of cells) {
      const n = alloc.get(c.key);
      const served = Math.min(c.load, n * crew.ticketsPerCrewPerWeek);
      assignments.push({ wardId: c.wardId, category: c.category, crewType: crew.id, units: n, recommendedUnits: n, load: c.load, servedTickets: served, unmetTickets: c.load - served, priority: c.priority, overridden: false, explanation: 'Proportional to load (fallback rule).' });
    }
  }
  return {
    status: 'proposed',
    method: 'rule_proportional_fallback',
    advisory: true,
    requiresHumanApproval: true,
    assignments,
    overrides: [],
    summary: 'Optimizer unavailable. Proportional-to-load fallback shown. Review manually before use.',
    versions: { schema: SCHEMA_VERSION, optimizer: 'fallback', rules: RULESET_VERSION },
  };
}

export function buildPlanWithFallback(input) {
  let reason = 'no_valid_demand';
  try {
    const plan = buildPlan(input);
    if (plan.dataQuality.rowsUsed > 0) return { degraded: false, plan };
  } catch (err) {
    reason = err && err.message ? String(err.message).slice(0, 160) : 'optimizer_failed';
  }
  const fallback = proportionalFallbackPlan(input);
  if (fallback) return { degraded: true, reason, plan: fallback };
  return { degraded: true, reason, plan: null, manualFallback: 'Use last week roster and file a data correction request.' };
}

/** Retry wrapper for an injected loader of demand rows. */
export async function buildPlanFromSource({ fetchDemand, retries = 2, ...rest }) {
  let lastError = 'fetch_failed';
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const demand = await fetchDemand();
      return { attempts: attempt + 1, ...buildPlanWithFallback({ ...rest, demand }) };
    } catch (err) {
      lastError = err && err.message ? String(err.message).slice(0, 120) : 'fetch_failed';
    }
  }
  return { attempts: retries + 1, degraded: true, reason: `source_unavailable:${lastError}`, plan: null, manualFallback: 'Use last week roster and file a data correction request.' };
}

// ---------------------------------------------------------------------------------
// Synthetic fixtures (tests and demos only)
// ---------------------------------------------------------------------------------

/** Deterministic synthetic demand rows. NOT real data. */
export function generateSyntheticDemand({ wards = 6, category = 'sanitation', seed = 5, asOfTimestamp = '2026-12-07T00:00:00Z' } = {}) {
  const rng = seededRng(seed);
  return Array.from({ length: wards }, (_, i) => {
    const open = 10 + Math.floor(rng() * 90);
    return {
      wardId: `W${i + 1}`,
      category,
      openTickets: open,
      overdueTickets: Math.floor(rng() * open * 0.6),
      highSeverityTickets: Math.floor(rng() * open * 0.3),
      medianAgeDays: Math.floor(rng() * 40),
      sensitiveSiteCount: Math.floor(rng() * 6),
      forecastNewTickets: Math.floor(rng() * 30),
      prevCoverageRatio: Math.round(rng() * 100) / 100,
      sourceId: 'synthetic-fixture',
      sourceTimestamp: asOfTimestamp,
    };
  });
}
