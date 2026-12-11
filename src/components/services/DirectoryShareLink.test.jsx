// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import DirectoryShareLink from './DirectoryShareLink';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;

const LINK = 'https://civic.example/services?cat=Identity&sort=name-asc';

const mount = (ui) => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(ui));
};
const rerender = (ui) => act(() => root.render(ui));
const shareButton = () => [...host.querySelectorAll('button')].find((b) => b.textContent.includes('Copy Shareable Link'));
const dismissButton = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Dismiss');
const status = () => host.querySelector('[role="status"]');
const field = () => host.querySelector('input[readonly]');
const click = (el) => act(async () => { el.click(); });
const setClipboard = (value) => Object.defineProperty(navigator, 'clipboard', { value, configurable: true });

beforeEach(() => {
  setClipboard({ writeText: vi.fn().mockResolvedValue(undefined) });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setClipboard(undefined);
  vi.restoreAllMocks();
});

describe('DirectoryShareLink (#1964)', () => {
  it('shows nothing until the button is used, with an empty live region ready', () => {
    mount(<DirectoryShareLink buildLink={() => ({ url: LINK, omitted: [] })} />);
    expect(shareButton()).toBeTruthy();
    expect(status().getAttribute('aria-live')).toBe('polite');
    expect(status().textContent).toBe('');
    expect(field()).toBeNull();
  });

  it('copies the link and says so on screen, not only to screen readers', async () => {
    mount(<DirectoryShareLink buildLink={() => ({ url: LINK, omitted: [] })} />);
    await click(shareButton());
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(LINK);
    expect(status().textContent).toContain('Link copied');
    expect(status().closest('.sr-only')).toBeNull();
    expect(host.querySelector('.dir-share-panel').dataset.status).toBe('copied');
    expect(field()).toBeNull();
  });

  it('shows a selected read-only field with the link when the clipboard is blocked', async () => {
    setClipboard({ writeText: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')) });
    mount(<DirectoryShareLink buildLink={() => ({ url: LINK, omitted: [] })} />);
    await click(shareButton());
    expect(status().textContent).toContain('did not let this page copy the link');
    const input = field();
    expect(input.value).toBe(LINK);
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(LINK.length);
    expect(host.querySelector(`label[for="${input.id}"]`).textContent).toBe('Shareable directory link');
  });

  it('falls back to the field when the browser has no Clipboard API', async () => {
    setClipboard(undefined);
    mount(<DirectoryShareLink buildLink={() => ({ url: LINK, omitted: [] })} />);
    await click(shareButton());
    expect(field().value).toBe(LINK);
  });

  it('says which choices the link leaves out', async () => {
    mount(<DirectoryShareLink buildLink={() => ({ url: LINK, omitted: ['eligibility', 'search', 'unknown'] })} />);
    await click(shareButton());
    const text = status().textContent;
    expect(text).toContain('Not included in the link');
    expect(text).toContain('the eligibility text');
    expect(text).toContain('your search text');
    expect(text).not.toContain('unknown');
  });

  it('hides the result when the filters change, so an old link is never shown', async () => {
    setClipboard(undefined);
    const buildLink = () => ({ url: LINK, omitted: [] });
    mount(<DirectoryShareLink buildLink={buildLink} resetKey="cat=Identity" />);
    await click(shareButton());
    expect(field()).not.toBeNull();
    rerender(<DirectoryShareLink buildLink={buildLink} resetKey="cat=Certificates" />);
    expect(field()).toBeNull();
    expect(status().textContent).toBe('');
  });

  it('can be dismissed, returning focus to the share button', async () => {
    mount(<DirectoryShareLink buildLink={() => ({ url: LINK, omitted: [] })} />);
    await click(shareButton());
    await click(dismissButton());
    expect(status().textContent).toBe('');
    expect(dismissButton()).toBeUndefined();
    expect(document.activeElement).toBe(shareButton());
  });
});
