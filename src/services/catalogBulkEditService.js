/**
 * Bulk edits of service guides: one field of up to MAX_BULK_RECORDS guides, changed one way (set a value,
 * replace text, add or remove a list item). Each step is enforced here, not only in the screen:
 *
 *   preview   per guide, the exact before and after, or why the guide is skipped. Never writes.
 *   propose   runs the preview again from storage (a preview from the screen is never trusted) and saves the
 *             batch with a reason; high-impact fields (src/data/reviewPolicy.js) also need a source.
 *   approve   a second admin (`services.review`, not the proposer) approves or returns this exact batch: the same
 *             guides, edit and stored versions, for APPROVAL_TTL_HOURS. Needed for high-impact or large batches.
 *   apply     `confirm: true`. Writes nothing if any guide changed since the proposal; otherwise writes once,
 *             reads back, saves the rollback record, and puts the catalogue back if either write fails.
 *   rollback  `confirm: true`. Restores the saved copies from before the edit, never over a guide edited since.
 *
 * Every step adds an audit-trail entry. Storage is this browser's localStorage. Docs: docs/CATALOG_BULK_EDIT.md
 */
import { actorLabel, requirePermission } from './accessControl';
import { CUSTOM_SERVICES_KEY, getAllServices } from './serviceCatalog';
import { addAuditLog } from './adminService';
import { diffRecords, fingerprint, listDrafts, validateDraftRecord } from './serviceDrafts';
import { isArchived } from './serviceLifecycle';
import { SERVICE_CATEGORIES } from '../data/serviceCategories';
import { DIFFICULTIES } from '../data/serviceContract';
import { HIGH_IMPACT_FIELDS, REASON_MAX, REASON_MIN, REVIEW_ALL_CHANGES, SOURCE_REFERENCE_MAX } from '../data/reviewPolicy';
import { sanitizePlainText, sanitizeTextFields } from '../utils/safeContent';

export const BULK_EDITS_KEY = 'civicbridge_catalog_bulk_edits_v1';
export const MAX_BULK_RECORDS = 50;
export const LARGE_BATCH_SIZE = 10;
export const APPROVAL_TTL_HOURS = 24;
export const MAX_STORED_BATCHES = 20;
export const VALUE_MAX = 500;

/** The fields a bulk edit may touch, and how. Every key is also compared by the draft diff (DIFF_FIELDS). */
export const BULK_FIELDS = Object.freeze([
  { key: 'category', label: 'Category', operations: ['set'], choices: SERVICE_CATEGORIES },
  { key: 'difficulty', label: 'Difficulty', operations: ['set'], choices: DIFFICULTIES },
  { key: 'processingTime', label: 'Processing time', operations: ['set', 'replace'] },
  { key: 'fees', label: 'Fees', operations: ['set', 'replace'] },
  { key: 'documents', label: 'Required documents', operations: ['addItem', 'removeItem'], list: true },
  { key: 'eligibility', label: 'Eligibility', operations: ['addItem', 'removeItem'], list: true },
]);

export const OPERATION_LABELS = Object.freeze({ set: 'Set to a value', replace: 'Replace text', addItem: 'Add a list item', removeItem: 'Remove a list item' });

export const ENTRY_STATUSES = ['change', 'unchanged', 'invalid', 'archived', 'missing'];

export const BATCH_STATUS_LABELS = Object.freeze({
  'awaiting-approval': 'Waiting for a second admin',
  ready: 'Ready to apply',
  returned: 'Returned by the reviewer',
  applied: 'Applied',
  'rolled-back': 'Rolled back',
});

