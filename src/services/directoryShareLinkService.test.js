import { describe, it, expect, vi } from 'vitest';
import { copyLinkToClipboard, OMITTED_FILTER_LABELS } from './directoryShareLinkService';

describe('copyLinkToClipboard (#1964)', () => {
  it('copies with the Clipboard API and reports "copied"', async () => {
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
    await expect(copyLinkToClipboard('https://example.org/services?cat=Identity', clipboard)).resolves.toBe('copied');
    expect(clipboard.writeText).toHaveBeenCalledWith('https://example.org/services?cat=Identity');
  });

  it('reports "manual" when the browser refuses, without throwing', async () => {
    const clipboard = { writeText: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')) };
    await expect(copyLinkToClipboard('https://example.org/services', clipboard)).resolves.toBe('manual');
  });

  it('reports "manual" when there is no Clipboard API or nothing to copy', async () => {
    await expect(copyLinkToClipboard('https://example.org/services', undefined)).resolves.toBe('manual');
    await expect(copyLinkToClipboard('https://example.org/services', {})).resolves.toBe('manual');
    const clipboard = { writeText: vi.fn() };
    await expect(copyLinkToClipboard('', clipboard)).resolves.toBe('manual');
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it('has a reason for every choice a link can leave out', () => {
    expect(Object.keys(OMITTED_FILTER_LABELS).sort()).toEqual(['eligibility', 'search']);
  });
});
