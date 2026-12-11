// Shared engine for the civic learning games (NSoC'26 level-2 game issues).
//
// A game is a "pack": plain data in src/data/civicGames/<slug>.js. The engine
// validates a pack, shuffles it the same way every time (so tests and server
// rendering are stable) and scores answers. It never reads or stores anything
// about the player: progress lives in React state and is gone on reload.
//
// Three round types:
//   choose - read a fictional situation, pick one option.
//   match  - put each item into a category (a dropdown per item; dragging is optional).
//   order  - put steps in the right order (move up / move down buttons).

export const ROUND_TYPES = ['choose', 'match', 'order'];
export const MIN_ROUNDS = 5;
export const NOT_LIVE_NOTICE =
  'This is a practice game with invented people. It is not a government application and nothing you do here is sent anywhere.';

// Claims a learning game must not make: rules differ by service and State.
const OVERCLAIMS = [
  /universally accepted/i,
  /accepted everywhere/i,
  /accepted in every state/i,
  /always accepted/i,
  /always required/i,
  /never required/i,
  /guaranteed/i,
  /100% (?:safe|certain|sure)/i,
];

const OFFICIAL_HOST = /(^|\.)(gov\.in|nic\.in|india\.gov\.in|eci\.gov\.in)$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function plainText(value) {
  const s = text(value);
  return s.length > 0 && !/[<>]/.test(s);
}

