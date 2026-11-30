import { DICTIONARIES } from '../utils/translationCoverage.js';

/**
 * A journey is a set of top level locale sections a resident passes through. Sections not listed
 * here are collected under "Other interface text" so no key is silently left out.
 */
export const JOURNEYS = [
  { id: 'finding', title: 'Finding a service', sections: ['nav', 'hero'] },
  { id: 'service', title: 'Reading a service guide', sections: ['service', 'plain_language'] },
  { id: 'problems', title: 'Dealing with a rejection or question', sections: ['rejection_guide', 'faqs'] },
  { id: 'emergency', title: 'Getting emergency help', sections: ['emergency'] },
];

/**
 * Review records, added by hand when a person reviews a section:
 * { language, section, reviewer, reviewedOn: 'YYYY-MM-DD', source }
 */
export const REVIEWS = [];

export const flatten = (value, prefix = '') =>
  Object.entries(value || {}).flatMap(([key, child]) =>
    child && typeof child === 'object' ? flatten(child, `${prefix}${key}.`) : [[`${prefix}${key}`, child]]
  );

const journeysFor = (source) => {
  const listed = new Set(JOURNEYS.flatMap((journey) => journey.sections));
  const rest = Object.keys(source).filter((section) => !listed.has(section));
  return rest.length ? [...JOURNEYS, { id: 'other', title: 'Other interface text', sections: rest }] : JOURNEYS;
};

const reviewState = (review, sourceChangedOn) => {
  if (!review?.reviewer || !review.reviewedOn) return 'not reviewed';
  if (!sourceChangedOn) return 'reviewed, source change date unknown';
  return review.reviewedOn < sourceChangedOn ? 'outdated' : 'reviewed';
};

/**
 * Coverage of one language, per journey. `sourceChanged` maps a section to the date its English
 * text last changed; without a date nothing is claimed to be up to date.
 */
export function measureCoverage(
  language,
  { dictionaries = DICTIONARIES, reviews = REVIEWS, sourceChanged = {} } = {}
) {
  const source = dictionaries.en || {};
  if (language === 'en' || !dictionaries[language]) return null;
  const translated = new Map(flatten(dictionaries[language]));

  return journeysFor(source).map((journey) => {
    const keys = journey.sections.flatMap((section) =>
      flatten({ [section]: source[section] ?? {} }).map(([key]) => key)
    );
    const missing = keys.filter((key) => !String(translated.get(key) ?? '').trim());
    const sections = journey.sections
      .filter((section) => section in source)
      .map((section) => {
        const review = reviews
          .filter((r) => r.language === language && r.section === section)
          .sort((a, b) => String(b.reviewedOn).localeCompare(String(a.reviewedOn)))[0];
        return {
          section,
          state: reviewState(review, sourceChanged[section]),
          reviewer: review?.reviewer || null,
          reviewedOn: review?.reviewedOn || null,
          source: review?.source || null,
        };
      });
    return {
      id: journey.id,
      title: journey.title,
      total: keys.length,
      translated: keys.length - missing.length,
      percent: keys.length ? Math.round(((keys.length - missing.length) / keys.length) * 100) : null,
      missing,
      sections,
    };
  });
}

// Quote every cell and defuse values a spreadsheet would run as a formula.
const cell = (value) => {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function gapsToCsv(language, journeys, dictionaries = DICTIONARIES) {
  const english = new Map(flatten(dictionaries.en));
  const rows = [['language', 'journey', 'key', 'problem', 'english']];
  for (const journey of journeys || []) {
    for (const key of journey.missing) rows.push([language, journey.title, key, 'missing', english.get(key)]);
    for (const section of journey.sections.filter((s) => s.state === 'outdated')) {
      rows.push([language, journey.title, section.section, 'outdated review', '']);
    }
  }
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}
