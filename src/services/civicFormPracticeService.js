// Practice-form simulator (#2976, duplicate #2996). The player copies fictional details from a persona card
// into a sandbox form, gets feedback on each field, fixes mistakes, and reviews the form before a pretend
// submit. Nothing is sent or stored: the data lives in page state and is gone on reload.

export const FIELD_TYPES = ['text', 'date', 'select', 'radio', 'attachment'];
export const PRACTICE_NOTICE =
  'This is a practice form with an invented person. It is not a government form, and nothing you type is sent or saved. Never type your own details here.';

const OFFICIAL_HOST = /(^|\.)(gov\.in|nic\.in)$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
// Long digit runs look like real phone or ID numbers: keep them out of the data.
const LOOKS_REAL = /\b\d{10,16}\b/;
const text = (v) => (typeof v === 'string' ? v.trim() : '');
const plain = (v) => text(v).length > 0 && !/[<>]/.test(text(v));

function official(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && OFFICIAL_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

export function validateForm(form) {
  const problems = [];
  if (!form || typeof form !== 'object') return ['form is missing'];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(text(form.slug))) problems.push('slug must be lowercase words joined by hyphens');
  if (!Number.isInteger(form.issue) || form.issue <= 0) problems.push('issue must be the GitHub issue number');
  ['title', 'summary', 'jurisdiction', 'fictional', 'privacyCaution'].forEach((k) => {
    if (!plain(form[k])) problems.push(`needs ${k}`);
  });
  const persona = Array.isArray(form.persona) ? form.persona : [];
  if (persona.length < 3) problems.push('persona needs at least 3 facts');
  const factIds = new Set();
  persona.forEach((f, i) => {
    if (!text(f?.id) || factIds.has(f.id)) problems.push(`persona fact ${i + 1} needs a unique id`);
    factIds.add(f?.id);
    if (!plain(f?.label) || !plain(f?.value)) problems.push(`persona fact ${i + 1} needs a label and a value`);
  });
  const documents = Array.isArray(form.documents) ? form.documents : [];
  if (documents.length < 2) problems.push('needs at least 2 fictional documents to attach');
  documents.forEach((d, i) => {
    if (!text(d?.id) || !plain(d?.name)) problems.push(`document ${i + 1} needs an id and a name`);
  });
  const fields = Array.isArray(form.fields) ? form.fields : [];
  if (fields.length < 5) problems.push('needs at least 5 fields');
  const types = new Set(fields.map((f) => f?.type));
  ['text', 'date', 'select', 'attachment'].forEach((t) => {
    if (!types.has(t)) problems.push(`needs at least one ${t} field`);
  });
  const fieldIds = new Set();
  fields.forEach((f, i) => {
    const where = `field ${i + 1}`;
    if (!text(f?.id) || fieldIds.has(f.id)) problems.push(`${where} needs a unique id`);
    fieldIds.add(f?.id);
    if (!FIELD_TYPES.includes(f?.type)) problems.push(`${where} type must be one of ${FIELD_TYPES.join(', ')}`);
    ['label', 'hint', 'mistake'].forEach((k) => {
      if (!plain(f?.[k])) problems.push(`${where} needs ${k}`);
    });
    if (f?.type === 'attachment') {
      if (!documents.some((d) => d.id === f.expect)) problems.push(`${where} expects a document that does not exist`);
    } else if (f?.type === 'select' || f?.type === 'radio') {
      const options = Array.isArray(f.options) ? f.options : [];
      if (options.length < 2) problems.push(`${where} needs at least 2 options`);
      if (!options.includes(f.expect)) problems.push(`${where} expect must be one of its options`);
    } else if (f?.expectFact) {
      if (!factIds.has(f.expectFact)) problems.push(`${where} points to a persona fact that does not exist`);
    } else {
      problems.push(`${where} needs expectFact so the answer can be checked`);
    }
  });
  const sources = Array.isArray(form.sources) ? form.sources : [];
  if (sources.length === 0) problems.push('needs at least one official source');
  sources.forEach((s, i) => {
    if (!plain(s?.label)) problems.push(`source ${i + 1} needs a label`);
    if (!official(s?.url)) problems.push(`source ${i + 1} must be an https link on a gov.in or nic.in site`);
    if (!ISO_DAY.test(text(s?.checkedOn)) || Number.isNaN(Date.parse(s.checkedOn))) problems.push(`source ${i + 1} needs a last-verified date as YYYY-MM-DD`);
  });
  if (LOOKS_REAL.test(JSON.stringify(form))) problems.push('contains a long digit run that could be a real phone or ID number');
  return problems;
}

const squash = (s) => text(s).toLowerCase().replace(/\s+/g, ' ').replace(/[.,]/g, '');

// Checks one field. Returns null when it is fine, or the message to show.
export function checkField(form, field, value) {
  const v = text(value);
  if (!v) return `${field.label} is empty. ${field.hint}`;
  if (field.type === 'attachment') {
    const picked = form.documents.find((d) => d.id === v);
    const wanted = form.documents.find((d) => d.id === field.expect);
    return v === field.expect ? null : `You attached "${picked ? picked.name : v}", but this field needs "${wanted.name}". ${field.mistake}`;
  }
  if (field.type === 'select' || field.type === 'radio') {
    return v === field.expect ? null : `"${v}" does not fit this case. ${field.mistake}`;
  }
  const fact = form.persona.find((f) => f.id === field.expectFact);
  if (field.type === 'date') {
    if (!ISO_DAY.test(v) || Number.isNaN(Date.parse(v))) return `Enter the date as a real calendar date. ${field.hint}`;
    return v === fact.value ? null : `That date does not match the persona card. ${field.mistake}`;
  }
  return squash(v) === squash(fact.value) ? null : `That does not match the persona card exactly. ${field.mistake}`;
}

// values: { [fieldId]: string }. Returns { errors: { [fieldId]: message }, ok, filled, total }.
export function checkForm(form, values) {
  const errors = {};
  form.fields.forEach((f) => {
    const msg = checkField(form, f, values[f.id]);
    if (msg) errors[f.id] = msg;
  });
  return { errors, ok: Object.keys(errors).length === 0, total: form.fields.length, filled: form.fields.filter((f) => text(values[f.id])).length };
}

export function loadForms() {
  const modules = import.meta.glob('../data/civicForms/*.js', { eager: true });
  return Object.values(modules).map((m) => m.default).filter(Boolean).sort((a, b) => a.issue - b.issue);
}

export function findForm(slug, forms = loadForms()) {
  return forms.find((f) => f.slug === slug) || null;
}

export function latestVerified(form) {
  return form.sources.map((s) => s.checkedOn).sort().pop() || null;
}
