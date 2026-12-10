import { describe, it, expect } from 'vitest';
import {
  HELP_LINE,
  NO_CALCULATION_NOTE,
  attentionList,
  buildBrief,
  buildDocumentIndex,
  daysBetween,
  deadlineStatus,
  decryptEntries,
  encryptEntries,
  isDay,
  sortEntries,
  validateEntry,
} from './caseTimelineService.js';

const entry = (over = {}) => ({ id: 1, kind: 'order', date: '2026-12-01', title: 'Order received', ...over });
const TODAY = '2026-12-10';

describe('dates', () => {
  it('accepts only real calendar days', () => {
    expect(isDay('2026-12-10')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('10-12-2026')).toBe(false);
    expect(isDay('')).toBe(false);
  });

  it('counts whole days across a month and a leap day', () => {
    expect(daysBetween('2026-12-10', '2026-12-17')).toBe(7);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-12-10', '2026-12-01')).toBe(-9);
  });
});

describe('validateEntry', () => {
  it('accepts a simple entry', () => {
    expect(validateEntry(entry())).toEqual([]);
  });

  it('flags missing facts rather than guessing them', () => {
    expect(validateEntry({ kind: 'nope', date: 'tomorrow', title: '' })).toHaveLength(3);
  });

  it('requires a source for any legal due date and a confirmation date for a statutory one', () => {
    const base = { basis: 'court', dueDate: '2026-12-20', source: '' };
    expect(validateEntry(entry({ deadline: base })).join(' ')).toContain('where the due date is written');
    expect(validateEntry(entry({ deadline: { ...base, source: 'Order, para 4' } }))).toEqual([]);
    expect(validateEntry(entry({ deadline: { basis: 'statute', dueDate: '2026-12-20', source: 'Told by DLSA lawyer' } })).join(' ')).toContain('laws are amended');
    expect(validateEntry(entry({ deadline: { basis: 'mine', dueDate: '2026-12-20' } }))).toEqual([]);
  });
});

describe('deadlineStatus', () => {
  it('says nothing when no deadline was entered', () => {
    expect(deadlineStatus(entry(), TODAY)).toBeNull();
  });

  it('treats an unknown or disputed deadline as urgent and recommends legal help, never a calculated date', () => {
    const unknown = deadlineStatus(entry({ deadline: { basis: 'unknown' } }), TODAY);
    expect(unknown).toMatchObject({ state: 'unknown', urgent: true });
    expect(unknown.advice).toContain(HELP_LINE);
    const disputed = deadlineStatus(entry({ deadline: { basis: 'court', dueDate: '2026-12-30', source: 'Order', disputed: true } }), TODAY);
    expect(disputed.text).toBe('This date is disputed.');
    expect(disputed.advice).toContain('legal');
  });

  it('flags a date within a week, or already passed, as urgent with a human-help recommendation', () => {
    const soon = deadlineStatus(entry({ deadline: { basis: 'court', dueDate: '2026-12-17', source: 'Order para 2' } }), TODAY);
    expect(soon).toMatchObject({ state: 'soon', urgent: true });
    expect(soon.advice).toBe(HELP_LINE);
    const passed = deadlineStatus(entry({ deadline: { basis: 'office', dueDate: '2026-12-05', source: 'Notice' } }), TODAY);
    expect(passed).toMatchObject({ state: 'passed', urgent: true });
    expect(passed.text).toContain('5 days ago');
  });

  it('does not move a date for weekends, holidays or service: it warns that they can matter', () => {
    // 2026-12-26 is a Saturday. The date is shown exactly as entered.
    const s = deadlineStatus(entry({ deadline: { basis: 'office', dueDate: '2026-12-26', source: 'Notice' } }), TODAY);
    expect(s.text).toContain('2026-12-26');
    expect(s.state).toBe('upcoming');
    expect(s.advice).toContain('Weekends, holidays and the date of service');
  });

  it('shows the exact source with every legal date, and calls a personal reminder not a legal deadline', () => {
    const legal = deadlineStatus(entry({ deadline: { basis: 'statute', dueDate: '2027-01-30', source: 'Told by lawyer, 9 Dec', checkedOn: '2026-12-09' } }), TODAY);
    expect(legal.text).toContain('Source: Told by lawyer, 9 Dec');
    const mine = deadlineStatus(entry({ deadline: { basis: 'mine', dueDate: '2026-12-12' } }), TODAY);
    expect(mine.text).toContain('Not a legal deadline');
    expect(mine.urgent).toBe(false);
  });

  it('flags an incomplete date instead of guessing', () => {
    expect(deadlineStatus(entry({ deadline: { basis: 'court', dueDate: 'soon', source: 'Order' } }), TODAY)).toMatchObject({ state: 'incomplete', urgent: true });
  });
});

