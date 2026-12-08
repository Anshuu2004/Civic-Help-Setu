import { describe, it, expect, beforeEach } from 'vitest';
import { KeyboardNavigationHarnessService } from './keyboardNavigationHarnessService';

describe('KeyboardNavigationHarnessService', () => {
  let service;

  beforeEach(() => {
    service = new KeyboardNavigationHarnessService();
  });

  it('validates natural DOM tab sequence and flags positive tabindex anti-patterns', () => {
    const elements = [
      { id: 'btn-skip-link', tagName: 'A', tabIndex: 0 },
      { id: 'input-service-search', tagName: 'INPUT', tabIndex: 0 },
      { id: 'btn-anti-pattern', tagName: 'BUTTON', tabIndex: 5 }, // Anti-pattern
      { id: 'btn-submit', tagName: 'BUTTON', tabIndex: 0 }
    ];

    const result = service.validateTabSequence(elements);
    expect(result.valid).toBe(false);
    expect(result.violations.length).toBe(1);
    expect(result.violations[0].violation).toBe('POSITIVE_TABINDEX');
    expect(result.focusOrder).toEqual([
      'btn-skip-link',
      'input-service-search',
      'btn-anti-pattern',
      'btn-submit'
    ]);
  });

  it('verifies modal focus trap, bounding focus inside modal elements', () => {
    const modalCtx = {
      modalOpen: true,
      focusableElementsInModal: ['btn-modal-close', 'input-feedback-text', 'btn-modal-submit'],
      previousActiveElementId: 'btn-open-feedback-trigger'
    };

    const trap = service.verifyModalFocusTrap(modalCtx);
    expect(trap.trapped).toBe(true);
    expect(trap.initialFocusedElementId).toBe('btn-modal-close');
    expect(trap.lastElementId).toBe('btn-modal-submit');
    expect(trap.restoresFocusTo).toBe('btn-open-feedback-trigger');
  });

  it('handles widget arrow and escape keypress events correctly', () => {
    const widget = { itemCount: 5, currentIndex: 2 };

    const down = service.handleWidgetKeyPress({ key: 'ArrowDown' }, widget);
    expect(down.action).toBe('MOVE_FOCUS');
    expect(down.newIndex).toBe(3);

    const up = service.handleWidgetKeyPress({ key: 'ArrowUp' }, widget);
    expect(up.action).toBe('MOVE_FOCUS');
    expect(up.newIndex).toBe(1);

    const escape = service.handleWidgetKeyPress({ key: 'Escape' }, widget);
    expect(escape.action).toBe('CLOSE_OR_CANCEL');
  });
});
