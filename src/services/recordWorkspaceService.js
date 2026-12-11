/**
 * Record workspaces (NSoC'26 level-3 issues #3132 to #3200).
 *
 * A record workspace is a private, local-only notebook for one kind of civic
 * paperwork: electricity bills, a wage ledger, a canal rotation schedule, a
 * candidate affidavit and so on. Each workspace is a plain data definition in
 * src/data/recordWorkspaces/<slug>.js. This service holds everything the
 * definitions share:
 *
 *   - field values with an explicit state (entered, not known, left blank in
 *     the document, not applicable, unreadable), so a missing value is never
 *     silently read as zero;
 *   - money in whole paise and dates as calendar-checked ISO days, so the
 *     arithmetic a workspace shows can be repeated by hand;
 *   - a guard that refuses Aadhaar numbers, PAN, phone numbers, e-mail
 *     addresses and IFSC codes in typed text;
 *   - records, the chronology, field-by-field comparison of two records,
 *     and a plain-text packet for printing or saving;
 *   - storage that is off by default and kept only in this browser;
 *   - validateWorkspace, which every definition must pass (official sources,
 *     neutral wording, an invented example that analyses cleanly).
 *
 * Nothing here sends data anywhere.
 */

export const NOT_ADVICE =
  'This workspace helps you organise your own copies of records. It is not legal advice, it does not decide anyone\'s rights or fault, and nothing you enter is sent anywhere.';

export const VALUE_STATES = ['value', 'unknown', 'blank', 'na', 'unreadable'];
export const STATE_LABEL = {
  value: 'Entered',
  unknown: 'Not known',
  blank: 'Left blank in the document',
  na: 'Not applicable',
  unreadable: 'Unreadable in the document',
};
export const FIELD_KINDS = ['text', 'longtext', 'ref', 'date', 'number', 'money', 'select', 'yesno'];
export const FINDING_LEVELS = ['check', 'gap', 'note'];
export const FINDING_LABEL = {
  check: 'Worth checking',
  gap: 'Cannot be worked out yet',
  note: 'For information',
};
export const STORAGE_PREFIX = 'civic-record-workspace:';
export const STORAGE_VERSION = 1;

const OFFICIAL_HOST = /(^|\.)(gov\.in|nic\.in)$/i;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ID = /^[a-zA-Z][a-zA-Z0-9]*$/;

// Words that accuse, conclude or promise. A workspace organises records; it
// never says that someone did wrong or that a claim will succeed.
const ACCUSING = /\b(guilty|fraud(ulent)?|cheat(ed|ing|s)?|scam(s|med)?|corrupt(ion)?|illegal(ly)?|unlawful(ly)?|violat(ed|es|ion|ions)|crook(ed)?|looted?|embezzl\w*|bribe(s|d|ry)?|lied|liar)\b/i;
const PROMISING = /\b(you will (win|get|receive|be paid)|guarantee[sd]?|definitely entitled|certainly entitled|you are entitled to|sure to succeed|will be refunded)\b/i;

export const MAX_TEXT = 500;
export const MAX_LONGTEXT = 2000;
export const MAX_RECORDS = 500;

// ---------------------------------------------------------------- dates

/** Parse a YYYY-MM-DD string into a UTC day number, or null if it is not a real calendar day. */
export function dayNumber(iso) {
  if (typeof iso !== 'string') return null;
  const m = ISO_DAY.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return null;
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return Math.round(t / 86400000);
}

export function isIsoDay(iso) {
  return dayNumber(iso) !== null;
}

/** Whole days from a to b (b - a). Both must be valid ISO days. */
export function daysBetween(a, b) {
  const x = dayNumber(a);
  const y = dayNumber(b);
  if (x === null || y === null) return null;
  return y - x;
}

export function addDays(iso, n) {
  const x = dayNumber(iso);
  if (x === null || !Number.isInteger(n)) return null;
  return new Date((x + n) * 86400000).toISOString().slice(0, 10);
}

export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

// ---------------------------------------------------------------- numbers and money

/**
 * Parse a decimal number typed by a person. Accepts Indian or international
 * digit grouping ("1,23,456.5"), a leading minus and up to 6 decimals.
 * Returns a Number, or null when the text is not a plain number.
 */
