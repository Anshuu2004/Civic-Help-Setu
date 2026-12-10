// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { RightsGuide, RightsGuideIndex } from './RightsGuidePage.jsx';
import { findGuide, loadGuides, NOT_LEGAL_ADVICE } from '../services/rightsGuideService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const guide = findGuide('rights-claim-navigator');
let root;
let host;

function mount(node) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));
}
afterEach(() => {
  if (root) act(() => root.unmount());
  if (host) host.remove();
  root = null;
  host = null;
});
const click = (el) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const button = (label) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const pick = (label) => click([...host.querySelectorAll('input[type=radio]')].find((r) => r.parentElement.textContent.trim() === label));

describe('RightsGuideIndex', () => {
  it('lists guides with one h1 and the not-legal-advice line', () => {
    const html = renderToStaticMarkup(<MemoryRouter><RightsGuideIndex guides={loadGuides()} /></MemoryRouter>);
    expect((html.match(/<h1/g) || []).length).toBe(1);
    expect(html).toContain('href="/learn/rights-guides/rights-claim-navigator"');
    expect(html).toContain('It is not legal advice');
  });
});

describe('RightsGuide first screen', () => {
  const html = renderToStaticMarkup(<MemoryRouter><RightsGuide guide={guide} /></MemoryRouter>);

  it('puts emergency help and the disclaimer before the first question', () => {
    expect(html.indexOf('If someone is in danger right now')).toBeLessThan(html.indexOf('Question 1'));
    expect(html).toContain('call 112');
    expect(html).toContain(NOT_LEGAL_ADVICE);
    expect(html).toContain('No account of what happened is asked for or stored');
  });

  it('asks the first question as a labelled radio group and disables Next until one is chosen', () => {
    expect(html).toContain('<legend');
    expect(html).toContain('type="radio"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Next<\/button>/);
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('type="text"');
  });

  it('shows the official sources, jurisdiction, last-verified date and the review note', () => {
    expect(html).toContain('Last verified: 2026-12-10.');
    expect(html).toContain('href="https://legislative.gov.in/constitution-of-india/"');
    expect(html).toContain('has not yet checked this guide');
  });
});

describe('answering through to a result', () => {
  it('walks the questions, shows provisions with limits, and goes back and restarts', () => {
    mount(<RightsGuide guide={guide} />);
    expect(host.textContent).toContain('Question 1 of up to 2');
    pick('Someone I know was arrested or held by the police');
    click(button('Next'));
    expect(host.querySelector('#rg-result').textContent).toContain('Protections that may be relevant after an arrest');
    expect(host.textContent).toContain('Article 22(1) and 22(2)');
    expect(host.textContent).toContain('Limits and exceptions:');
    expect(host.textContent).toContain('These are starting points to ask a lawyer about.');
    expect(host.textContent).toContain('How sure is this guide?');

    click(button('Change my last answer'));
    expect(host.textContent).toContain('Question 1');
    pick(guide.nodes.topic.options[0].label);
    click(button('Next'));
    expect(host.textContent).toContain('Who treated you this way?');
    click(button('Back'));
    expect(host.textContent).toContain('Which of these is closest');
  });

  it('counts ticked documents and keeps the notes free of anything typed', () => {
    mount(<RightsGuide guide={guide} />);
    pick(guide.nodes.topic.options[0].label);
    click(button('Next'));
    pick(guide.nodes.who.options[0].label);
    click(button('Next'));
    expect(host.textContent).toContain('Have ready (0 of 2)');
    click(host.querySelector('fieldset input[type=checkbox]'));
    expect(host.textContent).toContain('Have ready (1 of 2)');
    expect(host.textContent).toContain('Ticks are not saved.');
    expect(host.querySelectorAll('textarea, input[type=text]').length).toBe(0);
  });
});
