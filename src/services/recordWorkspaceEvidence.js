/**
 * Optional photo evidence for record workspaces.
 *
 * A photo (a meter reading, a notice on a board, a receipt) is checked by its
 * leading bytes, stripped of hidden details (EXIF including GPS location,
 * XMP, IPTC, comments and thumbnails) with the shared safe-upload helpers,
 * and given a SHA-256 checksum. The cleaned copy stays in the page's memory
 * only: it is never put in storage and never sent anywhere. The export lists
 * the name, size, checksum and what was removed, never the file itself.
 *
 * PDFs are refused on purpose: they can carry hidden details that this page
 * cannot remove reliably.
 */
import {
  AttachmentError,
  sanitizeFileName,
  sha256Hex,
  sniffType,
  stripJpegMetadata,
  stripPngMetadata,
  stripWebpMetadata,
} from './attachmentSafeUploadService.js';

export const EVIDENCE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_EVIDENCE_BYTES = 15 * 1024 * 1024;
export const MAX_EVIDENCE_FILES = 20;

const REMOVED_LABEL = {
  exif: 'camera details (EXIF)',
  gps: 'GPS location',
  xmp: 'XMP details',
  iptc: 'IPTC details',
  comment: 'comments',
  thumbnail: 'embedded thumbnail',
  app: 'other hidden blocks',
  app0: 'other hidden blocks',
  text: 'text notes',
  timestamp: 'time stamp',
  trailing_data: 'data hidden after the image',
};

export class EvidenceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'EvidenceError';
    this.code = code;
  }
}

function toBytes(input) {
  // Typed arrays from another realm (an iframe, a worker, a test DOM) fail instanceof, so check the tag.
  const tag = Object.prototype.toString.call(input);
  if (tag === '[object Uint8Array]') return input instanceof Uint8Array ? input : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (tag === '[object ArrayBuffer]') return new Uint8Array(input);
  throw new EvidenceError('read_failed', 'The file could not be read. Try choosing it again.');
}

/**
 * Clean one photo. `input` is the file's bytes, `name` the file name.
 * Resolves to { name, type, size, sha256, removed, bytes }.
 * Rejects with an EvidenceError whose message can be shown as it is.
 */
export async function prepareEvidence(input, name, { count = 0 } = {}) {
  if (count >= MAX_EVIDENCE_FILES) {
    throw new EvidenceError('too_many', `A workspace keeps at most ${MAX_EVIDENCE_FILES} photos. Remove one first.`);
  }
  const bytes = toBytes(input);
  if (bytes.length === 0) throw new EvidenceError('empty', 'The file is empty. Choose another photo.');
  if (bytes.length > MAX_EVIDENCE_BYTES) {
    throw new EvidenceError('too_large', 'The photo is larger than 15 MB. Take it again at a lower resolution.');
  }
  const type = sniffType(bytes);
  if (type === 'application/pdf') {
    throw new EvidenceError('pdf', 'PDFs cannot be added here, because they can carry hidden details this page cannot remove. Keep the PDF in your own files and list it in the checklist instead.');
  }
  if (!EVIDENCE_TYPES.includes(type)) {
    throw new EvidenceError('unsupported', 'Only JPEG, PNG or WebP photos can be added. The file was not added.');
  }
  let result;
  try {
    if (type === 'image/jpeg') result = stripJpegMetadata(bytes);
    else if (type === 'image/png') result = stripPngMetadata(bytes);
    else result = stripWebpMetadata(bytes);
  } catch (e) {
    if (e instanceof AttachmentError) {
      throw new EvidenceError('corrupt', 'The photo is damaged or incomplete, so it was not added. Take it again or choose another copy.');
    }
    throw e;
  }
  const removed = new Set(result.removed || []);
  const cleaned = result.bytes;
  return {
    name: sanitizeFileName(name, type),
    type,
    size: cleaned.length,
    sha256: await sha256Hex(cleaned),
    removed: [...new Set([...removed].map((r) => REMOVED_LABEL[r] || r))],
    bytes: cleaned,
  };
}
