// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import SeniorCitizenPathwayPage from './SeniorCitizenPathwayPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <SeniorCitizenPathwayPage />
      </MemoryRouter>
    )
  );
};
const control = (text) =>
  [...host.querySelectorAll('label')]
    .find((node) => node.textContent.trim() === text)
    .querySelector('input');

describe('SeniorCitizenPathwayPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('asks for no personal details and scales the text', () => {
    render();
    expect(host.querySelector('input[type="text"], input[type="number"], textarea')).toBeNull();
    act(() => control('Extra large text').click());
    expect(host.querySelector('.container').style.fontSize).toBe('1.5rem');
  });

  it('tracks progress, prints, and writes a note only for chosen help', () => {
    window.print = vi.fn();
    render();
    act(() => control('My need in one sentence').click());
    expect(host.querySelector('[role="status"]').textContent).toContain('Next: Find the right office');
    act(() => host.querySelector('button').click());
    expect(window.print).toHaveBeenCalled();

    expect(host.querySelector('section[aria-label="Note for your helper"]')).toBeNull();
    act(() => control('Make copies of papers').click());
    const note = host.querySelector('section[aria-label="Note for your helper"]').textContent;
    expect(note).toContain('Ask which papers are needed');
    expect(note).not.toContain('Plan your visit');
  });
});
