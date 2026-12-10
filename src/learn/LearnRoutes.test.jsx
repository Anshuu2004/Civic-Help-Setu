// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import LearnRoutes, { LearnIndex } from './LearnRoutes.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
afterEach(() => {
  if (root) act(() => root.unmount());
  if (host) host.remove();
  root = null;
  host = null;
});

const routeFiles = import.meta.glob('./routes/*.js', { eager: true });
const defs = Object.values(routeFiles).flatMap((m) => m.default);

describe('route registry', () => {
  it('has unique paths, each with a loader, and none that start with a slash', () => {
    const paths = defs.map((d) => d.path);
    expect(new Set(paths).size).toBe(paths.length);
    defs.forEach((d) => {
      expect(typeof d.load).toBe('function');
      expect(d.path.startsWith('/')).toBe(false);
    });
  });

  it('lists every tool that has a title on the index page, with working links', () => {
    const html = renderToStaticMarkup(<MemoryRouter><LearnIndex items={defs.filter((d) => d.title)} /></MemoryRouter>);
    expect((html.match(/<h1/g) || []).length).toBe(1);
    defs.filter((d) => d.title).forEach((d) => expect(html).toContain(`href="/learn/${d.path}"`));
    expect(html).toContain('not government applications');
  });

  it('serves the index at /learn when mounted the way the app mounts it', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(<MemoryRouter initialEntries={['/learn']}><LearnRoutesAt /></MemoryRouter>);
    });
    expect(host.querySelector('h1').textContent).toContain('Learn about civic services and rights');
  });
});

// The app mounts LearnRoutes at /learn/*, so mount it the same way here.
import { Route, Routes } from 'react-router-dom';
function LearnRoutesAt() {
  return <Routes><Route path="/learn/*" element={<LearnRoutes />} /></Routes>;
}