function officialHttps(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && OFFICIAL_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

// Same input, same output: a small linear congruential generator seeded by a number.
export function seededShuffle(list, seed = 1) {
  const out = [...list];
  let state = (Math.abs(Math.trunc(seed)) % 2147483647) + 1;
  for (let i = out.length - 1; i > 0; i -= 1) {
    state = (state * 48271) % 2147483647;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Shuffle that never hands back the answer order unchanged (when there is more than one item).
export function displayOrder(list, seed = 1) {
  if (list.length < 2) return [...list];
  let attempt = 0;
  let shuffled = seededShuffle(list, seed);
  while (attempt < 8 && shuffled.every((item, i) => item === list[i])) {
    attempt += 1;
    shuffled = seededShuffle(list, seed + attempt * 7919);
  }
  return shuffled;
}

function checkRound(round, where, problems) {
  const add = (message) => problems.push(`${where}: ${message}`);
  if (!ROUND_TYPES.includes(round?.type)) return add(`type must be one of ${ROUND_TYPES.join(', ')}`);
  if (!plainText(round.prompt)) add('needs a prompt (plain text, no angle brackets)');
  if (round.scenario !== undefined && !plainText(round.scenario)) add('scenario must be plain text');
  if (!plainText(round.why)) add('needs a "why" line that explains the idea after the round');

  if (round.type === 'choose') {
    const options = Array.isArray(round.options) ? round.options : [];
    if (options.length < 2 || options.length > 5) add('needs 2 to 5 options');
    const ids = new Set();
    options.forEach((o, i) => {
      if (!text(o?.id) || ids.has(o.id)) add(`option ${i + 1} needs a unique id`);
      ids.add(o?.id);
      if (!plainText(o?.text)) add(`option ${i + 1} needs text`);
      if (!plainText(o?.explain)) add(`option ${i + 1} needs an explanation`);
    });
    if (!ids.has(round.answer)) add('answer must be the id of one option');
  }

  if (round.type === 'match') {
    const bins = Array.isArray(round.bins) ? round.bins : [];
    const items = Array.isArray(round.items) ? round.items : [];
    if (bins.length < 2 || bins.length > 5) add('needs 2 to 5 categories');
    if (items.length < 3 || items.length > 8) add('needs 3 to 8 items');
    const binIds = new Set();
    bins.forEach((b, i) => {
      if (!text(b?.id) || binIds.has(b.id)) add(`category ${i + 1} needs a unique id`);
      binIds.add(b?.id);
      if (!plainText(b?.label)) add(`category ${i + 1} needs a label`);
    });
    const itemIds = new Set();
    items.forEach((it, i) => {
      if (!text(it?.id) || itemIds.has(it.id)) add(`item ${i + 1} needs a unique id`);
      itemIds.add(it?.id);
      if (!plainText(it?.text)) add(`item ${i + 1} needs text`);
      if (!binIds.has(it?.bin)) add(`item ${i + 1} points to a category that does not exist`);
      if (!plainText(it?.explain)) add(`item ${i + 1} needs an explanation`);
    });
    const used = new Set(items.map((it) => it?.bin));
    bins.forEach((b) => {
      if (b && !used.has(b.id)) add(`category "${b.id}" has no item, so it gives the answer away or is pointless`);
    });
  }

  if (round.type === 'order') {
    const steps = Array.isArray(round.steps) ? round.steps : [];
    if (steps.length < 3 || steps.length > 7) add('needs 3 to 7 steps');
    const ids = new Set();
    steps.forEach((s, i) => {
      if (!text(s?.id) || ids.has(s.id)) add(`step ${i + 1} needs a unique id`);
      ids.add(s?.id);
      if (!plainText(s?.text)) add(`step ${i + 1} needs text`);
    });
    if (!plainText(round.orderNote)) add('needs an orderNote saying when the order can differ by State or office');
  }
}

// Returns a list of problems; an empty list means the pack is fit to publish.
export function validatePack(pack) {
  const problems = [];
  if (!pack || typeof pack !== 'object') return ['pack is missing'];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(text(pack.slug))) problems.push('slug must be lowercase words joined by hyphens');
  if (!Number.isInteger(pack.issue) || pack.issue <= 0) problems.push('issue must be the GitHub issue number');
  if (!plainText(pack.title)) problems.push('needs a title');
  if (!plainText(pack.summary)) problems.push('needs a summary');
  if (!plainText(pack.jurisdiction)) problems.push('needs a jurisdiction line (for example "India - rules differ by State")');
  if (!plainText(pack.fictional)) problems.push('needs a line saying the people and cases are invented');

  const sources = Array.isArray(pack.sources) ? pack.sources : [];
  if (sources.length === 0) problems.push('needs at least one official source');
  sources.forEach((s, i) => {
    if (!plainText(s?.label)) problems.push(`source ${i + 1} needs a label`);
    if (!officialHttps(s?.url)) problems.push(`source ${i + 1} must be an https link on a gov.in or nic.in site`);
    if (!ISO_DAY.test(text(s?.checkedOn)) || Number.isNaN(Date.parse(s.checkedOn))) {
      problems.push(`source ${i + 1} needs a last-verified date as YYYY-MM-DD`);
    }
  });

  const rounds = Array.isArray(pack.rounds) ? pack.rounds : [];
  if (rounds.length < MIN_ROUNDS) problems.push(`needs at least ${MIN_ROUNDS} rounds`);
  if (!rounds.some((r) => r?.type === 'order' || r?.type === 'match')) {
    problems.push('needs at least one match or order round so it is more than a quiz');
  }
  rounds.forEach((round, i) => checkRound(round, `round ${i + 1}`, problems));

  const everything = JSON.stringify(pack);
  OVERCLAIMS.forEach((re) => {
    if (re.test(everything)) problems.push(`contains an over-claim (${re}); say the requirement depends on the service and State instead`);
  });
  return problems;
}

export function latestVerified(pack) {
  return (pack.sources || []).map((s) => s.checkedOn).sort().pop() || null;
}

// A round that was never answered is neither right nor wrong: result is null.
export function scoreRound(round, response) {
  if (round.type === 'choose') {
    if (!response) return null;
    const picked = round.options.find((o) => o.id === response);
    return {
      correct: response === round.answer,
      score: response === round.answer ? 1 : 0,
      total: 1,
      lines: picked ? [picked.explain] : [],
    };
  }
  if (round.type === 'match') {
    const placed = response || {};
    if (round.items.some((it) => !placed[it.id])) return null;
    const lines = [];
    let right = 0;
    round.items.forEach((it) => {
      if (placed[it.id] === it.bin) right += 1;
      const bin = round.bins.find((b) => b.id === it.bin);
      lines.push(`${it.text}: ${placed[it.id] === it.bin ? 'right' : `goes under "${bin.label}"`}. ${it.explain}`);
    });
    return { correct: right === round.items.length, score: right, total: round.items.length, lines };
  }
  if (round.type === 'order') {
    const order = Array.isArray(response) ? response : [];
    if (order.length !== round.steps.length) return null;
    let right = 0;
    round.steps.forEach((step, i) => {
      if (order[i] === step.id) right += 1;
    });
    return {
      correct: right === round.steps.length,
      score: right,
      total: round.steps.length,
      lines: [`Usual order: ${round.steps.map((s, i) => `${i + 1}. ${s.text}`).join(' ')}`, round.orderNote],
    };
  }
  return null;
}

// answers: { [roundIndex]: response }. Returns totals plus per-round results.
export function summarise(pack, answers) {
  const results = pack.rounds.map((round, i) => scoreRound(round, answers[i]));
  const answered = results.filter(Boolean);
  const score = answered.reduce((n, r) => n + r.score, 0);
  const total = pack.rounds.reduce(
    (n, round) => n + (round.type === 'choose' ? 1 : round.type === 'match' ? round.items.length : round.steps.length),
    0,
  );
  return {
    results,
    score,
    total,
    answered: answered.length,
    roundsRight: answered.filter((r) => r.correct).length,
    complete: answered.length === pack.rounds.length,
  };
}

// First display order for an order round (never the answer order).
export function startingOrder(round, roundIndex = 0) {
  return displayOrder(round.steps.map((s) => s.id), roundIndex + 3);
}

export function moveStep(order, index, direction) {
  const target = index + direction;
  if (index < 0 || index >= order.length || target < 0 || target >= order.length) return order;
  const next = [...order];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

// Loads every pack in src/data/civicGames. Vite and Vitest both support import.meta.glob.
export function loadPacks() {
  const modules = import.meta.glob('../data/civicGames/*.js', { eager: true });
  return Object.values(modules)
    .map((m) => m.default)
    .filter(Boolean)
    .sort((a, b) => a.issue - b.issue);
}

export function findPack(slug, packs = loadPacks()) {
  return packs.find((p) => p.slug === slug) || null;
}
