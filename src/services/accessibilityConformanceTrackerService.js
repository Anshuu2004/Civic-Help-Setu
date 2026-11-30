export const TRACKER_KEY = 'civic_a11y_conformance_v1';
export const NO_CLAIM_NOTICE =
  'This list records findings and checks. It cannot show that the site conforms to WCAG: untested criteria and flows may still fail.';

/** A working subset of WCAG 2.2 success criteria that civic forms and guides meet most often. */
export const CRITERIA = [
  ['1.1.1', 'Non-text Content', 'A'],
  ['1.3.1', 'Info and Relationships', 'A'],
  ['1.4.3', 'Contrast (Minimum)', 'AA'],
  ['1.4.10', 'Reflow', 'AA'],
  ['2.1.1', 'Keyboard', 'A'],
  ['2.4.3', 'Focus Order', 'A'],
  ['2.4.7', 'Focus Visible', 'AA'],
  ['2.5.8', 'Target Size (Minimum)', 'AA'],
  ['3.3.1', 'Error Identification', 'A'],
  ['3.3.2', 'Labels or Instructions', 'A'],
  ['4.1.2', 'Name, Role, Value', 'A'],
  ['4.1.3', 'Status Messages', 'AA'],
].map(([id, name, level]) => ({ id, name, level }));

export const FLOWS = ['Find a service', 'Read a service guide', 'Fill a form', 'Track an application', 'Sign in'];
export const METHODS = ['automated', 'manual'];
export const ROLES = { viewer: [], tester: ['add', 'fix'], verifier: ['add', 'fix', 'verify', 'reopen'] };

const can = (role, action) => Boolean(ROLES[role]?.includes(action));
const text = (value, max = 500) => String(value ?? '').trim().slice(0, max);

export function addFinding(findings, input, role, now = new Date().toISOString()) {
  if (!can(role, 'add')) return { ok: false, error: 'Your role cannot add findings.' };
  if (!CRITERIA.some((c) => c.id === input.criterion)) return { ok: false, error: 'Choose a WCAG criterion.' };
  if (!FLOWS.includes(input.flow)) return { ok: false, error: 'Choose a flow.' };
  if (!METHODS.includes(input.method)) return { ok: false, error: 'Say how it was found.' };
  const summary = text(input.summary, 200);
  const evidence = text(input.evidence);
  if (!summary || !evidence) return { ok: false, error: 'Describe the defect and the evidence.' };
  const id = `a11y_${findings.reduce((max, f) => Math.max(max, Number(f.id.split('_')[1]) || 0), 0) + 1}`;
  const finding = {
    id,
    criterion: input.criterion,
    flow: input.flow,
    method: input.method,
    summary,
    evidence,
    status: 'open',
    history: [{ at: now, status: 'open', note: evidence, method: input.method }],
  };
  return { ok: true, findings: [...findings, finding] };
}

const MOVES = {
  fix: { from: 'open', to: 'fixed' },
  verify: { from: 'fixed', to: 'verified' },
  reopen: { from: ['fixed', 'verified'], to: 'open' },
};

/** Every change needs a note. Only a manual check can verify a fix. */
export function changeStatus(findings, id, action, { role, note, method = 'manual', now = new Date().toISOString() }) {
  const move = MOVES[action];
  if (!move || !can(role, action)) return { ok: false, error: 'Your role cannot do that.' };
  const finding = findings.find((f) => f.id === id);
  if (!finding || ![].concat(move.from).includes(finding.status)) {
    return { ok: false, error: 'That change does not fit the current status.' };
  }
  if (!text(note)) return { ok: false, error: 'Add a note saying what was changed or checked.' };
  if (action === 'verify' && method !== 'manual') {
    return { ok: false, error: 'An automated pass cannot verify a fix. Check it by hand.' };
  }
  const entry = { at: now, status: move.to, note: text(note), method };
  return {
    ok: true,
    findings: findings.map((f) =>
      f.id === id ? { ...f, status: move.to, history: [...f.history, entry] } : f
    ),
  };
}

export function summarize(findings) {
  const count = (status) => findings.filter((f) => f.status === status).length;
  const touched = new Set(findings.map((f) => f.criterion));
  return {
    open: count('open'),
    fixed: count('fixed'),
    verified: count('verified'),
    criteriaWithFindings: touched.size,
    criteriaWithoutRecords: CRITERIA.length - touched.size,
  };
}

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const valid = (f) =>
  typeof f?.id === 'string' && ['open', 'fixed', 'verified'].includes(f.status) && Array.isArray(f.history);

export function loadFindings(storage = defaultStorage()) {
  if (!storage) return { ok: false, findings: [], error: 'This browser does not allow saving.' };
  try {
    const parsed = JSON.parse(storage.getItem(TRACKER_KEY) || '[]');
    if (!Array.isArray(parsed) || !parsed.every(valid)) throw new Error('bad data');
    return { ok: true, findings: parsed };
  } catch {
    return { ok: false, findings: [], error: 'Saved findings could not be read. They have not been overwritten.' };
  }
}

export function saveFindings(findings, storage = defaultStorage()) {
  const current = loadFindings(storage);
  if (!current.ok) return { ok: false, error: current.error };
  try {
    storage.setItem(TRACKER_KEY, JSON.stringify(findings));
    return { ok: true };
  } catch {
    return { ok: false, error: 'Findings could not be saved.' };
  }
}
