/**
 * Explains the application statuses a citizen can see while tracking a request.
 *
 * The wording comes from statusDefinitions.js, so the guide and the legends can never drift apart.
 * These are Civic Help Setu tracking statuses, not government decisions. Anything we do not have a
 * definition for is reported as unknown instead of being guessed.
 */
import { STATUS_CATEGORIES, STATUS_DEFINITIONS } from '../data/statusDefinitions.js';

export const STATUS_GUIDE_SOURCE = {
  name: 'Civic Help Setu platform status definitions',
  lastVerified: '2026-11-29',
  official: false,
};

export const STATUS_QUERY_MAX_LENGTH = 80;

export const UNKNOWN_STATUS_GUIDANCE = {
  label: 'Not in our definitions',
  description: 'Civic Help Setu has no definition for this wording, so we cannot say what it means.',
  whatItDoesNotMean: 'Do not read it as an approval or a rejection.',
  nextSteps: 'Note the exact wording and your reference ID, then ask the department or check its official portal.',
};

const normalise = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const listApplicationStatuses = () =>
  Object.entries(STATUS_DEFINITIONS[STATUS_CATEGORIES.APPLICATION]).map(([key, definition]) => ({
    key,
    ...definition,
  }));

/**
 * @param {string} query wording the citizen sees, for example "in progress"
 * @returns {{ ok: boolean, error?: string, matched?: boolean, status?: object }}
 */
export const explainStatus = (query) => {
  const text = String(query ?? '').trim();
  if (!text) return { ok: false, error: 'Type the status exactly as you see it.' };
  if (text.length > STATUS_QUERY_MAX_LENGTH) {
    return { ok: false, error: `Keep the status under ${STATUS_QUERY_MAX_LENGTH} characters.` };
  }
  const wanted = normalise(text);
  // Only whole-label matches: "not completed" must never be explained as "Completed".
  const status = listApplicationStatuses().find(
    (item) => normalise(item.key) === wanted || normalise(item.label) === wanted
  );
  return status
    ? { ok: true, matched: true, status }
    : { ok: true, matched: false, status: { key: 'unknown', ...UNKNOWN_STATUS_GUIDANCE } };
};
