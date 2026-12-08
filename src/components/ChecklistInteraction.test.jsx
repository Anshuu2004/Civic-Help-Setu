// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import Checklist from './Checklist';
import Saved from '../pages/Saved';
import { MOCK_SERVICES } from '../data/services';
import { CHECKLIST_STORAGE_KEY } from '../services/checklistStorage';
import { setCurrentActor } from '../services/accessControl';
import { LanguageProvider } from '../context/LanguageContext';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
  useOptionalAuth: () => null,
}));
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }),
}));
vi.mock('../context/ConfirmationDialogContext', () => ({
  useConfirm: () => vi.fn().mockResolvedValue(true),
}));

const makeLocalStorageMock = (initial = {}) => {
  const store = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((k) => (store.has(k) ? store.get(k) : null)),
    setItem: vi.fn((k, v) => store.set(k, String(v))),
    removeItem: vi.fn((k) => store.delete(k)),
    clear: vi.fn(() => store.clear()),
  };
};

let container;
let root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  setCurrentActor(null);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const buttonByText = (text) =>
  Array.from(container.querySelectorAll('button')).find((b) =>
    b.textContent.includes(text)
  );

describe('Checklist save, resume, reset, storage failure, and keyboard access (#1938)', () => {
  it('saves without an account, resumes on remount, and moves keyboard focus to next remaining item', async () => {
    const storage = makeLocalStorageMock();
    vi.stubGlobal('localStorage', storage);

    await act(async () => {
      root.render(
        <Checklist
          items={['Birth record', 'Address proof', 'Affidavit']}
          checklistId="service_birth-certificate"
          label="Application checklist"
          storage={storage}
        />
      );
    });

    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(3);

    await act(async () => {
      checkboxes[0].click();
    });

    await act(async () => {
      buttonByText('Save progress').click();
    });

    const stored = JSON.parse(storage.getItem(CHECKLIST_STORAGE_KEY));
    expect(stored['service_birth-certificate'].checked).toEqual(['Birth record']);
    expect(container.textContent).toContain('1 of 3 completed · 2 remaining');

    // Simulate leaving and coming back (remount fresh instance)
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await act(async () => {
      root.render(
        <Checklist
          items={['Birth record', 'Address proof', 'Affidavit']}
          checklistId="service_birth-certificate"
          label="Application checklist"
          storage={storage}
        />
      );
    });

    expect(container.textContent).toContain('Saved progress resumed:');
    expect(container.textContent).toContain('1 of 3 done, 2 remaining');

    // Keyboard focus jumps to first unchecked checkbox
    const jumpBtn = buttonByText('Continue next remaining');
    expect(jumpBtn).toBeTruthy();
    await act(async () => {
      jumpBtn.click();
    });
    const remountedCheckboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(document.activeElement).toBe(remountedCheckboxes[1]);
  });

  it('confirms before reset, cancels cleanly, and deletes saved data on confirm', async () => {
    const storage = makeLocalStorageMock({
      [CHECKLIST_STORAGE_KEY]: JSON.stringify({
        'service_birth-certificate': { checked: ['Birth record'], rev: 1 },
      }),
    });
    vi.stubGlobal('localStorage', storage);

    await act(async () => {
      root.render(
        <Checklist
          items={['Birth record', 'Address proof']}
          checklistId="service_birth-certificate"
          storage={storage}
        />
      );
    });

    await act(async () => {
      buttonByText('Reset progress').click();
    });
    expect(container.textContent).toContain('Clear all ticks and delete saved progress');

    // Cancel keeps progress and restores focus to Reset button
    await act(async () => {
      buttonByText('Cancel').click();
    });
    expect(
      JSON.parse(storage.getItem(CHECKLIST_STORAGE_KEY))['service_birth-certificate'].checked
    ).toEqual(['Birth record']);
    expect(document.activeElement).toBe(buttonByText('Reset progress'));

    // Confirm deletes saved data
    await act(async () => {
      buttonByText('Reset progress').click();
    });
    await act(async () => {
      buttonByText('Yes, clear all').click();
    });
    expect(JSON.parse(storage.getItem(CHECKLIST_STORAGE_KEY))).toEqual({});
    expect(container.textContent).toContain('0 of 2 completed · 2 remaining');
  });

  it('handles write failure and retries saving when storage recovers', async () => {
    const store = new Map();
    const storage = {
      getItem: vi.fn((k) => (store.has(k) ? store.get(k) : null)),
      setItem: vi.fn(() => {
        throw new Error('QuotaExceededError');
      }),
      removeItem: vi.fn((k) => store.delete(k)),
    };

    await act(async () => {
      root.render(
        <Checklist
          items={['Birth record', 'Address proof']}
          checklistId="service_birth-certificate"
          storage={storage}
        />
      );
    });

    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    await act(async () => {
      checkboxes[0].click();
    });
    await act(async () => {
      buttonByText('Save progress').click();
    });

    expect(container.textContent).toContain('Your changes could not be saved in this browser');
    expect(checkboxes[0].checked).toBe(true);

    // Storage recovers; retry succeeds
    storage.setItem.mockImplementation((k, v) => store.set(k, String(v)));
    await act(async () => {
      buttonByText('Retry saving').click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(container.textContent).toContain('All changes saved locally in this browser.');
    expect(
      JSON.parse(storage.getItem(CHECKLIST_STORAGE_KEY))['service_birth-certificate'].checked
    ).toEqual(['Birth record']);
  });

  it('clears malformed storage data when user clicks Clear unreadable data', async () => {
    const storage = makeLocalStorageMock({
      [CHECKLIST_STORAGE_KEY]: '{not-valid-json',
    });

    await act(async () => {
      root.render(
        <Checklist
          items={['Birth record', 'Address proof']}
          checklistId="service_birth-certificate"
          storage={storage}
        />
      );
    });

    expect(container.textContent).toContain('malformed');
    await act(async () => {
      buttonByText('Clear unreadable data').click();
    });
    expect(storage.removeItem).toHaveBeenCalledWith(CHECKLIST_STORAGE_KEY);
    expect(container.textContent).not.toContain('Clear unreadable data');
  });
});

describe('Saved checklist resume integration (#1938)', () => {
  it('lists in-progress checklists on Saved page with Resume link and Clear all action', async () => {
    const birthService = MOCK_SERVICES.find((s) => s.id === 'birth-certificate');
    const storage = makeLocalStorageMock({
      [CHECKLIST_STORAGE_KEY]: JSON.stringify({
        'service_birth-certificate': {
          checked: [birthService.documents[0]],
          rev: 1,
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
      }),
    });
    vi.stubGlobal('localStorage', storage);

    await act(async () => {
      root.render(
        <LanguageProvider>
          <MemoryRouter initialEntries={['/saved']}>
            <Saved />
          </MemoryRouter>
        </LanguageProvider>
      );
    });

    expect(container.textContent).toContain('In-Progress Application Checklists');
    expect(container.textContent).toContain(`1 of ${birthService.documents.length} completed`);
    const resumeLink = container.querySelector('a[href="/services/birth-certificate#service-checklist"]');
    expect(resumeLink).toBeTruthy();
    expect(resumeLink.textContent).toContain('Resume checklist');

    await act(async () => {
      buttonByText('Clear all checklists').click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain('In-Progress Application Checklists');
  });
});