export class BulkEditError extends Error {
  constructor(message, { conflicts = [] } = {}) {
    super(message);
    this.name = 'BulkEditError';
    this.conflicts = conflicts;
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const collapse = (v) => v.replace(/\s+/g, ' ').trim();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const sameText = (a, b) => collapse(String(a)).toLowerCase() === collapse(String(b)).toLowerCase();
const sameUser = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const cleanReason = (value, max) => (typeof value === 'string' ? collapse(value) : '').slice(0, max);
const fieldDef = (key) => BULK_FIELDS.find((f) => f.key === key) ?? null;

const namedUser = () => {
  const name = actorLabel('').trim();
  if (!name) throw new BulkEditError('Sign in with a named admin account to make bulk edits.');
  return name;
};

// ---- the edit itself ------------------------------------------------------------------------------

const cleanValue = (value, label, { allowEmpty = false } = {}) => {
  if (typeof value !== 'string') throw new BulkEditError(`${label} must be text.`);
  const text = collapse(value);
  if (!text && !allowEmpty) throw new BulkEditError(`${label} is empty.`);
  if (text.length > VALUE_MAX) throw new BulkEditError(`${label} is longer than ${VALUE_MAX} characters.`);
  if (sanitizePlainText(text, { multiline: false }) !== text) throw new BulkEditError(`${label} contains markup or control characters. Use plain text.`);
  return text;
};

/**
 * Checks and cleans what the admin asked for. Throws a BulkEditError that says what is wrong.
 * @returns {{ field: string, operation: string, value?: string, find?: string, replaceWith?: string }}
 */
export function normalizeSpec({ field, operation, value, find, replaceWith } = {}) {
  const def = fieldDef(field);
  if (!def) throw new BulkEditError('Choose a field that can be bulk edited.');
  if (!def.operations.includes(operation)) throw new BulkEditError(`${def.label} cannot be changed that way.`);
  if (operation === 'replace') {
    const from = cleanValue(find ?? '', 'The text to find');
    const to = cleanValue(replaceWith ?? '', 'The replacement text', { allowEmpty: true });
    if (from === to) throw new BulkEditError('The replacement is the same as the text to find.');
    return { field, operation, find: from, replaceWith: to };
  }
  if (def.choices && !value) throw new BulkEditError(`Choose the new ${def.label.toLowerCase()}.`);
  const text = cleanValue(value ?? '', 'The value');
  if (def.choices && !def.choices.includes(text)) throw new BulkEditError(`${def.label} must be one of: ${def.choices.join(', ')}.`);
  return { field, operation, value: text };
}

/** One line that says what the batch does, for the screen and the audit trail. */
export function describeSpec(spec) {
  const label = fieldDef(spec.field)?.label ?? spec.field;
  if (spec.operation === 'set') return `Set ${label} to "${spec.value}"`;
  if (spec.operation === 'replace') {
    return spec.replaceWith ? `In ${label}, replace "${spec.find}" with "${spec.replaceWith}"` : `In ${label}, remove the text "${spec.find}"`;
  }
  if (spec.operation === 'addItem') return `Add "${spec.value}" to ${label}`;
  return `Remove "${spec.value}" from ${label}`;
}

/** The record with the edit applied, or the same object when there is nothing to change. */
const applySpec = (record, spec, def) => {
  const current = record[spec.field];
  if (spec.operation === 'set') return current === spec.value ? record : { ...record, [spec.field]: spec.value };
  if (spec.operation === 'replace') {
    if (typeof current !== 'string' || !current.includes(spec.find)) return record;
    return { ...record, [spec.field]: current.split(spec.find).join(spec.replaceWith) };
  }
  if (current !== undefined && current !== null && !Array.isArray(current)) {
    throw new BulkEditError(`${def.label} is not stored as a list in this guide. Fix it in the editor or run Data Migrations first.`);
  }
  const list = current ?? [];
  if (spec.operation === 'addItem') {
    return list.some((item) => typeof item === 'string' && sameText(item, spec.value)) ? record : { ...record, [spec.field]: [...list, spec.value] };
  }
  const kept = list.filter((item) => !(typeof item === 'string' && sameText(item, spec.value)));
  return kept.length === list.length ? record : { ...record, [spec.field]: kept };
};

const planOne = (id, svc, spec, def, drafted) => {
  const entry = { id, name: svc?.name || id, status: 'change', changes: [], problems: [], baseFingerprint: null, openDraft: drafted.has(id) };
  if (!svc) return { ...entry, status: 'missing', problems: ['This guide no longer exists.'] };
  entry.baseFingerprint = fingerprint(svc);
  if (isArchived(svc)) return { ...entry, status: 'archived', problems: ['Archived guides are not bulk edited. Restore it first if it needs this change.'] };
  let edited;
  try {
    edited = applySpec(svc, spec, def);
  } catch (error) {
    if (!(error instanceof BulkEditError)) throw error;
    return { ...entry, status: 'invalid', problems: [error.message] };
  }
  if (edited === svc) return { ...entry, status: 'unchanged' };
  // Saved guides are cleaned the same way when they are read back, so what is shown here is what will be stored.
  const after = sanitizeTextFields(edited);
  const changes = diffRecords(svc, after);
  const problems = validateDraftRecord(after)
    .filter((p) => p.field === spec.field)
    .map((p) => p.message);
  if (def.list && after[spec.field].length === 0 && problems.length === 0) problems.push(`This would leave ${def.label.toLowerCase()} empty.`);
  if (problems.length) return { ...entry, status: 'invalid', changes, problems };
  return { ...entry, changes, after };
};

const openDraftIds = () => {
  try {
    return new Set(listDrafts().map((d) => d.serviceId).filter(Boolean));
  } catch {
    return new Set();
  }
};

/** The selected ids, without repeats. Throws when there are none or too many. */
const selection = (serviceIds) => {
  const ids = [...new Set((Array.isArray(serviceIds) ? serviceIds : []).filter((id) => typeof id === 'string' && id.trim() !== ''))];
  if (ids.length === 0) throw new BulkEditError('Choose at least one service guide.');
  if (ids.length > MAX_BULK_RECORDS) throw new BulkEditError(`A bulk edit can change at most ${MAX_BULK_RECORDS} guides. Split it into smaller batches.`);
  return ids;
};

/** What the edit would do to each guide right now. `_after` (not enumerable) holds the edited records. */
const buildPlan = (ids, spec) => {
  const def = fieldDef(spec.field);
  const byId = new Map(getAllServices({ includeArchived: true }).map((s) => [s.id, s]));
  const drafted = openDraftIds();
  const planned = ids.map((id) => planOne(id, byId.get(id), spec, def, drafted));
  const counts = Object.fromEntries(ENTRY_STATUSES.map((s) => [s, planned.filter((e) => e.status === s).length]));

  const highImpact = HIGH_IMPACT_FIELDS.find((f) => f.key === spec.field) ?? null;
  const approvalReasons = [];
  if (counts.change > 0) {
    if (highImpact) approvalReasons.push(`${highImpact.label} is a high-impact field. ${highImpact.why}`);
    if (counts.change > LARGE_BATCH_SIZE) approvalReasons.push(`It changes more than ${LARGE_BATCH_SIZE} guides at once.`);
    if (REVIEW_ALL_CHANGES && approvalReasons.length === 0) approvalReasons.push('Every change needs a second reviewer on this site.');
  }

  const entries = planned.map((e) => {
    const shown = { ...e };
    delete shown.after;
    return shown;
  });
  const plan = {
    spec,
    fieldLabel: def.label,
    summary: describeSpec(spec),
    serviceIds: ids,
    entries,
    counts,
    highImpact: Boolean(highImpact),
    sourceRequired: Boolean(highImpact) && counts.change > 0,
    approvalRequired: approvalReasons.length > 0,
    approvalReasons,
    fingerprint: fingerprint({ spec, entries: entries.map((e) => [e.id, e.status, e.baseFingerprint]) }),
  };
  Object.defineProperty(plan, '_after', { value: new Map(planned.filter((e) => e.after).map((e) => [e.id, e.after])), enumerable: false });
  return plan;
};

/** Guides whose state differs between a stored batch and a fresh plan of the same edit. */
const changedSince = (batch, fresh) => {
  const now = new Map(fresh.entries.map((e) => [e.id, e]));
  return batch.entries
    .filter((e) => {
      const f = now.get(e.id);
      return !f || f.status !== e.status || f.baseFingerprint !== e.baseFingerprint;
    })
    .map((e) => ({ id: e.id, name: e.name }));
};

const staleError = (batch, fresh, ending) => {
  const conflicts = changedSince(batch, fresh);
  const names = conflicts.map((c) => c.name).join(', ');
  const head = conflicts.length
    ? `${plural(conflicts.length, 'guide')} changed after this batch was proposed: ${names}.`
    : 'The catalogue no longer matches this batch.';
  return new BulkEditError(`${head} ${ending}`, { conflicts });
};

/**
 * Dry run. Writes nothing.
 * @param {{ serviceIds: string[], field: string, operation: string, value?: string, find?: string, replaceWith?: string }} edit
 */
export function previewBulkEdit({ serviceIds, ...edit } = {}) {
  requirePermission('services.bulkEdit');
  const ids = selection(serviceIds);
  return buildPlan(ids, normalizeSpec(edit));
}

// ---- stored batches ------------------------------------------------------------------------------

const readBatches = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(BULK_EDITS_KEY) ?? '[]');
    // Entries the screen could not show safely (edited by hand in storage) are ignored.
    const usable = (b) => isObject(b) && typeof b.batchId === 'string' && isObject(b.spec) && Array.isArray(b.entries) && isObject(b.counts)
      && (b.status !== 'applied' || Array.isArray(b.applied?.records));
    return Array.isArray(parsed) ? parsed.filter(usable) : [];
  } catch {
    return [];
  }
};

