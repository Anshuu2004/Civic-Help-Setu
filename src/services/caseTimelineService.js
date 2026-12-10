// Private case timeline helper (#2972). It organises dates a person already has. It NEVER works out a
// limitation period or any other legal deadline: a due date is shown only when someone entered it together
// with where it came from, and anything else is flagged for a lawyer or the District Legal Services Authority.
// Nothing is stored by this module. The page keeps entries in memory and offers an encrypted export.

export const ENTRY_KINDS = {
  incident: 'Incident',
  order: 'Order or notice received',
  representation: 'Representation or complaint sent',
  acknowledgement: 'Acknowledgement received',
  reply: 'Reply received',
  hearing: 'Hearing or appointment',
  advice: 'Advice received',
  reminder: 'My own reminder',
};

// Where a due date comes from. Only the last one is something this tool can say nothing about.
export const DEADLINE_BASIS = {
  court: 'A court direction (the order says the date)',
  office: 'An office or service timeline (a notice or rule of that office says the date)',
  statute: 'A statutory deadline (a lawyer or legal aid officer confirmed the rule)',
  mine: 'My own reminder (not a legal deadline)',
  unknown: 'I do not know the deadline',
};

export const URGENT_DAYS = 7;
export const HELP_LINE =
  'Please speak to a lawyer or your District Legal Services Authority now. Free legal aid may be available, and they can confirm the real date.';
export const NO_CALCULATION_NOTE =
  'This tool does not calculate limitation periods or any legal deadline. Weekends, holidays, the date a notice was received or served, and amended laws can all change a due date. Only a lawyer or the court can confirm it.';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const clean = (v) => (typeof v === 'string' ? v.trim() : '');

export function isDay(value) {
  if (!ISO_DAY.test(clean(value))) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function daysBetween(fromDay, toDay) {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86400000);
}

// Returns a list of problems with one entry.
export function validateEntry(entry) {
  const problems = [];
  if (!Object.keys(ENTRY_KINDS).includes(entry?.kind)) problems.push('Choose what kind of event this is.');
  if (!isDay(entry?.date)) problems.push('Enter the date of the event as a real date.');
  if (!clean(entry?.title)) problems.push('Give the event a short title.');
  if (clean(entry?.title).length > 120) problems.push('Keep the title under 120 characters.');
  if (clean(entry?.note).length > 600) problems.push('Keep the note under 600 characters.');
  const d = entry?.deadline;
  if (d && d.basis && d.basis !== 'unknown') {
    if (!Object.keys(DEADLINE_BASIS).includes(d.basis)) problems.push('Choose where the due date comes from.');
    if (!isDay(d.dueDate)) problems.push('Enter the due date as a real date.');
    if (d.basis !== 'mine' && !clean(d.source)) problems.push('Say exactly where the due date is written, for example the order paragraph or the notice.');
    if (d.basis === 'statute' && !isDay(d.checkedOn)) problems.push('Enter the date the lawyer or legal aid officer confirmed it, because laws are amended.');
  }
  return problems;
}

// What to tell the person about one due date. today is a YYYY-MM-DD string.
export function deadlineStatus(entry, today) {
  const d = entry.deadline;
  if (!d || !d.basis) return null;
  if (d.basis === 'unknown' || d.disputed) {
    return {
      state: 'unknown',
      urgent: true,
      text: d.disputed ? 'This date is disputed.' : 'The deadline is not known.',
      advice: `Do not wait. ${HELP_LINE}`,
    };
  }
  if (!isDay(d.dueDate)) return { state: 'incomplete', urgent: true, text: 'The due date is incomplete.', advice: HELP_LINE };
  const left = daysBetween(today, d.dueDate);
  const label = DEADLINE_BASIS[d.basis];
  if (d.basis === 'mine') {
    return { state: left < 0 ? 'passed' : 'upcoming', urgent: false, text: `Your reminder: ${d.dueDate} (${left < 0 ? `${-left} days ago` : left === 0 ? 'today' : `in ${left} days`}). Not a legal deadline.`, advice: '' };
  }
  const urgent = left <= URGENT_DAYS;
  return {
    state: left < 0 ? 'passed' : urgent ? 'soon' : 'upcoming',
    urgent,
    text: `${label}: ${d.dueDate} (${left < 0 ? `${-left} days ago` : left === 0 ? 'today' : `in ${left} days`}). Source: ${clean(d.source)}.`,
    advice: urgent ? HELP_LINE : 'Weekends, holidays and the date of service may change this. Ask a lawyer to confirm.',
  };
}

export function sortEntries(entries) {
  return [...entries].sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1));
}

// Plain-text chronological brief. Notes are left out unless includeNotes is true, and entries marked as
// private are left out always, so the person can strip sensitive detail before sharing.
export function buildBrief(entries, { today, includeNotes = false } = {}) {
  const shown = sortEntries(entries).filter((e) => !e.private);
  const lines = ['Case timeline (preparation notes, not legal advice)', `Prepared on ${today}`, NO_CALCULATION_NOTE, ''];
  if (shown.length === 0) lines.push('No entries.');
  shown.forEach((e) => {
    lines.push(`${e.date}  ${ENTRY_KINDS[e.kind]}: ${clean(e.title)}`);
    if (includeNotes && clean(e.note)) lines.push(`    Note: ${clean(e.note)}`);
    if (clean(e.document)) lines.push(`    Document: ${clean(e.document)}`);
    const s = deadlineStatus(e, today);
    if (s) lines.push(`    Due date: ${s.text}${s.advice ? ` ${s.advice}` : ''}`);
  });
  const hidden = entries.length - shown.length;
  if (hidden > 0) lines.push('', `${hidden} private ${hidden === 1 ? 'entry was' : 'entries were'} left out.`);
  return lines.join('\n');
}

export function buildDocumentIndex(entries) {
  const docs = sortEntries(entries).filter((e) => !e.private && clean(e.document));
  if (docs.length === 0) return 'No documents listed.';
  return docs.map((e, i) => `${i + 1}. ${clean(e.document)} (${ENTRY_KINDS[e.kind]}, ${e.date})`).join('\n');
}

// Entries that need attention first: urgent due dates, unknown deadlines, and incomplete facts.
export function attentionList(entries, today) {
  return sortEntries(entries)
    .map((e) => ({ entry: e, status: deadlineStatus(e, today) }))
    .filter((x) => x.status && x.status.urgent);
}

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const ITERATIONS = 250000;

async function keyFrom(passphrase, salt, usage) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, usage);
}

// Encrypts the timeline with a passphrase the person chooses. Lose the passphrase and the file cannot be opened.
export async function encryptEntries(entries, passphrase) {
  if (clean(passphrase).length < 8) throw new Error('Use a passphrase of at least 8 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(passphrase, salt, ['encrypt']);
  const data = new TextEncoder().encode(JSON.stringify({ v: 1, entries }));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
  return JSON.stringify({ v: 1, alg: 'PBKDF2-SHA256-AES-GCM', iter: ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(sealed) });
}

export async function decryptEntries(fileText, passphrase) {
  let file;
  try {
    file = JSON.parse(fileText);
  } catch {
    throw new Error('This is not a timeline file.');
  }
  if (file?.v !== 1 || file.alg !== 'PBKDF2-SHA256-AES-GCM') throw new Error('This is not a timeline file.');
  try {
    const key = await keyFrom(passphrase, unb64(file.salt), ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) }, key, unb64(file.data));
    const parsed = JSON.parse(new TextDecoder().decode(plain));
    return Array.isArray(parsed.entries) ? parsed.entries : [];
  } catch {
    throw new Error('Wrong passphrase, or the file was changed.');
  }
}
