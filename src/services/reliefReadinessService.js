const NORMS_SOURCE = {
  label: 'Puducherry Gazette, G.O. Ms. No. 19 of 19 October 2023 (reproduces the MHA SDRF/NDRF norms)',
  url: 'https://styandptg.py.gov.in/2023/OCTOBER/EXTRAORDINARYPART-I/123-PART-I%20dated%2024-10-2023.pdf',
};

export const CLAIMS = [
  { id: 'death', title: 'Ex gratia after a death' },
  { id: 'disability', title: 'Loss of a limb or eye' },
  { id: 'landLoss', title: 'Farm land lost to landslide, avalanche or river change' },
  { id: 'artisan', title: 'Damaged tools or stock of an artisan' },
  { id: 'house', title: 'Damaged house' },
];

const conditions = {
  death: ['Certification of the cause of death from the appropriate authority'],
  disability: ['Certificate from a government hospital or dispensary doctor on the extent and cause of disability'],
  landLoss: [
    'Revenue records showing legitimate ownership of the land',
    'Small or marginal farmer status (this relief is limited to them)',
  ],
  artisan: ['Certification of the damage or loss, and its replacement, by the authority the government designates'],
};

/**
 * Dated rule versions. Add a new entry when a rule changes and leave older ones in place.
 * A claim with no entry is unknown, never assumed to need nothing.
 */
export const RULES = ['IN', 'PY'].flatMap((jurisdiction) =>
  Object.entries(conditions).map(([claim, requirements]) => ({
    jurisdiction,
    claim,
    version: '2022-26',
    effectiveFrom: '2022-04-01',
    effectiveTo: '2026-03-31',
    checkedOn: '2026-11-30',
    source: NORMS_SOURCE,
    requirements,
  }))
);

export const JURISDICTIONS = [
  { id: 'IN', title: 'National SDRF/NDRF norms' },
  { id: 'PY', title: 'Puducherry' },
  { id: 'OTHER', title: 'Another state or union territory' },
];

const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

export function validateRule(rule) {
  if (!rule?.jurisdiction || !rule.claim || !rule.version) return 'jurisdiction, claim and version are required';
  if (![rule.effectiveFrom, rule.effectiveTo, rule.checkedOn].every(isDate)) return 'dates must be YYYY-MM-DD';
  if (rule.effectiveFrom > rule.effectiveTo) return 'effectiveFrom is after effectiveTo';
  if (!/^https:\/\//.test(rule.source?.url || '')) return 'an https source is required';
  if (!Array.isArray(rule.requirements) || !rule.requirements.length) return 'requirements are missing';
  if (rule.requirements.some((item) => typeof item !== 'string' || !item.trim())) return 'a requirement is empty';
  return null;
}

const signature = (rule) => [...rule.requirements].sort().join('\n');

/**
 * status: current | stale | upcoming | conflict | invalid | unknown.
 * Stale rules are still listed so a resident can see what used to apply.
 */
export function findRequirements(jurisdiction, claim, today, rules = RULES) {
  if (!isDate(today)) return { status: 'invalid', rules: [], problem: 'today must be YYYY-MM-DD' };
  const matching = rules.filter((rule) => rule?.jurisdiction === jurisdiction && rule.claim === claim);
  if (!matching.length) return { status: 'unknown', rules: [] };
  const problem = matching.map(validateRule).find(Boolean);
  if (problem) return { status: 'invalid', rules: [], problem };

  const active = matching.filter((rule) => rule.effectiveFrom <= today && today <= rule.effectiveTo);
  if (active.length) {
    const conflict = new Set(active.map(signature)).size > 1;
    return { status: conflict ? 'conflict' : 'current', rules: conflict ? active : [active[0]] };
  }
  const past = matching.filter((rule) => rule.effectiveTo < today);
  if (past.length) {
    const latest = past.sort((a, b) => b.effectiveTo.localeCompare(a.effectiveTo));
    return { status: 'stale', rules: latest.filter((rule) => rule.effectiveTo === latest[0].effectiveTo) };
  }
  return { status: 'upcoming', rules: matching };
}

export const STATUS_TEXT = {
  current: 'These conditions are within their stated period.',
  stale: 'Out of date: the stated period has ended. Confirm with the local office before relying on this.',
  upcoming: 'These conditions are not in force yet.',
  conflict: 'Sources disagree. All versions are shown; ask the local office which one applies.',
  invalid: 'The saved rule is incomplete or malformed, so nothing is shown from it.',
  unknown: 'Unknown: no verified rule is recorded here. This does not mean no documents are needed.',
};

export function readiness(result, ticked = []) {
  const items = [...new Set(result.rules.flatMap((rule) => rule.requirements))];
  const done = items.filter((item) => ticked.includes(item)).length;
  return { items, done, total: items.length };
}