const writeBatches = (list) => {
  try {
    localStorage.setItem(BULK_EDITS_KEY, JSON.stringify(list));
  } catch {
    throw new BulkEditError('Could not save the batch. Browser storage may be full or blocked.');
  }
};

const findBatch = (batches, batchId) => {
  const batch = batches.find((b) => b.batchId === batchId);
  if (!batch) throw new BulkEditError('That batch no longer exists.');
  return batch;
};

const replaceBatch = (batches, next) => batches.map((b) => (b.batchId === next.batchId ? next : b));

// When the list is full, the oldest finished batch is dropped. Batches still waiting are never dropped.
const FINISHED = ['returned', 'rolled-back', 'applied'];
const makeRoom = (batches) => {
  if (batches.length < MAX_STORED_BATCHES) return batches;
  const oldest = batches
    .filter((b) => FINISHED.includes(b.status))
    .sort((a, b) => String(a.proposedAt).localeCompare(String(b.proposedAt)))[0];
  if (!oldest) throw new BulkEditError(`There are already ${MAX_STORED_BATCHES} batches waiting. Apply or discard some first.`);
  return batches.filter((b) => b.batchId !== oldest.batchId);
};

let sequence = 0;

/** Saved batches, newest first. */
export function listBulkEdits() {
  requirePermission('services.bulkEdit');
  return readBatches().sort((a, b) => String(b.proposedAt).localeCompare(String(a.proposedAt)));
}

