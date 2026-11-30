export const FLOOD_SOURCE = {
  name: 'NDMA: Floods, do’s and don’ts',
  url: 'https://ndma.gov.in/hi/node/143',
  pageUpdated: '2025-12-13',
  checkedOn: '2026-11-30',
};

export const STORAGE_KEY = 'civic_flood_checklist_v1';
export const STALE_AFTER_DAYS = 180;

/** `kind` separates things to prepare in advance from actions for a flood that is happening. */
export const FLOOD_ITEMS = [
  { id: 'elevate', kind: 'prepare', text: 'Raise the electric panel, water heater and furnace if they could flood.' },
  { id: 'valves', kind: 'prepare', text: 'Fit check valves so floodwater cannot back up through drains.' },
  { id: 'seal', kind: 'prepare', text: 'Seal basement walls against seepage.' },
  { id: 'ask', kind: 'prepare', text: 'Ask local officials what flood barriers are planned for your area.' },
  { id: 'waterways', kind: 'prepare', text: 'Know which nearby streams and drainage channels can flood suddenly.' },
  { id: 'radio', kind: 'prepare', text: 'Decide how you will follow radio or TV updates.' },
  { id: 'higher', kind: 'emergency', text: 'If a flash flood is possible, move to higher ground at once without waiting to be told.' },
  { id: 'utilities', kind: 'emergency', text: 'If instructed, switch off utilities. Never touch electrical equipment while wet or standing in water.' },
  { id: 'walk', kind: 'emergency', text: 'Do not walk through moving water.' },
  { id: 'drive', kind: 'emergency', text: 'Do not drive into flooded areas. Leave a car in rising water if it is safe to do so.' },
].map((item) => ({ ...item, source: FLOOD_SOURCE }));

const DAY = 86400000;

const isHttps = (value) => typeof value === 'string' && value.startsWith('https://');

/** Reports entries that are invalid, unsourced, stale or that disagree with each other. */
export function reviewItems(items, today = new Date().toISOString().slice(0, 10)) {
  const problems = [];
  const seen = new Map();
  for (const item of items) {
    if (!item?.id || !item.text?.trim() || !['prepare', 'emergency'].includes(item.kind)) {
      problems.push({ id: item?.id || 'unknown', type: 'invalid' });
      continue;
    }
    const previous = seen.get(item.id);
    if (previous && (previous.text !== item.text || previous.kind !== item.kind)) {
      problems.push({ id: item.id, type: 'conflict' });
    }
    seen.set(item.id, item);
    const checked = Date.parse(item.source?.checkedOn);
    if (!isHttps(item.source?.url) || Number.isNaN(checked)) {
      problems.push({ id: item.id, type: 'missing-source' });
    } else if ((Date.parse(today) - checked) / DAY > STALE_AFTER_DAYS) {
      problems.push({ id: item.id, type: 'stale' });
    }
  }
  return problems;
}

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function loadTicks(storage = defaultStorage()) {
  if (!storage) return { ok: false, ticks: [], error: 'This browser does not allow saving.' };
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) throw new Error('not a list');
    const known = FLOOD_ITEMS.map((item) => item.id);
    return { ok: true, ticks: parsed.filter((id) => known.includes(id)) };
  } catch {
    return { ok: false, ticks: [], error: 'Saved ticks could not be read.' };
  }
}

/** Only item ids are saved. No location or personal detail is asked for. */
export function saveTicks(ticks, storage = defaultStorage()) {
  if (!storage) return { ok: false, error: 'This browser does not allow saving.' };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(ticks));
    return { ok: true };
  } catch {
    return { ok: false, error: 'Your ticks could not be saved.' };
  }
}
