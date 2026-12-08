export const SOURCE = {
  label: 'Rights of Persons with Disabilities Act, 2016 (Gazette of India, 28 December 2016)',
  url: 'https://mphc.gov.in/PDF/web_pdf/JJC/LAW%20%26%20POLICY/ACT%20%26%20RULES/Other%20Child%20related%20Legislations/The%20Rights%20of%20Persons%20with%20Disabilities%20Act%2C%202016.pdf',
  checkedOn: '2026-11-30',
};

export const BASICS = [
  {
    section: '2(y)',
    text: 'Reasonable accommodation means a necessary and appropriate change or adjustment, without a disproportionate or undue burden in the particular case, so that a person with a disability can use their rights equally with others.',
  },
  { section: '2(h)', text: 'Refusing reasonable accommodation counts as discrimination.' },
  { section: '3(5)', text: 'The government must take steps to ensure reasonable accommodation.' },
];

const commissioners = [
  {
    section: '75(1)(b) and 76',
    text: 'For matters under the Central Government, the Chief Commissioner can inquire into a deprivation of rights. The authority it writes to must report its action within three months.',
  },
  {
    section: '80(b) and 81',
    text: 'For matters under a State Government, the State Commissioner can do the same, with the same three month period.',
  },
];

export const SETTINGS = {
  governmentJob: {
    title: 'A job in a government establishment',
    escalation: [
      {
        section: '20(2) and 23(2)',
        text: 'Complain to the Grievance Redressal Officer of the establishment, who must investigate and take it up for corrective action.',
      },
      { section: '23(3)', text: 'The complaint is to be inquired into within two weeks of registration.' },
      { section: '23(4)', text: 'If you are not satisfied, you may approach the District-Level Committee on disability.' },
      ...commissioners,
    ],
  },
  governmentService: { title: 'A government service or office', escalation: commissioners },
  other: { title: 'A private or other organisation', escalation: commissioners },
};

export const LIMITS = { barrier: 600, change: 600 };

const HEALTH_WORDS =
  /\b(diagnos\w*|medical|prescri\w*|medication|disorder|syndrome|disease|surgery|therapy|psychiatr\w*|hiv|certificate)\b/i;

/** Words that suggest health details. They are pointed out, never removed or sent anywhere. */
export function findHealthDetails(text) {
  const words = String(text || '').match(new RegExp(HEALTH_WORDS.source, 'gi')) || [];
  return [...new Set(words.map((word) => word.toLowerCase()))];
}

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

/** Builds a request from the barrier and the change wanted. No health or identity field exists. */
export function buildRequest(input) {
  const setting = SETTINGS[input?.setting];
  if (!setting) return { ok: false, error: 'Choose where you need the accommodation.' };
  const barrier = clean(input.barrier);
  const change = clean(input.change);
  if (!barrier) return { ok: false, error: 'Describe what is getting in your way.' };
  if (!change) return { ok: false, error: 'Describe the change you are asking for.' };
  if (barrier.length > LIMITS.barrier || change.length > LIMITS.change) {
    return { ok: false, error: 'Keep each answer under 600 characters.' };
  }
  const letter = [
    'Subject: Request for reasonable accommodation',
    '',
    `This request concerns ${setting.title.toLowerCase()}.`,
    '',
    `What is getting in my way: ${barrier}`,
    '',
    `The change I am asking for: ${change}`,
    '',
    'I am making this request under the Rights of Persons with Disabilities Act, 2016.',
    'Please reply in writing, in a format I can read, saying what you will do and by when.',
    'If this change is not possible, please explain why and suggest another one.',
    '',
    'Name:',
    'Date:',
  ].join('\n');
  return { ok: true, letter, warnings: findHealthDetails(`${barrier} ${change}`) };
}