/**
 * Saves a batch for approval or for applying. The preview runs again here.
 * @param {object} input the same edit as previewBulkEdit, plus `reason`, `sourceReference` and the
 *   `expectedFingerprint` of the preview the admin saw (the batch is refused if the catalogue changed since)
 */
export function proposeBulkEdit({ serviceIds, expectedFingerprint = null, reason = '', sourceReference = '', ...edit } = {}) {
  requirePermission('services.bulkEdit');
  const user = namedUser();
  const ids = selection(serviceIds);
  const plan = buildPlan(ids, normalizeSpec(edit));
  if (expectedFingerprint !== null && expectedFingerprint !== plan.fingerprint) {
    throw new BulkEditError('The catalogue changed after your preview. Preview again before saving this batch.');
  }
  if (plan.counts.change === 0) throw new BulkEditError('This bulk edit would not change any guide.');
  const why = cleanReason(reason, REASON_MAX);
  if (why.length < REASON_MIN) throw new BulkEditError('Say why these guides need this change.');
  const source = cleanReason(sourceReference, SOURCE_REFERENCE_MAX);
  if (plan.sourceRequired && !source) {
    throw new BulkEditError('Name the official notice, circular or page these facts come from, so the reviewer can check them.');
  }

  const batches = makeRoom(readBatches());
  const proposedAt = new Date().toISOString();
  const batch = {
    batchId: `bulk-${Date.now().toString(36)}-${(sequence += 1)}`,
    spec: plan.spec,
    fieldLabel: plan.fieldLabel,
    summary: plan.summary,
    serviceIds: plan.serviceIds,
    entries: plan.entries,
    counts: plan.counts,
    fingerprint: plan.fingerprint,
    highImpact: plan.highImpact,
    approvalRequired: plan.approvalRequired,
    approvalReasons: plan.approvalReasons,
    reason: why,
    sourceReference: source || null,
    proposedBy: user,
    proposedAt,
    status: plan.approvalRequired ? 'awaiting-approval' : 'ready',
    approval: null,
    applied: null,
    rolledBack: null,
  };
  writeBatches([...batches, batch]);
  addAuditLog({
    action: 'SERVICES_BULK_EDIT_PROPOSED',
    actor: user,
    target: plural(plan.counts.change, 'service'),
    details: `${plan.summary}. Batch ${batch.batchId}. Reason: ${why}.${source ? ` Source: ${source}.` : ''}${
      plan.approvalRequired ? ' Waiting for a second admin.' : ''
    }`,
  });
  return batch;
}

