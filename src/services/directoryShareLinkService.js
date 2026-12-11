/**
 * Copying a service directory link (#1964, building on the shareable URL from #1944).
 *
 * The link itself is built by buildShareableDirectoryUrl in src/utils/searchParams.js, which keeps
 * only allowlisted, non-sensitive filters. This file covers the copy step and the wording the page
 * shows about what the link leaves out.
 */

/** Shown when text typed into the search or eligibility box looks like personal details. */
export const PERSONAL_DETAILS_NOTICE =
  'That looks like personal information (an ID, phone or case number, email address or password). ' +
  'The directory does not need it, so it was not added to the search or to the page address.';

/** Short reasons shown next to "Not included in the link". */
export const OMITTED_FILTER_LABELS = Object.freeze({
  search: 'your search text, because it looks like personal details',
  eligibility: 'the eligibility text, because it can describe your own situation',
});

/**
 * Tries to copy `text` with the async Clipboard API.
 * Resolves to 'copied', or to 'manual' when the API is missing or the browser refuses
 * (no permission, page not focused, insecure context). It never throws.
 */
export const copyLinkToClipboard = async (text, clipboard = globalThis.navigator?.clipboard) => {
  if (!text || !clipboard || typeof clipboard.writeText !== 'function') return 'manual';
  try {
    await clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'manual';
  }
};