export function parseNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const t = raw.trim().replace(/[\s,]/g, '');
  if (!/^-?\d+(\.\d{1,6})?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && Math.abs(n) < 1e12 ? n : null;
}

/**
 * Parse an amount of money into whole paise. Accepts "₹", "Rs", "Rs.",
 * "INR", digit grouping, a leading minus (a credit) and at most 2 decimals.
 * Returns an integer number of paise, or null.
 */
export function parseMoney(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) : null;
  if (typeof raw !== 'string') return null;
  let t = raw.trim().replace(/^(₹|rs\.?|inr)\s*/i, '').replace(/[\s,]/g, '');
  let negative = false;
  if (t.startsWith('-')) {
    negative = true;
    t = t.slice(1).replace(/^(₹|rs\.?|inr)/i, '');
  }
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  if (whole.length > 12) return null;
  const paise = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return negative ? -paise : paise;
}

function groupIndian(digits) {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/** Format whole paise as "₹1,23,456.78" (a credit as "-₹10.00"). */
export function formatMoney(paise) {
  if (!Number.isInteger(paise)) return 'not known';
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const p = String(abs % 100).padStart(2, '0');
  return `${sign}₹${groupIndian(String(rupees))}.${p}`;
}

/** Format a number with up to `dp` decimals, trimming trailing zeros. */
export function formatNumber(n, dp = 3) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 'not known';
  const fixed = n.toFixed(dp).replace(/\.?0+$/, '');
  const [i, f] = fixed.replace('-', '').split('.');
  return `${n < 0 ? '-' : ''}${groupIndian(i)}${f ? `.${f}` : ''}`;
}

/** Round to the nearest whole paisa, halves away from zero. */
export function roundPaise(x) {
  if (!Number.isFinite(x)) return null;
  return Math.sign(x) * Math.round(Math.abs(x));
}

// ---------------------------------------------------------------- personal identifiers

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/** True when a 12-digit string passes the Verhoeff check used by Aadhaar numbers. */
export function verhoeffValid(digits) {
  if (!/^\d+$/.test(digits)) return false;
  let c = 0;
  const rev = digits.split('').reverse().map(Number);
  for (let i = 0; i < rev.length; i += 1) c = VERHOEFF_D[c][VERHOEFF_P[i % 8][rev[i]]];
  return c === 0;
}

/**
 * Find personal identifiers in typed text. Returns a list of kinds found:
 * 'aadhaar', 'pan', 'phone', 'email', 'ifsc'. Aadhaar is only reported for
 * 12 digits that start with 2-9 and pass the Verhoeff check, so ordinary
 * 12-digit reference numbers are not refused by mistake.
 */
export function findPersonalIdentifiers(text) {
  if (typeof text !== 'string' || !text) return [];
  const found = new Set();
  for (const m of text.matchAll(/(?<!\d)(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})(?!\d)/g)) {
    const d = m[1] + m[2] + m[3];
    if (/^[2-9]/.test(d) && verhoeffValid(d)) found.add('aadhaar');
  }
  if (/(?<![A-Za-z])[A-Z]{3}[PCHABGJLFT][A-Z]\d{4}[A-Z](?![A-Za-z0-9])/.test(text)) found.add('pan');
  if (/(?<![\d])(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/.test(text)) found.add('phone');
  if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text)) found.add('email');
  if (/(?<![A-Za-z])[A-Z]{4}0[A-Z0-9]{6}(?![A-Za-z0-9])/.test(text)) found.add('ifsc');
  return [...found];
}

const IDENTIFIER_LABEL = {
  aadhaar: 'an Aadhaar number',
  pan: 'a PAN',
  phone: 'a phone number',
  email: 'an e-mail address',
  ifsc: 'a bank IFSC code',
};

export function identifierMessage(kinds) {
  const names = kinds.map((k) => IDENTIFIER_LABEL[k] || k);
  return `This looks like ${names.join(' and ')}. Leave it out: the workspace never needs it, and the export must stay safe to share.`;
}

// ---------------------------------------------------------------- definitions

function allStrings(value, path = '', out = []) {
  if (typeof value === 'string') {
    if (!/^https?:\/\//.test(value)) out.push([path, value]);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => allStrings(v, `${path}[${i}]`, out));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'example' || k === 'url') continue;
      allStrings(v, path ? `${path}.${k}` : k, out);
    }
  }
  return out;
}