/** For the screen: may this person approve or return the batch now, and if not, why. decideBulkEdit enforces the same. */
export function reviewerCanDecide(batch, viewer = actorLabel('')) {
  if (batch?.status !== 'awaiting-approval') return { allowed: false, why: 'This batch is not waiting for approval.' };
  if (!String(viewer ?? '').trim()) return { allowed: false, why: 'Sign in with a named admin account to review.' };
  if (sameUser(batch.proposedBy, viewer)) return { allowed: false, why: 'You proposed this batch, so another admin must review it.' };
  return { allowed: true, why: '' };
}

/** True when the batch's approval is missing, for another version of the batch, or past its time limit. */
export const approvalLapsed = (batch, now = Date.now()) => {
  const a = batch?.approval;
  if (!a || a.decision !== 'approved' || a.fingerprint !== batch.fingerprint) return true;
  return !(now <= Date.parse(a.expiresAt));
};

/**
 * Approves or returns a batch. Needs `services.review`, a reviewer who did not propose it, and a short reason.
 * An approval is refused when any guide in the batch changed after it was proposed.
 * @param {'approved'|'returned'} decision
 */
export function decideBulkEdit(batchId, decision, { reason = '' } = {}) {
  requirePermission('services.review');
  if (decision !== 'approved' && decision !== 'returned') throw new BulkEditError('The decision must be "approved" or "returned".');
  const user = namedUser();
  const batches = readBatches();
  const batch = findBatch(batches, batchId);
  const check = reviewerCanDecide(batch, user);
  if (!check.allowed) throw new BulkEditError(check.why);
  const why = cleanReason(reason, REASON_MAX);
  if (why.length < REASON_MIN) throw new BulkEditError(`Give a short reason for ${decision === 'approved' ? 'approving' : 'returning'} this batch.`);
  if (decision === 'approved') {
    const fresh = buildPlan(selection(batch.serviceIds), normalizeSpec(batch.spec));
    if (fresh.fingerprint !== batch.fingerprint) throw staleError(batch, fresh, 'It cannot be approved. Return it so it can be previewed again.');
  }

  const at = new Date();
  const approval = {
    decision,
    by: user,
    at: at.toISOString(),
    reason: why,
    fingerprint: batch.fingerprint,
    expiresAt: decision === 'approved' ? new Date(at.getTime() + APPROVAL_TTL_HOURS * 3600000).toISOString() : null,
  };
  const next = { ...batch, approval, status: decision === 'approved' ? 'ready' : 'returned' };
  writeBatches(replaceBatch(batches, next));
  addAuditLog({
    action: decision === 'approved' ? 'SERVICES_BULK_EDIT_APPROVED' : 'SERVICES_BULK_EDIT_RETURNED',
    actor: user,
    target: batch.batchId,
    details: `${decision === 'approved' ? 'Approved' : 'Returned'} a bulk edit by ${batch.proposedBy} (${batch.summary}): ${why}`,
  });
  return next;
}

