// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import GlossaryContentPanel from './GlossaryContentPanel.jsx';
import { ToastProvider } from '../../context/ToastContext.jsx';
import { setCurrentActor } from '../../services/accessControl.js';
import { getGlossaryEntries, submitGlossarySuggestion } from '../../services/civicGlossaryService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let host;

const mount = () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root.render(
      <ToastProvider>
        <GlossaryContentPanel actorName="PriyaAdmin" />
      </ToastProvider>
    );
  });
};

const setField = (el, value) =>
  act(() => {
    const proto = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName] ?? HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });

beforeEach(() => {
  localStorage.clear();
  setCurrentActor({ id: 'a1', role: 'admin', username: 'PriyaAdmin' });
});

afterEach(() => {
  if (root) {
    act(() => root.unmount());
    host.remove();
    root = null;
  }
  setCurrentActor(null);
  document.body.innerHTML = '';
});

describe('GlossaryContentPanel (#1939)', () => {
  it('allows maintainers to add a glossary entry through the admin content workflow', () => {
    const beforeCount = getGlossaryEntries().length;
    mount();

    const addBtn = [...host.querySelectorAll('button')].find((b) => b.textContent.includes('Add glossary entry'));
    act(() => addBtn.click());

    const form = host.querySelector('form');
    const findControl = (labelSnippet) =>
      [...form.querySelectorAll('label')].find((l) => l.textContent.includes(labelSnippet))?.querySelector('input, textarea, select');

    setField(findControl('Term or acronym title'), 'e-Sign Consent');
    setField(findControl('Category'), 'identity');
    setField(findControl('Plain-language explanation'), 'Digital confirmation using Aadhaar OTP to sign a public form.');
    setField(findControl('Official source name'), 'Controller of Certifying Authorities');
    setField(findControl('Official source URL'), 'https://cca.gov.in');

    const submitBtn = form.querySelector('button[type="submit"]');
    act(() => submitBtn.click());

    const entries = getGlossaryEntries();
    expect(entries.length).toBe(beforeCount + 1);
    expect(entries.some((e) => e.term === 'e-Sign Consent')).toBe(true);
  });

  it('displays pending suggestions and lets a maintainer approve them as needing verification', () => {
    submitGlossarySuggestion({
      term: 'Bhulekh Record',
      suggestedDefinition: 'Online land parcel and ownership register maintained by state revenue boards.',
      rationale: 'Observed on UP Bhulekh portal.',
    });

    mount();
    expect(host.textContent).toContain('Pending Glossary Suggestions (1)');
    expect(host.textContent).toContain('Bhulekh Record');

    const approveBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Approve (needs verification)')
    );
    act(() => approveBtn.click());

    expect(host.textContent).not.toContain('Pending Glossary Suggestions');
    expect(getGlossaryEntries().some((e) => e.term === 'Bhulekh Record')).toBe(true);
  });
});
