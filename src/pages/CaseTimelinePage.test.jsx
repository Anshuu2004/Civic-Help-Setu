// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import CaseTimelinePage from './CaseTimelinePage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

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
function type(el, value) {
  act(() => {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
const byLabel = (text) => [...host.querySelectorAll('label')].find((l) => l.textContent.trim().startsWith(text)).querySelector('input,select,textarea');

describe('CaseTimelinePage', () => {
  it('opens with emergency help, the no-calculation warning and nothing stored', () => {
    const html = renderToStaticMarkup(<MemoryRouter><CaseTimelinePage today="2026-12-10" /></MemoryRouter>);
    expect((html.match(/<h1/g) || []).length).toBe(1);
    expect(html).toContain('call 112');
    expect(html).toContain('does not calculate limitation periods');
    expect(html).toContain('not saved, not sent anywhere');
    expect(html).toContain('Nothing added yet.');
    expect(html).not.toContain('Needs attention now');
  });

  it('refuses an incomplete entry and says what to fix', () => {
    mount(<CaseTimelinePage today="2026-12-10" />);
    click(button('Add to timeline'));
    expect(host.querySelector('[role=alert]').textContent).toContain('Enter the date of the event as a real date.');
    expect(host.textContent).toContain('Nothing added yet.');
  });

  it('adds an event with a near court date, shows it as needing attention with the legal help line, and lets it be removed', () => {
    mount(<CaseTimelinePage today="2026-12-10" />);
    type(byLabel('Date of the event'), '2026-12-08');
    type(byLabel('Short title'), 'Order received');
    type(byLabel('Where does the due date come from?'), 'court');
    type(byLabel('Due date'), '2026-12-14');
    type(byLabel('Exactly where is it written'), 'Order, paragraph 3');
    click(button('Add to timeline'));

    expect(host.textContent).toContain('Timeline (1)');
    expect(host.querySelector('section[aria-labelledby=tl-attention]').textContent).toContain('speak to a lawyer or your District Legal Services Authority');
    expect(host.textContent).toContain('Source: Order, paragraph 3');
    click(host.querySelector('button[aria-label="Remove: Order received"]'));
    expect(host.textContent).toContain('Nothing added yet.');
  });

  it('treats a deadline marked unknown as needing attention', () => {
    mount(<CaseTimelinePage today="2026-12-10" initialEntries={[{ id: 1, kind: 'order', date: '2026-12-01', title: 'Notice', deadline: { basis: 'unknown' } }]} />);
    expect(host.querySelector('section[aria-labelledby=tl-attention]').textContent).toContain('The deadline is not known.');
  });

  it('clears everything on request', () => {
    mount(<CaseTimelinePage today="2026-12-10" initialEntries={[{ id: 1, kind: 'incident', date: '2026-12-01', title: 'Something' }]} />);
    click(button('Clear everything now'));
    expect(host.textContent).toContain('Nothing added yet.');
    expect(host.querySelector('[role=status]').textContent).toContain('cleared');
  });

  it('disables downloads while the timeline is empty and asks for a passphrase to encrypt', () => {
    mount(<CaseTimelinePage today="2026-12-10" />);
    expect(button('Download brief').disabled).toBe(true);
    expect(button('Save encrypted file').disabled).toBe(true);
    expect(host.querySelector('input[type=password]')).not.toBeNull();
  });
});
