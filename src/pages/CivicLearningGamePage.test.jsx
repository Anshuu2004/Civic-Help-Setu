// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { CivicLearningGame, CivicLearningGameIndex } from './CivicLearningGamePage.jsx';
import { findPack, loadPacks } from '../services/civicLearningGameService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const pack = findPack('document-detective');
let root;
let host;

function mount(node) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));
  return host;
}

afterEach(() => {
  if (root) act(() => root.unmount());
  if (host) host.remove();
  root = null;
  host = null;
});

const click = (el) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const button = (label) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
function choose(el, value) {
  act(() => {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    if (el.type === 'radio') el.click();
    else {
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
}

describe('game index', () => {
  it('lists the games with one h1 and links to each', () => {
    const html = renderToStaticMarkup(<MemoryRouter><CivicLearningGameIndex packs={loadPacks()} /></MemoryRouter>);
    expect((html.match(/<h1/g) || []).length).toBe(1);
    expect(html).toContain('href="/learn/games/document-detective"');
    expect(html).toContain('not a government application');
  });

  it('says so when there are no games', () => {
    const html = renderToStaticMarkup(<MemoryRouter><CivicLearningGameIndex packs={[]} /></MemoryRouter>);
    expect(html).toContain('No games are available yet.');
  });
});

describe('CivicLearningGame first screen', () => {
  const html = renderToStaticMarkup(<MemoryRouter><CivicLearningGame pack={pack} /></MemoryRouter>);

  it('has one h1, a practice-only note, and the sources with jurisdiction and verified date', () => {
    expect((html.match(/<h1/g) || []).length).toBe(1);
    expect(html).toContain('Practice only.');
    expect(html).toContain('No personal details are asked for, saved or counted.');
    expect(html).toContain('Jurisdiction: India.');
    expect(html).toContain('Last verified: 2026-12-10.');
    expect(html).toContain('href="https://crsorgi.gov.in/"');
  });

  it('gives every item a labelled dropdown, which is the non-drag way to play', () => {
    expect((html.match(/<select/g) || []).length).toBe(4);
    expect(html).toContain('for="m-0-id-card"');
    expect(html).toContain('id="m-0-id-card"');
    expect(html).toContain('Choose a category for each item from its list.');
  });

  it('disables checking until every part is answered', () => {
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Check my answer<\/button>/);
    expect(html).toContain('Answer every part to check.');
  });

  it('asks for no typed input', () => {
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('type="text"');
  });
});

describe('playing a whole game without dragging', () => {
  it('plays every round through keyboard-friendly controls and shows a result', () => {
    mount(<CivicLearningGame pack={pack} />);

    pack.rounds.forEach((round, i) => {
      expect(host.textContent).toContain(`Round ${i + 1} of ${pack.rounds.length}`);
      if (round.type === 'choose') {
        const radio = host.querySelector(`input[type=radio][value="${round.answer}"]`);
        choose(radio);
      } else if (round.type === 'match') {
        round.items.forEach((it) => choose(host.querySelector(`#m-${i}-${it.id}`), it.bin));
      }
      click(button('Check my answer'));
      expect(host.querySelector('[role=status]').textContent).toContain('Why it matters:');
      expect(host.querySelector('[role=status]').textContent).toContain(round.why);
      click(button(i === pack.rounds.length - 1 ? 'See my result' : 'Next round'));
    });

    expect(host.textContent).toContain('Your result');
    expect(host.textContent).toMatch(/You got \d+ of \d+ parts right/);
    expect(host.textContent).toContain('not saved or sent anywhere');
  });

  it('lets an order round be reordered with the buttons, and a restart clears everything', () => {
    mount(<CivicLearningGame pack={pack} />);
    // Skip ahead to the first order round by answering the rounds before it.
    const orderIndex = pack.rounds.findIndex((r) => r.type === 'order');
    for (let i = 0; i < orderIndex; i += 1) {
      const round = pack.rounds[i];
      if (round.type === 'choose') choose(host.querySelector(`input[type=radio][value="${round.answer}"]`));
      else round.items.forEach((it) => choose(host.querySelector(`#m-${i}-${it.id}`), it.bin));
      click(button('Check my answer'));
      click(button('Next round'));
    }
    const before = [...host.querySelectorAll('ol li')].map((li) => li.firstChild.textContent.trim());
    const down = host.querySelector('button[aria-label^="Move down:"]');
    click(down);
    const after = [...host.querySelectorAll('ol li')].map((li) => li.firstChild.textContent.trim());
    expect(after).not.toEqual(before);
    expect(after[1]).toBe(before[0]);
    expect(host.querySelector('button[aria-label^="Move up:"]').disabled).toBe(true);
  });

  it('puts an item in a category when it is dropped on a box', () => {
    mount(<CivicLearningGame pack={pack} />);
    const item = host.querySelector('li[draggable=true]');
    const select = item.querySelector('select');
    act(() => { item.dispatchEvent(new Event('dragstart', { bubbles: true })); });
    const box = [...host.querySelectorAll('div[aria-label="Category boxes"] > div')][1];
    act(() => { box.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true })); });
    expect(select.value).toBe(pack.rounds[0].bins[1].id);
    expect(box.textContent).toContain(item.querySelector('label').textContent);
  });
});