/** Return the wording problem in a piece of text, or null. */
export function wordingProblem(text) {
  if (typeof text !== 'string') return null;
  const a = ACCUSING.exec(text);
  if (a) return `uses the accusing word "${a[0]}"`;
  const p = PROMISING.exec(text);
  if (p) return `promises an outcome ("${p[0]}")`;
  return null;
}

function officialUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && OFFICIAL_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Check a workspace definition. Returns a list of problems (empty when it is
 * fine). `today` is an ISO day used to refuse source dates in the future.
 */
export function validateWorkspace(ws, { today } = {}) {
  const problems = [];
  const p = (msg) => problems.push(msg);
  if (!ws || typeof ws !== 'object') return ['definition is not an object'];
  if (!SLUG.test(ws.slug || '')) p('slug must be lower-case words joined by hyphens');
  if (!Number.isInteger(ws.issue) || ws.issue <= 0) p('issue must be the GitHub issue number');
  for (const key of ['title', 'summary', 'jurisdiction', 'reviewNote']) {
    if (typeof ws[key] !== 'string' || ws[key].trim().length < 10) p(`${key} is missing or too short`);
  }
  if (!Array.isArray(ws.intro) || ws.intro.length === 0) p('intro needs at least one paragraph');
  if (!['device', 'none'].includes(ws.persistence)) p('persistence must be "device" or "none"');

  // Sources
  const sourceIds = new Set();
  if (!Array.isArray(ws.sources) || ws.sources.length < 2) p('at least two official sources are needed');
  for (const s of ws.sources || []) {
    if (!ID.test(s.id || '')) p(`source id "${s.id}" is not a plain identifier`);
    if (sourceIds.has(s.id)) p(`source id "${s.id}" is used twice`);
    sourceIds.add(s.id);
    if (!officialUrl(s.url)) p(`source ${s.id}: url must be https on a gov.in or nic.in host`);
    if (!isIsoDay(s.checkedOn)) p(`source ${s.id}: checkedOn must be a YYYY-MM-DD day`);
    else if (today && isIsoDay(today) && dayNumber(s.checkedOn) > dayNumber(today)) p(`source ${s.id}: checkedOn is in the future`);
    if (typeof s.label !== 'string' || s.label.length < 5) p(`source ${s.id}: label is missing`);
    if (typeof s.covers !== 'string' || s.covers.length < 10) p(`source ${s.id}: say what the source covers`);
  }
  const cites = (list, where) => {
    if (!Array.isArray(list) || list.length === 0) p(`${where} must cite at least one source`);
    for (const id of list || []) if (!sourceIds.has(id)) p(`${where} cites unknown source "${id}"`);
  };

  // Steps
  if (!Array.isArray(ws.steps) || ws.steps.length === 0) p('steps are missing');
  (ws.steps || []).forEach((s, i) => {
    if (typeof s.title !== 'string' || typeof s.what !== 'string') p(`step ${i + 1} needs a title and what`);
    cites(s.sources, `step ${i + 1}`);
  });

  // Checklists
  const checklistIds = new Set();
  for (const c of ws.checklists || []) {
    if (!ID.test(c.id || '') || checklistIds.has(c.id)) p(`checklist id "${c.id}" is missing or repeated`);
    checklistIds.add(c.id);
    if (!Array.isArray(c.items) || c.items.length === 0) p(`checklist ${c.id} has no items`);
  }

  // Glossary
  const terms = new Set();
  for (const g of ws.glossary || []) {
    if (!g.term || !g.meaning) p('every glossary entry needs a term and a meaning');
    if (terms.has(g.term)) p(`glossary term "${g.term}" is repeated`);
    terms.add(g.term);
  }

  // Provenance
  const provenance = ws.provenance || [];
  if (!Array.isArray(provenance) || provenance.length === 0) p('provenance options are missing');
  const provIds = new Set(provenance.map((x) => x.id));

  // Record types
  const typeIds = new Set();
  if (!Array.isArray(ws.recordTypes) || ws.recordTypes.length === 0) p('at least one record type is needed');
  for (const t of ws.recordTypes || []) {
    if (!ID.test(t.id || '') || typeIds.has(t.id)) p(`record type id "${t.id}" is missing or repeated`);
    typeIds.add(t.id);
    if (!t.label) p(`record type ${t.id} needs a label`);
    const fieldIds = new Set();
    for (const f of t.fields || []) {
      if (!ID.test(f.id || '') || fieldIds.has(f.id)) p(`${t.id}: field id "${f.id}" is missing or repeated`);
      fieldIds.add(f.id);
      if (!FIELD_KINDS.includes(f.kind)) p(`${t.id}.${f.id}: unknown kind "${f.kind}"`);
      if (f.kind === 'select' && (!Array.isArray(f.options) || f.options.length < 2)) p(`${t.id}.${f.id}: a select needs options`);
      for (const st of f.states || []) if (!VALUE_STATES.includes(st)) p(`${t.id}.${f.id}: unknown state "${st}"`);
    }
    if (!t.fields || t.fields.length === 0) p(`record type ${t.id} has no fields`);
    for (const d of t.dates || []) {
      const f = (t.fields || []).find((x) => x.id === d.field);
      if (!f || f.kind !== 'date') p(`${t.id}: chronology date "${d.field}" is not a date field`);
    }
    for (const pv of t.provenance || []) if (!provIds.has(pv)) p(`${t.id}: unknown provenance "${pv}"`);
  }

  // Questions (optional routing)
  if (ws.questions) {
    if (typeof ws.route !== 'function') p('questions need a route function');
    for (const q of ws.questions) {
      if (!ID.test(q.id || '')) p(`question id "${q.id}" is not a plain identifier`);
      if (!q.options || !q.options.some((o) => o.id === 'unsure')) p(`question ${q.id} needs an "unsure" option`);
    }
  }

  if (typeof ws.analyse !== 'function') p('analyse must be a function');

  // Wording
  for (const [path, text] of allStrings(ws)) {
    const w = wordingProblem(text);
    if (w) p(`${path} ${w}`);
  }

  // The invented example must load and analyse cleanly.
  if (ws.example && ws.example.today !== undefined && !isIsoDay(ws.example.today)) p('example.today must be a real date as YYYY-MM-DD');
  if (!ws.example || !Array.isArray(ws.example.records)) {
    p('an invented example with records is needed');
  } else if (problems.length === 0) {
    const { records, errors } = loadExample(ws);
    if (errors.length) p(`example: ${errors.join('; ')}`);
    try {
      // An example may fix its own day, so findings about deadlines or expiry do not change over time.
      const findings = analyseRecords(ws, records, { today: ws.example.today || today });
      if (findings.length === 0) p('example: analyse gives no findings to show');
      for (const f of findings) {
        const w = wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`);
        if (w) p(`example finding ${f.id} ${w}`);
      }
    } catch (e) {
      p(`example: analyse failed (${e.message})`);
    }
    if (ws.questions) {
      const unsure = Object.fromEntries(ws.questions.map((q) => [q.id, 'unsure']));
      const r = ws.route(unsure);
      if (!r || !r.uncertain) p('route: answering "unsure" everywhere must give an uncertain result');
    }
  }
  return problems;
}

export function latestCheck(ws) {
  return (ws.sources || []).map((s) => s.checkedOn).filter(isIsoDay).sort().pop() || '';
}

export function findType(ws, typeId) {
  return (ws.recordTypes || []).find((t) => t.id === typeId) || null;
}

export function fieldStates(field) {
  return field.states && field.states.length ? ['value', ...field.states.filter((s) => s !== 'value')] : ['value', 'unknown'];
}

// ---------------------------------------------------------------- values and records

/**
 * Turn one typed field into a stored value. Input is { state, raw }.
 * Returns { value: { state, value }, error } where error is a sentence or null.
 */
export function parseField(field, input = {}) {
  const states = fieldStates(field);
  const state = input.state || 'value';
  if (!states.includes(state)) return { value: null, error: `${field.label}: that choice is not offered here.` };
  if (state !== 'value') return { value: { state, value: null }, error: null };
  const raw = typeof input.raw === 'string' ? input.raw.trim() : input.raw;
  if (raw === '' || raw === undefined || raw === null) {
    if (field.required) return { value: null, error: `${field.label}: enter a value, or choose "${STATE_LABEL[states[1]] || 'Not known'}".` };
    return { value: { state: 'unknown', value: null }, error: null };
  }
  switch (field.kind) {
    case 'date': {
      if (!isIsoDay(raw)) return { value: null, error: `${field.label}: use a real date as YYYY-MM-DD.` };
      return { value: { state, value: raw }, error: null };
    }
    case 'number': {
      const n = parseNumber(raw);
      if (n === null) return { value: null, error: `${field.label}: enter a number, for example 125 or 125.5.` };
      if (field.min !== undefined && n < field.min) return { value: null, error: `${field.label}: must be ${field.min} or more.` };
      if (field.max !== undefined && n > field.max) return { value: null, error: `${field.label}: must be ${field.max} or less.` };
      return { value: { state, value: n }, error: null };
    }
    case 'money': {
      const m = parseMoney(raw);
      if (m === null) return { value: null, error: `${field.label}: enter an amount in rupees, for example 1,250.50.` };
      if (m < 0 && !field.allowNegative) return { value: null, error: `${field.label}: cannot be negative here.` };
      return { value: { state, value: m }, error: null };
    }
    case 'select': {
      if (!field.options.some((o) => o.id === raw)) return { value: null, error: `${field.label}: choose one of the options.` };
      return { value: { state, value: raw }, error: null };
    }
    case 'yesno': {
      if (raw !== 'yes' && raw !== 'no') return { value: null, error: `${field.label}: choose yes or no.` };
      return { value: { state, value: raw }, error: null };
    }
    default: {
      const text = field.kind === 'longtext'
        ? String(raw).replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n')
        : String(raw).replace(/\s+/g, ' ');
      const max = field.maxLength || (field.kind === 'longtext' ? MAX_LONGTEXT : MAX_TEXT);
      if (text.length > max) return { value: null, error: `${field.label}: keep it under ${max} characters.` };
      const ids = findPersonalIdentifiers(text);
      if (ids.length) return { value: null, error: `${field.label}: ${identifierMessage(ids)}` };
      return { value: { state, value: text }, error: null };
    }
  }
}

/**
 * Build a record from form input: { fields: { id: { state, raw } }, provenance }.
 * Returns { record, errors } where errors maps field ids (or "provenance") to sentences.
 */
export function buildRecord(ws, typeId, input = {}, id = null) {
  const type = findType(ws, typeId);
  if (!type) return { record: null, errors: { type: 'Unknown record type.' } };
  const errors = {};
  const values = {};
  for (const f of type.fields) {
    const { value, error } = parseField(f, (input.fields || {})[f.id]);
    if (error) errors[f.id] = error;
    else values[f.id] = value;
  }
  const allowed = type.provenance || ws.provenance.map((x) => x.id);
  const provenance = input.provenance || allowed[0];
  if (!allowed.includes(provenance)) errors.provenance = 'Choose where this information comes from.';
  if (Object.keys(errors).length) return { record: null, errors };
  return { record: { id: id || null, type: typeId, provenance, values }, errors: {} };
}

/** The raw form input that reproduces a stored record (for editing). */
export function recordToInput(ws, record) {
  const type = findType(ws, record.type);
  const fields = {};
  for (const f of type ? type.fields : []) {
    const v = record.values[f.id] || { state: 'unknown', value: null };
    let raw = '';
    if (v.state === 'value' && v.value !== null) {
      if (f.kind === 'money') raw = (v.value / 100).toFixed(2);
      else raw = String(v.value);
    }
    fields[f.id] = { state: v.state, raw };
  }
  return { fields, provenance: record.provenance };
}

/** A value if the field holds one, else null. */
export function val(record, fieldId) {
  const v = record && record.values ? record.values[fieldId] : null;
  return v && v.state === 'value' ? v.value : null;
}

export function stateOf(record, fieldId) {
  const v = record && record.values ? record.values[fieldId] : null;
  return v ? v.state : 'unknown';
}

export function provenanceLabel(ws, id) {
  const p = (ws.provenance || []).find((x) => x.id === id);
  return p ? p.label : id;
}

/** Display text for one stored value. */
export function displayValue(field, v) {
  if (!v) return STATE_LABEL.unknown;
  if (v.state !== 'value') return STATE_LABEL[v.state];
  if (v.value === null || v.value === undefined) return STATE_LABEL.unknown;
  switch (field.kind) {
    case 'money': return formatMoney(v.value);
    case 'number': return `${formatNumber(v.value)}${field.unit ? ` ${field.unit}` : ''}`;
    case 'select': {
      const o = field.options.find((x) => x.id === v.value);
      return o ? o.label : String(v.value);
    }
    case 'yesno': return v.value === 'yes' ? 'Yes' : 'No';
    default: return String(v.value);
  }
}

export function recordTitle(ws, record) {
  const type = findType(ws, record.type);
  if (!type) return record.type;
  if (typeof type.summary === 'function') {
    try {
      const s = type.summary(record);
      if (s) return s;
    } catch {
      // fall through to the label
    }
  }
  return type.label;
}

// ---------------------------------------------------------------- workspace state

export function emptyState(ws) {
  return { version: STORAGE_VERSION, slug: ws.slug, nextId: 1, records: [] };
}

export function addRecord(state, record) {
  if (state.records.length >= MAX_RECORDS) throw new Error(`A workspace holds at most ${MAX_RECORDS} records.`);
  const id = `r${state.nextId}`;
  return { ...state, nextId: state.nextId + 1, records: [...state.records, { ...record, id }] };
}

export function updateRecord(state, id, record) {
  return { ...state, records: state.records.map((r) => (r.id === id ? { ...record, id } : r)) };
}

export function removeRecord(state, id) {
  return { ...state, records: state.records.filter((r) => r.id !== id) };
}

/** Load the invented example into records; returns { records, errors }. */
export function loadExample(ws) {
  const errors = [];
  let state = emptyState(ws);
  for (const [i, ex] of (ws.example ? ws.example.records : []).entries()) {
    const type = findType(ws, ex.type);
    const fields = {};
    for (const f of type ? type.fields : []) {
      const given = ex.values ? ex.values[f.id] : undefined;
      if (given === undefined) fields[f.id] = { state: 'unknown' };
      else if (given && typeof given === 'object') fields[f.id] = given;
      else fields[f.id] = { state: 'value', raw: String(given) };
    }
    const { record, errors: errs } = buildRecord(ws, ex.type, { fields, provenance: ex.provenance });
    if (!record) errors.push(`record ${i + 1} (${ex.type}): ${Object.values(errs).join(' ')}`);
    else state = addRecord(state, record);
  }
  return { records: state.records, state, errors };
}

/** Keep only records that still match the definition (after an update or a hand-edited store). */
export function sanitiseRecords(ws, records) {
  const kept = [];
  let dropped = 0;
  for (const r of Array.isArray(records) ? records : []) {
    const type = r && typeof r === 'object' ? findType(ws, r.type) : null;
    if (!type || typeof r.id !== 'string' || !r.values || typeof r.values !== 'object') {
      dropped += 1;
      continue;
    }
    const { record } = buildRecord(ws, r.type, recordToInput(ws, r));
    if (!record) {
      dropped += 1;
      continue;
    }
    kept.push({ ...record, id: r.id });
  }
  return { records: kept, dropped };
}

// ---------------------------------------------------------------- storage (opt-in, this device only)

export function storageKey(slug) {
  return `${STORAGE_PREFIX}${slug}`;
}

/** Read a saved workspace. Returns { state, saved, notice }. Never throws. */
export function loadState(ws, storage) {
  const fresh = emptyState(ws);
  if (ws.persistence !== 'device' || !storage) return { state: fresh, saved: false, notice: '' };
  let raw;
  try {
    raw = storage.getItem(storageKey(ws.slug));
  } catch {
    return { state: fresh, saved: false, notice: 'This browser does not allow saving, so nothing is kept after you leave.' };
  }
  if (!raw) return { state: fresh, saved: false, notice: '' };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: fresh, saved: false, notice: 'The saved copy on this device could not be read, so the workspace starts empty. Nothing was sent anywhere.' };
  }
  if (!parsed || parsed.version !== STORAGE_VERSION || parsed.slug !== ws.slug) {
    return { state: fresh, saved: false, notice: 'The saved copy on this device is from another version, so the workspace starts empty.' };
  }
  const { records, dropped } = sanitiseRecords(ws, parsed.records);
  const maxId = records.reduce((m, r) => Math.max(m, Number(r.id.slice(1)) || 0), 0);
  const nextId = Math.max(Number.isInteger(parsed.nextId) ? parsed.nextId : 1, maxId + 1);
  return {
    state: { version: STORAGE_VERSION, slug: ws.slug, nextId, records },
    saved: true,
    notice: dropped ? `${dropped} saved record${dropped === 1 ? '' : 's'} could not be read and ${dropped === 1 ? 'was' : 'were'} left out.` : '',
  };
}

export function saveState(ws, state, storage) {
  if (ws.persistence !== 'device' || !storage) return false;
  try {
    storage.setItem(storageKey(ws.slug), JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearState(ws, storage) {
  try {
    if (storage) storage.removeItem(storageKey(ws.slug));
  } catch {
    // nothing to clear
  }
}

// ---------------------------------------------------------------- analysis, chronology, comparison

/** Run the workspace's own checks. Findings are { id, level, text, calculation?, recordIds? }. */
/** Today's date in the person's own time zone, as YYYY-MM-DD (not UTC, which is a day behind before 05:30 IST). */
export function localToday(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Run the definition's analyse(records, ctx). ctx.today is the day to count
 * deadlines, expiry and freshness from, so the same records give the same findings
 * for a given day.
 */
export function analyseRecords(ws, records, { today } = {}) {
  const ctx = { val, stateOf, findType: (id) => findType(ws, id), today: isIsoDay(today) ? today : localToday() };
  const out = ws.analyse(records || [], ctx) || [];
  return out
    .filter((f) => f && typeof f.text === 'string')
    .map((f, i) => ({
      id: f.id || `finding-${i + 1}`,
      level: FINDING_LEVELS.includes(f.level) ? f.level : 'note',
      text: f.text,
      calculation: Array.isArray(f.calculation) ? f.calculation : [],
      recordIds: Array.isArray(f.recordIds) ? f.recordIds : [],
    }));
}

/** Events from every record's chronology dates, oldest first; undated ones listed after. */
export function buildChronology(ws, records) {
  const dated = [];
  const undated = [];
  for (const r of records || []) {
    const type = findType(ws, r.type);
    if (!type) continue;
    for (const d of type.dates || []) {
      const day = val(r, d.field);
      const event = { recordId: r.id, label: `${d.label}: ${recordTitle(ws, r)}`, source: provenanceLabel(ws, r.provenance) };
      if (day) dated.push({ ...event, date: day });
      else undated.push({ ...event, date: null, state: STATE_LABEL[stateOf(r, d.field)] });
    }
  }
  dated.sort((a, b) => (a.date === b.date ? a.recordId.localeCompare(b.recordId, 'en', { numeric: true }) : a.date < b.date ? -1 : 1));
  return { dated, undated };
}

/**
 * Compare two records of the same type field by field. Number and money
 * fields show the arithmetic difference ("after - before = change").
 */
export function compareRecords(ws, a, b) {
  if (!a || !b || a.type !== b.type) return [];
  const type = findType(ws, a.type);
  return type.fields.filter((f) => !f.private).map((f) => {
    const va = a.values[f.id];
    const vb = b.values[f.id];
    const before = displayValue(f, va);
    const after = displayValue(f, vb);
    let change = before === after ? 'same' : 'changed';
    let delta = null;
    if (va && vb && va.state === 'value' && vb.state === 'value' && va.value !== null && vb.value !== null) {
      if (f.kind === 'money') delta = `${formatMoney(vb.value)} - ${formatMoney(va.value)} = ${formatMoney(vb.value - va.value)}`;
      if (f.kind === 'number') delta = `${formatNumber(vb.value)} - ${formatNumber(va.value)} = ${formatNumber(vb.value - va.value)}`;
    } else if (change === 'changed') {
      change = va && va.state === 'value' ? 'now missing' : 'now entered';
    }
    return { field: f.id, label: f.label, before, after, change, delta };
  });
}

// ---------------------------------------------------------------- export packet

function line(n = 60) {
  return '-'.repeat(n);
}

/**
 * Plain-text packet for printing or saving. It holds the records, the
 * chronology, the calculations, an evidence inventory (names and checksums,
 * never the files), the checklist and the sources. Private fields are left out.
 */
export function buildPacket(ws, state, { today, evidence = [], ticked = {}, routeResult = null } = {}) {
  const records = state.records || [];
  const out = [];
  out.push(ws.title.toUpperCase());
  out.push(`Prepared with a Civic Help Setu record workspace${today ? ` on ${today}` : ''}.`);
  out.push(NOT_ADVICE);
  out.push(ws.reviewNote);
  out.push('Every value below was typed by the person who prepared this packet unless the source says otherwise.');

  if (routeResult) {
    out.push('', 'WHERE THIS MAY GO', line());
    out.push(routeResult.title);
    out.push(routeResult.text);
    if (routeResult.uncertain) out.push('Some answers were "not sure", so this needs confirming with the office or a legal-aid clinic.');
  }

  const { dated, undated } = buildChronology(ws, records);
  out.push('', 'CHRONOLOGY', line());
  if (!dated.length && !undated.length) out.push('No dated records yet.');
  dated.forEach((e, i) => out.push(`${i + 1}. ${e.date}  ${e.label} (${e.source})`));
  for (const e of undated) out.push(`-  Date ${e.state.toLowerCase()}: ${e.label} (${e.source})`);

  out.push('', 'RECORDS', line());
  if (!records.length) out.push('No records yet.');
  for (const r of records) {
    const type = findType(ws, r.type);
    out.push(`[${r.id}] ${type.label}: ${recordTitle(ws, r)}`);
    out.push(`    Source of this information: ${provenanceLabel(ws, r.provenance)}`);
    for (const f of type.fields) {
      if (f.private) continue;
      out.push(`    ${f.label}: ${displayValue(f, r.values[f.id])}`);
    }
  }

  const findings = analyseRecords(ws, records, { today });
  out.push('', 'CALCULATIONS AND POINTS TO CHECK', line());
  out.push('These are preparation aids worked out from the values above. They are not a finding that anyone made a mistake.');
  if (!findings.length) out.push('Nothing to show yet.');
  for (const f of findings) {
    out.push(`- (${FINDING_LABEL[f.level]}) ${f.text}`);
    for (const c of f.calculation) out.push(`      ${c}`);
  }

  out.push('', 'EVIDENCE INVENTORY', line());
  if (!evidence.length) out.push('No files listed. Files are never put inside this text.');
  evidence.forEach((e, i) => {
    out.push(`${i + 1}. ${e.name} (${e.type}, ${Math.max(1, Math.round(e.size / 1024))} KB, SHA-256 ${e.sha256})`);
    out.push(`   Hidden details removed before saving: ${e.removed.length ? e.removed.join(', ') : 'none found'}`);
  });

  if ((ws.checklists || []).length) {
    out.push('', 'DOCUMENT CHECKLIST', line());
    for (const c of ws.checklists) {
      out.push(c.title);
      c.items.forEach((item, k) => out.push(`  [${ticked[`${c.id}-${k}`] ? 'x' : ' '}] ${item}`));
    }
  }

  out.push('', 'STEPS AND WHO TO APPROACH', line());
  ws.steps.forEach((s, i) => {
    const cite = s.sources.map((id) => ws.sources.find((x) => x.id === id)).filter(Boolean).map((x) => x.label).join('; ');
    out.push(`${i + 1}. ${s.title}: ${s.what}${s.who ? ` (${s.who})` : ''}`);
    out.push(`   Source: ${cite}`);
  });

  out.push('', 'SOURCES', line());
  for (const s of ws.sources) out.push(`- ${s.label}: ${s.url} (checked ${s.checkedOn}). ${s.covers}`);
  out.push(`Jurisdiction: ${ws.jurisdiction}`);
  return `${out.join('\n')}\n`;
}

export function packetFileName(ws, today) {
  return `${ws.slug}${today && isIsoDay(today) ? `-${today}` : ''}.txt`;
}

// ---------------------------------------------------------------- loading definitions

// Loads every workspace in src/data/recordWorkspaces (tests live in src/data/recordWorkspaceTests).
export function loadWorkspaces() {
  const modules = import.meta.glob('../data/recordWorkspaces/*.js', { eager: true });
  return Object.values(modules)
    .map((m) => m.default)
    .filter(Boolean)
    .sort((a, b) => a.issue - b.issue);
}

export function findWorkspace(slug, workspaces = loadWorkspaces()) {
  return workspaces.find((w) => w.slug === slug) || null;
}