/** For the screen: may the batch be applied now, and if not, why. applyBulkEdit enforces the same. */
export function canApply(batch, now = Date.now()) {
  if (batch?.status === 'awaiting-approval') return { allowed: false, why: 'Waiting for a second admin to approve it.' };
  if (batch?.status !== 'ready') return { allowed: false, why: 'Only a batch that is ready can be applied.' };
  if (batch.approvalRequired && approvalLapsed(batch, now)) {
    return { allowed: false, why: `The approval has expired (approvals last ${APPROVAL_TTL_HOURS} hours). Discard this batch and propose it again.` };
  }
  return { allowed: true, why: '' };
}

const readSavedCatalogue = () => {
  const raw = localStorage.getItem(CUSTOM_SERVICES_KEY);
  let saved;
  try {
    saved = raw ? JSON.parse(raw) : [];
  } catch {
    saved = null;
  }
  if (!Array.isArray(saved)) throw new BulkEditError('The saved catalogue could not be read, so nothing was changed.');
  return { raw, saved };
};

const putBack = (raw) => {
  try {
    if (raw === null) localStorage.removeItem(CUSTOM_SERVICES_KEY);
    else localStorage.setItem(CUSTOM_SERVICES_KEY, raw);
  } catch {
    /* nothing more can be done here; the error below tells the admin */
  }
};

const writeCatalogue = (next, raw, verify) => {
  const text = JSON.stringify(next);
  try {
    localStorage.setItem(CUSTOM_SERVICES_KEY, text);
    if (localStorage.getItem(CUSTOM_SERVICES_KEY) !== text) throw new Error('read-back differs');
    verify();
  } catch {
    putBack(raw);
    throw new BulkEditError('Could not save the guides (browser storage may be full or blocked). The catalogue was put back as it was.');
  }
};

/**
 * Applies a ready batch. All or nothing: if any guide changed after the batch was proposed, or a write fails,
 * the catalogue is left exactly as it was.
 * @returns {{ batchId: string, changed: number, skipped: number }}
 */
export function applyBulkEdit(batchId, { confirm = false } = {}) {
  requirePermission('services.bulkEdit');
  if (confirm !== true) throw new BulkEditError('A bulk edit is only applied after an explicit confirmation.');
  const user = namedUser();
  const batches = readBatches();
  const batch = findBatch(batches, batchId);
  const gate = canApply(batch);
  if (!gate.allowed) throw new BulkEditError(gate.why);

  const plan = buildPlan(selection(batch.serviceIds), normalizeSpec(batch.spec));
  if (plan.fingerprint !== batch.fingerprint) throw staleError(batch, plan, 'Nothing was written. Discard this batch and preview again.');

  const { raw, saved } = readSavedCatalogue();
  const next = [...saved];
  const records = [];
  for (const [id, after] of plan._after) {
    const at = next.findIndex((s) => isObject(s) && s.id === id);
    records.push({ id, name: after.name, savedBefore: at >= 0 ? structuredClone(next[at]) : null, afterFingerprint: fingerprint(after) });
    if (at >= 0) next[at] = after;
    else next.unshift(after);
  }
  writeCatalogue(next, raw, () => {
    const stored = new Map(getAllServices({ includeArchived: true }).map((s) => [s.id, s]));
    for (const r of records) if (fingerprint(stored.get(r.id) ?? null) !== r.afterFingerprint) throw new Error(`${r.id} differs`);
  });

  const applied = { by: user, at: new Date().toISOString(), records };
  try {
    writeBatches(replaceBatch(batches, { ...batch, status: 'applied', applied }));
  } catch {
    putBack(raw);
    throw new BulkEditError('Could not save the rollback record, so the edit was undone and nothing changed.');
  }
  const skipped = batch.entries.length - records.length;
  addAuditLog({
    action: 'SERVICES_BULK_EDITED',
    actor: user,
    target: plural(records.length, 'service'),
    details: `${batch.summary}: ${records.map((r) => r.name).join(', ')}. Batch ${batch.batchId}.${skipped ? ` Skipped ${skipped}.` : ''}${
      batch.approval?.decision === 'approved' ? ` Approved by ${batch.approval.by}: ${batch.approval.reason}` : ''
    }`,
  });
  return { batchId: batch.batchId, changed: records.length, skipped };
}