describe('brief and index', () => {
  const entries = [
    entry({ id: 3, date: '2026-12-08', kind: 'hearing', title: 'Hearing', document: 'Hearing notice' }),
    entry({ id: 1, date: '2026-11-20', kind: 'incident', title: 'Incident', note: 'Sensitive detail', private: false }),
    entry({ id: 2, date: '2026-11-25', kind: 'advice', title: 'Told to see a lawyer', note: 'Very private', private: true, document: 'Secret' }),
  ];

  it('sorts by date and keeps the order stable for the same day', () => {
    expect(sortEntries(entries).map((e) => e.id)).toEqual([1, 2, 3]);
    expect(sortEntries([entry({ id: 5 }), entry({ id: 4 })]).map((e) => e.id)).toEqual([4, 5]);
  });

  it('leaves out private entries and, by default, notes; and always carries the no-calculation note', () => {
    const brief = buildBrief(entries, { today: TODAY });
    expect(brief).toContain(NO_CALCULATION_NOTE);
    expect(brief).toContain('2026-11-20  Incident: Incident');
    expect(brief).not.toContain('Sensitive detail');
    expect(brief).not.toContain('Told to see a lawyer');
    expect(brief).toContain('1 private entry was left out.');
    expect(buildBrief(entries, { today: TODAY, includeNotes: true })).toContain('Note: Sensitive detail');
  });

  it('lists only documents from entries that are not private', () => {
    expect(buildDocumentIndex(entries)).toBe('1. Hearing notice (Hearing or appointment, 2026-12-08)');
    expect(buildDocumentIndex([])).toBe('No documents listed.');
  });

  it('lists what needs attention first', () => {
    const list = attentionList([entry({ id: 1, deadline: { basis: 'unknown' } }), entry({ id: 2, deadline: { basis: 'mine', dueDate: '2026-12-11' } })], TODAY);
    expect(list.map((x) => x.entry.id)).toEqual([1]);
  });
});

describe('encrypted export', () => {
  const entries = [entry({ note: 'secret words' })];

  it('round-trips with the right passphrase and hides the content in the file', async () => {
    const file = await encryptEntries(entries, 'correct horse battery');
    expect(file).not.toContain('secret words');
    expect(file).not.toContain('Order received');
    expect(await decryptEntries(file, 'correct horse battery')).toEqual(entries);
  });

  it('fails with the wrong passphrase, a changed file, or something that is not a timeline', async () => {
    const file = await encryptEntries(entries, 'correct horse battery');
    await expect(decryptEntries(file, 'wrong passphrase!')).rejects.toThrow('Wrong passphrase');
    const changed = JSON.parse(file);
    changed.data = changed.data.slice(0, -4) + 'AAAA';
    await expect(decryptEntries(JSON.stringify(changed), 'correct horse battery')).rejects.toThrow('Wrong passphrase');
    await expect(decryptEntries('hello', 'x')).rejects.toThrow('not a timeline file');
  });

  it('refuses a short passphrase and uses a new salt every time', async () => {
    await expect(encryptEntries(entries, 'short')).rejects.toThrow('at least 8');
    const a = JSON.parse(await encryptEntries(entries, 'long enough pass'));
    const b = JSON.parse(await encryptEntries(entries, 'long enough pass'));
    expect(a.salt).not.toBe(b.salt);
  });
});
