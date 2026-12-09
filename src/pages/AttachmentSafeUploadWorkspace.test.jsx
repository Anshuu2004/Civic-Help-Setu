// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import AttachmentSafeUploadWorkspace from './AttachmentSafeUploadWorkspace.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const enc = (s) => Uint8Array.from(Array.from(s, (c) => c.charCodeAt(0) & 0xff));
const cat = (...p) => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of p) {
    out.set(x, o);
    o += x.length;
  }
  return out;
};
const seg = (m, payload) => cat(Uint8Array.from([0xff, m, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]), payload);
const jpeg = (n = 30) =>
  cat(
    Uint8Array.from([0xff, 0xd8]),
    seg(0xe1, enc('Exif\0\0MM\0*\0\0\0\b\0\0\0\0\0\0')),
    seg(0xfe, enc('synthetic note')),
    seg(0xc0, Uint8Array.from([8, 0, 8, 0, 8, 1, 1, 0x11, 0])),
    seg(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0])),
    new Uint8Array(n).fill(0x11),
    Uint8Array.from([0xff, 0xd9])
  );
const pdfWithXmp = () => enc('%PDF-1.4\n1 0 obj\n<< /Type /Metadata >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const fileOf = (name, type, bytes) => ({ name, type, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });

let root;
let host;
async function mount(props = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<AttachmentSafeUploadWorkspace now={() => new Date('2026-12-09T10:00:00.000Z')} {...props} />);
  });
}
async function pick(files) {
  const input = host.querySelector('#att-file');
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
  });
}
const setValue = async (el, value) => {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const click = async (el) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const byText = (sel, text) => Array.from(host.querySelectorAll(sel)).find((e) => e.textContent.includes(text));

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
  root = null;
});

describe('AttachmentSafeUploadWorkspace (#2845)', () => {
  it('renders the heading, labelled file input, limits and the empty state on the server', () => {
    const html = renderToString(<AttachmentSafeUploadWorkspace />).replace(/<!-- -->/g, '');
    expect(html).toContain('Complaint attachments');
    expect(html).toContain('for="att-file"');
    expect(html).toContain('Up to 5 files');
    expect(html).toContain('No files attached yet');
    expect(html).toContain('Only an administrator can change limits');
  });

  it('adds a photo, shows removed metadata and the manifest, and removes it again', async () => {
    await mount();
    await pick([fileOf('IMG_1.jpg', 'image/jpeg', jpeg())]);
    expect(host.textContent).toContain('IMG_1.jpg is ready.');
    expect(host.textContent).toContain('Attached (1 of 5');
    expect(host.textContent).toContain('Removed: camera and time details, embedded comments.');
    expect(host.querySelector('details pre').textContent).toContain('"displayName": "IMG_1.jpg"');
    await click(host.querySelector('button[aria-label="Remove IMG_1.jpg"]'));
    expect(host.textContent).toContain('Attached (0 of 5');
    expect(host.textContent).toContain('Attachment removed.');
  });

  it('shows a clear error for a renamed executable and lets the user dismiss it', async () => {
    await mount();
    await pick([fileOf('holiday.jpg', 'image/jpeg', enc('MZ\x90\0 not an image'))]);
    const alert = host.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('holiday.jpg');
    expect(alert.textContent).toContain('This file type is not accepted.');
    expect(alert.textContent).toContain('Use a JPEG, PNG or WebP photo, or a PDF.');
    expect(byText('button', 'Try again')).toBeUndefined();
    await click(byText('button', 'Dismiss'));
    expect(host.querySelector('[role="alert"]')).toBe(null);
  });

  it('rejects a duplicate and offers retry for a read failure that then succeeds', async () => {
    await mount();
    await pick([fileOf('a.jpg', 'image/jpeg', jpeg())]);
    await pick([fileOf('b.jpg', 'image/jpeg', jpeg())]);
    expect(host.querySelector('[role="alert"]').textContent).toContain('This file is already attached.');
    let calls = 0;
    const flaky = { name: 'c.jpg', type: 'image/jpeg', arrayBuffer: async () => { calls += 1; if (calls === 1) throw new Error('disk'); const b = jpeg(77); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } };
    await pick([flaky]);
    const retry = byText('button', 'Try again');
    expect(retry).toBeTruthy();
    await act(async () => { retry.dispatchEvent(new MouseEvent('click', { bubbles: true })); await new Promise((r) => setTimeout(r, 30)); });
    expect(host.textContent).toContain('c.jpg is ready.');
    expect(host.textContent).toContain('Attached (2 of 5');
  });

  it('blocks a citizen from changing limits, lets an administrator do it and records history', async () => {
    await mount();
    expect(host.querySelector('#att-max-files').disabled).toBe(true);
    expect(host.querySelector('button[type="submit"]').disabled).toBe(true);
    await setValue(host.querySelector('#att-role'), 'admin');
    expect(host.querySelector('#att-max-files').disabled).toBe(false);
    await setValue(host.querySelector('#att-max-files'), '99');
    await setValue(host.querySelector('#att-reason'), 'Try too many');
    await act(async () => { host.querySelector('form[aria-label="Change limits"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(host.querySelector('[role="alert"]').textContent).toContain('maxFiles');
    await setValue(host.querySelector('#att-max-files'), '3');
    await setValue(host.querySelector('#att-reason'), 'Department circular');
    await act(async () => { host.querySelector('form[aria-label="Change limits"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(host.textContent).toContain('Up to 3 files');
    expect(host.textContent).toContain('v2, 2026-12-09, demo-admin: Department circular');
    expect(host.textContent).toContain('maxFiles: 5 to 3');
  });

  it('queues a pdf with leftover metadata for a moderator and records the decision', async () => {
    await mount({ initialRole: 'moderator' });
    await pick([fileOf('letter.pdf', 'application/pdf', pdfWithXmp())]);
    expect(host.textContent).toContain('Needs moderator review (1)');
    expect(host.textContent).toContain('embedded metadata packet');
    await setValue(host.querySelector('input[id^="rev-"]'), 'Checked by hand');
    await click(byText('button', 'Approve'));
    expect(host.textContent).toContain('Review saved: approved.');
    expect(host.textContent).toContain('Needs moderator review (0)');
  });

  it('shows a permission error when a citizen tries to review', async () => {
    await mount({ initialRole: 'citizen' });
    await pick([fileOf('letter.pdf', 'application/pdf', pdfWithXmp())]);
    expect(host.querySelector('input[id^="rev-"]').disabled).toBe(true);
    expect(byText('button', 'Approve').disabled).toBe(true);
  });

  it('compresses with an injected encoder and shows the smaller size', async () => {
    const encoder = async () => ({ bytes: Uint8Array.from([0xff, 0xd8, 0xff, 1, 2, 3]), width: 10, height: 10 });
    await mount({ encoder });
    // exceed the 1.5 MB compression target with a synthetic body
    await pick([fileOf('big.jpg', 'image/jpeg', jpeg(1.6 * 1024 * 1024))]);
    expect(host.textContent).toContain('(compressed)');
    expect(host.textContent).toContain('big.jpg is ready.');
  });
});
