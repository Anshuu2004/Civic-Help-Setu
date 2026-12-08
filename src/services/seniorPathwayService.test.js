import { describe, it, expect } from 'vitest';
import {
  HELP_TASKS,
  NEVER_SHARED,
  STEPS,
  TEXT_SIZES,
  helperNote,
  nextStep,
  progress,
} from './seniorPathwayService.js';

describe('seniorPathwayService', () => {
  it('keeps item names unique and helper tasks linked to real steps', () => {
    const items = STEPS.flatMap((step) => step.items);
    expect(new Set(items).size).toBe(items.length);
    const ids = STEPS.map((step) => step.id);
    expect(HELP_TASKS.flatMap((task) => task.steps).every((id) => ids.includes(id))).toBe(true);
    expect(TEXT_SIZES.map((size) => size.scale)).toEqual([1, 1.25, 1.5]);
  });

  it('moves to the first step with something left', () => {
    expect(nextStep([]).id).toBe('need');
    expect(nextStep(STEPS[0].items).id).toBe('office');
    expect(nextStep(STEPS.flatMap((step) => step.items))).toBeNull();
    expect(progress(['not an item']).done).toBe(0);
  });

  it('shares nothing by default', () => {
    expect(helperNote().ok).toBe(false);
    expect(helperNote(['unknown']).ok).toBe(false);
  });

  it('includes only the steps for the chosen help, with the fixed limits', () => {
    const note = helperNote(['copies']);
    expect(note.tasks).toEqual(['Make copies of papers']);
    expect(note.steps.map((step) => step.title)).toEqual(['Ask which papers are needed']);
    expect(note.never).toBe(NEVER_SHARED);
  });
});
