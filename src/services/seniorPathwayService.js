export const TEXT_SIZES = [
  { id: 'normal', label: 'Normal text', scale: 1 },
  { id: 'large', label: 'Large text', scale: 1.25 },
  { id: 'xlarge', label: 'Extra large text', scale: 1.5 },
];

export const STEPS = [
  { id: 'need', title: 'Write down what you need', detail: 'One sentence is enough. For example: I want to apply for a pension.', items: ['My need in one sentence'] },
  { id: 'office', title: 'Find the right office', detail: 'Check the service page or call the office. Ask if you can apply without visiting.', items: ['Office name and address', 'Opening hours'] },
  { id: 'papers', title: 'Ask which papers are needed', detail: 'Ask the office. Keep the originals with you and hand over copies unless they ask otherwise.', items: ['List of papers from the office', 'Copies of those papers'] },
  { id: 'visit', title: 'Plan your visit', detail: 'Ask about a priority queue, seating, a ramp and help with forms. Availability differs between offices.', items: ['Travel plan', 'Medicines and glasses you need for the day'] },
  { id: 'receipt', title: 'Keep proof and follow up', detail: 'Ask for a receipt and the date by which you should hear back.', items: ['Receipt or reference number', 'Date to follow up'] },
];

/** What a resident may ask a helper to do. Nothing is granted unless ticked. */
export const HELP_TASKS = [
  { id: 'travel', label: 'Come with me or arrange travel', steps: ['office', 'visit'] },
  { id: 'reading', label: 'Read information and forms to me', steps: ['need', 'papers'] },
  { id: 'copies', label: 'Make copies of papers', steps: ['papers'] },
  { id: 'followUp', label: 'Remind me to follow up', steps: ['receipt'] },
];

/** Things a helper permission never covers, whatever is ticked. */
export const NEVER_SHARED = [
  'Signing or giving consent for you',
  'Your passwords, one-time codes and PINs',
  'Money or bank access',
];

const allItems = STEPS.flatMap((step) => step.items);

export function progress(ticked = []) {
  return { done: allItems.filter((item) => ticked.includes(item)).length, total: allItems.length };
}

export function nextStep(ticked = []) {
  return STEPS.find((step) => step.items.some((item) => !ticked.includes(item))) || null;
}

/** A note for a helper that contains only the steps linked to the chosen tasks. */
export function helperNote(taskIds = []) {
  const tasks = HELP_TASKS.filter((task) => taskIds.includes(task.id));
  if (!tasks.length) return { ok: false, error: 'Choose at least one thing you want help with.' };
  const stepIds = new Set(tasks.flatMap((task) => task.steps));
  return {
    ok: true,
    tasks: tasks.map((task) => task.label),
    steps: STEPS.filter((step) => stepIds.has(step.id)).map(({ title, detail }) => ({ title, detail })),
    never: NEVER_SHARED,
  };
}
