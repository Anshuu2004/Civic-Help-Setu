import { describe, it, expect } from 'vitest';
import {
  NOT_LEGAL_ADVICE,
  advance,
  buildBrief,
  findGuide,
  latestVerified,
  loadGuides,
  longestPath,
  validateGuide,
  walk,
} from './rightsGuideService.js';

const guides = loadGuides();

const result = (title) => ({
  type: 'result',
  title,
  summary: 'A summary.',
  provisions: [{ ref: 'Article 21', kind: 'fundamental', why: 'It may be relevant.', limits: 'Courts decide.' }],
  unknowns: ['The date.'],
  steps: [{ who: 'A lawyer', what: 'Ask.', documents: ['A paper'] }],
  evidence: ['Keep copies.'],
  escalation: ['Ask legal aid.'],
  uncertainty: 'This cannot say who is right.',
});

const sample = () => ({
  slug: 'sample-guide',
  issue: 1,
  title: 'Sample guide',
  summary: 'A sample.',
  jurisdiction: 'India.',
  urgentNote: 'If anyone is in danger call 112.',
  reviewNote: 'Needs legal review.',
  sources: [{ label: 'Official', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' }],
  start: 'q1',
  nodes: {
    q1: {
      type: 'question',
      prompt: 'What happened?',
      options: [
        { id: 'a', label: 'A', next: 'q2' },
        { id: 'unsure', label: 'Not sure', next: 'r2' },
      ],
    },
    q2: {
      type: 'question',
      prompt: 'Who?',
      options: [
        { id: 'x', label: 'X', next: 'r1' },
        { id: 'unsure', label: 'Not sure', next: 'r2' },
      ],
    },
    r1: result('First result'),
    r2: result('Second result'),
  },
});

describe('every published rights guide', () => {
  it('includes the claim navigator', () => {
    expect(findGuide('rights-claim-navigator', guides)).not.toBeNull();
  });

  it('has unique slugs and issue numbers', () => {
    expect(new Set(guides.map((g) => g.slug)).size).toBe(guides.length);
    expect(new Set(guides.map((g) => g.issue)).size).toBe(guides.length);
  });

  for (const guide of guides) {
    describe(guide.slug, () => {
      it('passes validation', () => {
        expect(validateGuide(guide)).toEqual([]);
      });

      it('shows a verified date and starts with emergency guidance', () => {
        expect(latestVerified(guide)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(guide.urgentNote).toMatch(/112|emergency/i);
      });

      it('can be walked from the start to a result by always choosing the first option', () => {
        const answers = [];
        let state = walk(guide, answers);
        let guard = 0;
        while (!state.done && guard < 20) {
          answers.push({ node: state.current, option: state.node.options[0].id });
          state = walk(guide, answers);
          guard += 1;
        }
        expect(state.done).toBe(true);
        expect(buildBrief(guide, answers)).toContain('not a legal opinion');
      });

      it('lets a person answer "not sure" at every question and still reach a result', () => {
        const answers = [];
        let state = walk(guide, answers);
        let guard = 0;
        while (!state.done && guard < 20) {
          answers.push({ node: state.current, option: 'unsure' });
          state = walk(guide, answers);
          guard += 1;
        }
        expect(state.done).toBe(true);
      });
    });
  }
});

describe('validateGuide', () => {
  it('accepts a well formed guide', () => {
    expect(validateGuide(sample())).toEqual([]);
  });

  it('rejects a legal conclusion, a promise and an invented limitation period', () => {
    const g = sample();
    g.nodes.r1.summary = 'Your rights have been violated, and you will win.';
    g.nodes.r2.summary = 'The limitation period is 30 days from the order.';
    const text = validateGuide(g).join(' | ');
    expect(text).toContain('wording a rights guide must avoid');
    expect(validateGuide(g).length).toBeGreaterThanOrEqual(3);
  });

  it('allows a hedge such as "no guarantee"', () => {
    const g = sample();
    g.nodes.r1.summary = 'There is no guarantee of any outcome, and this does not guarantee a result either.';
    expect(validateGuide(g)).toEqual([]);
  });

  it('rejects non-official or non-https sources and bad dates', () => {
    const g = sample();
    g.sources = [
      { label: 'Blog', url: 'https://example.org/', checkedOn: '2026-12-10' },
      { label: 'Plain', url: 'http://nalsa.gov.in/', checkedOn: '2026-12-10' },
      { label: 'Undated', url: 'https://nalsa.gov.in/', checkedOn: 'soon' },
    ];
    expect(validateGuide(g)).toHaveLength(3);
  });

  it('rejects a question with no "unsure" option, a dangling link and a loop', () => {
    const g = sample();
    g.nodes.q2.options = [{ id: 'x', label: 'X', next: 'missing' }, { id: 'y', label: 'Y', next: 'q1' }];
    const text = validateGuide(g).join(' | ');
    expect(text).toContain('"unsure"');
    expect(text).toContain('does not exist');
    expect(text).toContain('loop');
  });

  it('rejects an unreachable node, a result without uncertainty, and a provision without limits', () => {
    const g = sample();
    g.nodes.orphan = result('Orphan');
    delete g.nodes.r1.uncertainty;
    delete g.nodes.r2.provisions[0].limits;
    const text = validateGuide(g).join(' | ');
    expect(text).toContain('"orphan" cannot be reached');
    expect(text).toContain('uncertainty');
    expect(text).toContain('limits');
  });

  it('requires emergency guidance and a review note', () => {
    const g = sample();
    g.urgentNote = 'Be careful.';
    g.reviewNote = 'All good.';
    const text = validateGuide(g).join(' | ');
    expect(text).toContain('urgentNote');
    expect(text).toContain('reviewNote');
  });

  it('rejects angle brackets', () => {
    const g = sample();
    g.nodes.q1.prompt = 'What <b>happened</b>?';
    expect(validateGuide(g).join(' ')).toContain('prompt');
  });
});

describe('walking and the brief', () => {
  const g = sample();

  it('follows answers and stops at a result', () => {
    expect(walk(g, []).current).toBe('q1');
    const s = walk(g, [{ node: 'q1', option: 'a' }, { node: 'q2', option: 'x' }]);
    expect(s).toMatchObject({ current: 'r1', done: true });
    expect(s.path.map((p) => p.label)).toEqual(['A', 'X']);
  });

  it('ignores an answer that does not belong to the current question', () => {
    expect(walk(g, [{ node: 'q2', option: 'x' }]).current).toBe('q1');
    expect(advance(g, 'q1', 'nope')).toBeNull();
    expect(advance(g, 'r1', 'a')).toBeNull();
  });

  it('counts the longest route', () => {
    expect(longestPath(g)).toBe(2);
  });

  it('builds a brief only once a result is reached, with the disclaimer and no free text', () => {
    expect(buildBrief(g, [{ node: 'q1', option: 'a' }])).toBe('');
    const brief = buildBrief(g, [{ node: 'q1', option: 'a' }, { node: 'q2', option: 'x' }]);
    expect(brief).toContain('First result');
    expect(brief).toContain('Not a petition, not a filed document and not a legal opinion.');
    expect(brief).toContain('not a finding that any right was violated');
    expect(brief).toContain(NOT_LEGAL_ADVICE);
    expect(brief).toContain('1. What happened? A');
  });
});