/**
 * Undoes an applied batch. A guide edited after the bulk edit is not overwritten: without `keepEditedSince`
 * the rollback stops and lists them; with it, only the guides still exactly as the batch left them are restored.
 * @returns {{ restored: number, kept: {id:string, name:string}[] }}
 */
export function rollbackBulkEdit(batchId, { confirm = false, keepEditedSince = false } = {}) {
  requirePermission('services.bulkEdit');
  if (confirm !== true) throw new BulkEditError('A rollback only runs after an explicit confirmation.');
  const user = namedUser();
  const batches = readBatches();
  const batch = findBatch(batches, batchId);
  if (batch.status !== 'applied' || !Array.isArray(batch.applied?.records)) throw new BulkEditError('Only an applied batch can be rolled back.');

  const current = new Map(getAllServices({ includeArchived: true }).map((s) => [s.id, s]));
  const kept = batch.applied.records
    .filter((r) => fingerprint(current.get(r.id) ?? null) !== r.afterFingerprint)
    .map((r) => ({ id: r.id, name: r.name }));
  if (kept.length && !keepEditedSince) {
    throw new BulkEditError(
      `${plural(kept.length, 'guide')} changed after this bulk edit: ${kept.map((k) => k.name).join(', ')}. Nothing was rolled back.`,
      { conflicts: kept }
    );
  }
  const keptIds = new Set(kept.map((k) => k.id));
  const restore = batch.applied.records.filter((r) => !keptIds.has(r.id));
  if (restore.length === 0) throw new BulkEditError('Every guide in this batch changed after the bulk edit, so there is nothing to roll back.');

  const { raw, saved } = readSavedCatalogue();
  let next = [...saved];
  for (const r of restore) {
    const at = next.findIndex((s) => isObject(s) && s.id === r.id);
    // No saved copy before the edit means a built-in guide: removing the copy shows the built-in text again.
    if (r.savedBefore === null) next = next.filter((_, i) => i !== at);
    else if (at >= 0) next[at] = r.savedBefore;
    else next.unshift(r.savedBefore);
  }
  writeCatalogue(next, raw, () => {});

  const rolledBack = { by: user, at: new Date().toISOString(), restored: restore.map((r) => r.id), kept };
  try {
    writeBatches(replaceBatch(batches, { ...batch, status: 'rolled-back', rolledBack }));
  } catch {
    putBack(raw);
    throw new BulkEditError('Could not record the rollback, so the guides were left as they were.');
  }
  addAuditLog({
    action: 'SERVICES_BULK_EDIT_ROLLED_BACK',
    actor: user,
    target: batch.batchId,
    details: `Rolled back ${plural(restore.length, 'service')} (${batch.summary}).${
      kept.length ? ` Kept ${kept.length} edited since: ${kept.map((k) => k.name).join(', ')}.` : ''
    }`,
  });
  return { restored: restore.length, kept };
}

/** Removes a batch that was never applied (or was rolled back). An applied batch is kept for its rollback. */
export function discardBulkEdit(batchId) {
  requirePermission('services.bulkEdit');
  const user = namedUser();
  const batches = readBatches();
  const batch = findBatch(batches, batchId);
  if (batch.status === 'applied') throw new BulkEditError('An applied batch is kept so it can be rolled back. Roll it back instead.');
  writeBatches(batches.filter((b) => b.batchId !== batchId));
  addAuditLog({ action: 'SERVICES_BULK_EDIT_DISCARDED', actor: user, target: batch.batchId, details: `Discarded: ${batch.summary}.` });
}
