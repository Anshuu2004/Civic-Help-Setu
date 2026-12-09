/**
 * Complaint attachment compression and safe upload validation (#2845).
 *
 * Runs in the citizen's browser (or in Node for tests) on raw bytes. For every
 * file it:
 *   1. checks size and the real file type from the leading bytes, not the
 *      file name or the declared MIME type;
 *   2. removes metadata that is not needed for a complaint: EXIF (camera,
 *      GPS location, time), XMP, IPTC, text comments, thumbnails and bytes
 *      appended after the end of the image;
 *   3. optionally shrinks large images through an injected encoder (the
 *      browser canvas encoder lives in attachmentCanvasEncoder.js);
 *   4. validates PDFs (header, end marker, encryption, active content) and
 *      blanks the document information fields in place;
 *   5. hashes the result so an identical file is not added twice;
 *   6. reports clear errors with a plain next step before anything is sent.
 *
 * Limits that are not done here, and are listed in the doc: PDF recompression
 * (no PDF library is bundled), removal of XMP packets inside PDFs, and any
 * server-side re-check. Everything is advisory input for the complaint form.
 *
 * No network, no storage, no personal data is read beyond the file bytes.
 */

export const ATTACHMENT_SCHEMA = 'complaint-attachment/1';
export const POLICY_SCHEMA = 'attachment-upload-policy/1';

const MB = 1024 * 1024;

export const SUPPORTED_TYPES = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

/** Values an administrator can never exceed. */
export const HARD_LIMITS = Object.freeze({
  maxInputBytes: 50 * MB,
  maxOutputBytes: 10 * MB,
  maxFiles: 10,
  maxTotalBytes: 30 * MB,
  maxImageEdgePx: 4096,
  minImageEdgePx: 640,
});

export const DEFAULT_POLICY = Object.freeze({
  schema: POLICY_SCHEMA,
  allowedTypes: SUPPORTED_TYPES,
  maxInputBytes: 25 * MB,
  maxOutputBytes: 5 * MB,
  maxFiles: 5,
  maxTotalBytes: 15 * MB,
  maxImageEdgePx: 2048,
  targetImageBytes: Math.floor(1.5 * MB),
  officialSource: 'Synthetic example policy. Replace with the department attachment standard before use.',
  lastVerifiedAt: '2026-12-01T00:00:00.000Z',
});

export class AttachmentError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'AttachmentError';
    this.code = code;
    this.retryable = Boolean(extra.retryable);
    this.fix = extra.fix || '';
  }
}

const MESSAGES = {
  empty_file: ['The file is empty.', 'Choose a different file.', false],
  file_too_large: ['The file is larger than the upload limit.', 'Choose a smaller file or take the photo again at a lower resolution.', false],
  unsupported_type: ['This file type is not accepted.', 'Use a JPEG, PNG or WebP photo, or a PDF.', false],
  type_mismatch: ['The file contents do not match its name or type.', 'Re-save the file in its real format and try again.', false],
  corrupt_image: ['The image file is damaged or incomplete.', 'Take the photo again or choose another copy.', false],
  corrupt_pdf: ['The PDF is damaged or incomplete.', 'Export the PDF again and try again.', false],
  pdf_encrypted: ['The PDF is password protected, so it cannot be checked.', 'Remove the password and add the file again.', false],
  pdf_active_content: ['The PDF contains scripts, launch actions or embedded files.', 'Print the document to a new PDF without attachments and add that file.', false],
  still_too_large: ['The file is still too large after compression.', 'Choose a smaller photo or split a long PDF.', false],
  too_many_files: ['The attachment limit for this complaint is reached.', 'Remove a file before adding another.', false],
  total_too_large: ['Adding this file would exceed the total size limit.', 'Remove a file or choose a smaller one.', false],
  duplicate: ['This file is already attached.', 'Nothing to do. It will be sent once.', false],
  read_failed: ['The file could not be read.', 'Try again. If it keeps failing, choose the file again.', true],
  encode_failed: ['The photo could not be compressed on this device.', 'Try again, or attach a smaller photo.', true],
  forbidden: ['You do not have permission for this action.', 'Ask an administrator.', false],
  invalid_input: ['The request is not valid.', 'Check the values and try again.', false],
};

function fail(code, detail = '') {
  const [msg, fix, retryable] = MESSAGES[code] || [code, '', false];
  return new AttachmentError(code, detail ? `${msg} ${detail}` : msg, { fix, retryable });
}

// ---------------------------------------------------------------------------
// Small byte helpers
// ---------------------------------------------------------------------------

function toUint8(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw fail('invalid_input', 'Expected file bytes.');
}

function concat(parts) {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function ascii(bytes, start, end) {
  let s = '';
  for (let i = start; i < end && i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return s;
}

function startsWith(bytes, text, at = 0) {
  if (bytes.length < at + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[at + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

let crcTable = null;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function u32be(b, o) {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function u32le(b, o) {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

// ---------------------------------------------------------------------------
// File type detection (leading bytes only)
// ---------------------------------------------------------------------------

export function sniffType(input) {
  const b = toUint8(input);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && startsWith(b, 'PNG\r\n\x1a\n', 1)) return 'image/png';
  if (b.length >= 12 && startsWith(b, 'RIFF') && startsWith(b, 'WEBP', 8)) return 'image/webp';
  if (startsWith(b, '%PDF-')) return 'application/pdf';
  return null;
}

const EXTENSIONS = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
};

/** Keep a safe display name: no path, no control characters, no markup. */
export function sanitizeFileName(name, mime) {
  let base = String(name || 'attachment').split(/[\\/]/).pop();
  const dot = base.lastIndexOf('.');
  let stem = dot > 0 ? base.slice(0, dot) : base;
  stem = stem.normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._-]+/, '').slice(0, 60);
  if (!stem) stem = 'attachment';
  base = `${stem}.${(EXTENSIONS[mime] || ['bin'])[0]}`;
  return base;
}

function extensionOf(name) {
  const base = String(name || '').split(/[\\/]/).pop();
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

// ---------------------------------------------------------------------------
// JPEG
// ---------------------------------------------------------------------------

function readExifFacts(seg) {
  // seg is the whole APP1 segment including marker and length.
  const facts = { orientation: 1, hasGps: false };
  const t = 4 + 6; // marker(2) + length(2) + "Exif\0\0"
  if (seg.length < t + 8) return facts;
  const le = seg[t] === 0x49 && seg[t + 1] === 0x49;
  const be = seg[t] === 0x4d && seg[t + 1] === 0x4d;
  if (!le && !be) return facts;
  const u16 = (o) => (le ? seg[o] | (seg[o + 1] << 8) : (seg[o] << 8) | seg[o + 1]);
  const u32 = (o) =>
    le
      ? (seg[o] | (seg[o + 1] << 8) | (seg[o + 2] << 16) | (seg[o + 3] << 24)) >>> 0
      : ((seg[o] << 24) | (seg[o + 1] << 16) | (seg[o + 2] << 8) | seg[o + 3]) >>> 0;
  if (u16(t + 2) !== 42) return facts;
  const ifd = t + u32(t + 4);
  if (ifd + 2 > seg.length) return facts;
  const count = Math.min(u16(ifd), 256);
  for (let i = 0; i < count; i += 1) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > seg.length) break;
    const tag = u16(e);
    if (tag === 0x0112 && u16(e + 2) === 3) {
      const o = u16(e + 8);
      if (o >= 1 && o <= 8) facts.orientation = o;
    } else if (tag === 0x8825) {
      facts.hasGps = true;
    }
  }
  return facts;
}

function orientationSegment(orientation) {
  // Minimal EXIF block that carries only the orientation tag.
  return Uint8Array.from([
    0xff, 0xe1, 0x00, 0x22,
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
    0x00, 0x01,
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ]);
}

export function stripJpegMetadata(input) {
  const b = toUint8(input);
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw fail('corrupt_image');
  const parts = [b.subarray(0, 2)];
  const removed = [];
  let orientation = 1;
  let hasGps = false;
  let hasFrame = false;
  let hasScan = false;
  let trailingBytes = 0;
  let jfifIndex = -1;
  let i = 2;
  let ended = false;
  const n = b.length;

  while (i < n) {
    if (b[i] !== 0xff) throw fail('corrupt_image');
    while (i + 1 < n && b[i + 1] === 0xff) i += 1;
    if (i + 1 >= n) break;
    const marker = b[i + 1];
    if (marker === 0xd9) {
      parts.push(b.subarray(i, i + 2));
      trailingBytes = n - (i + 2);
      ended = true;
      break;
    }
    if (marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > n) throw fail('corrupt_image');
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > n) throw fail('corrupt_image');
    const seg = b.subarray(i, i + 2 + len);
    const payload = seg.subarray(4);

    if (marker === 0xda) {
      hasScan = true;
      let j = i + 2 + len;
      while (j < n) {
        if (b[j] === 0xff) {
          const nx = b[j + 1];
          if (nx === 0x00 || (nx >= 0xd0 && nx <= 0xd7)) j += 2;
          else if (nx === 0xff) j += 1;
          else break;
        } else {
          j += 1;
        }
      }
      parts.push(b.subarray(i, j));
      i = j;
      continue;
    }

    if ((marker >= 0xc0 && marker <= 0xcf) && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      hasFrame = true;
    }

    if (marker === 0xe0) {
      if (startsWith(payload, 'JFIF\0') && payload.length >= 14) {
        const jfif = new Uint8Array(18);
        jfif.set([0xff, 0xe0, 0x00, 0x10], 0);
        jfif.set(payload.subarray(0, 12), 4);
        // zero the embedded thumbnail size
        jfif[16] = 0;
        jfif[17] = 0;
        if (payload[12] || payload[13]) removed.push('thumbnail');
        jfifIndex = parts.length;
        parts.push(jfif);
      } else {
        removed.push('app0');
      }
    } else if (marker === 0xe2 && startsWith(payload, 'ICC_PROFILE\0')) {
      parts.push(seg);
    } else if (marker === 0xee && startsWith(payload, 'Adobe')) {
      parts.push(seg);
    } else if (marker >= 0xe0 && marker <= 0xef) {
      if (marker === 0xe1 && startsWith(payload, 'Exif\0\0')) {
        const facts = readExifFacts(seg);
        orientation = facts.orientation;
        hasGps = hasGps || facts.hasGps;
        removed.push('exif');
        if (facts.hasGps) removed.push('gps');
      } else if (marker === 0xe1 && startsWith(payload, 'http://ns.adobe.com/xap')) {
        removed.push('xmp');
      } else if (marker === 0xed) {
        removed.push('iptc');
      } else {
        removed.push('app');
      }
    } else if (marker === 0xfe) {
      removed.push('comment');
    } else {
      parts.push(seg);
    }
    i += 2 + len;
  }

  if (!ended || !hasFrame || !hasScan) throw fail('corrupt_image');
  if (trailingBytes > 0) removed.push('trailing_data');

  if (orientation > 1) {
    parts.splice(jfifIndex >= 0 ? jfifIndex + 1 : 1, 0, orientationSegment(orientation));
  }
  return {
    bytes: concat(parts),
    removed: [...new Set(removed)],
    hadGps: hasGps,
    orientationKept: orientation > 1 ? orientation : null,
    trailingBytes,
  };
}

// ---------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------

const PNG_KEEP = new Set([
  'IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT',
  'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT',
]);

export function stripPngMetadata(input) {
  const b = toUint8(input);
  if (b.length < 33 || b[0] !== 0x89 || !startsWith(b, 'PNG\r\n\x1a\n', 1)) throw fail('corrupt_image');
  const parts = [b.subarray(0, 8)];
  const removed = [];
  let i = 8;
  let first = true;
  let sawIdat = false;
  let ended = false;
  let trailingBytes = 0;
  while (i + 12 <= b.length) {
    const len = u32be(b, i);
    if (len > 0x7fffffff || i + 12 + len > b.length) throw fail('corrupt_image');
    const type = ascii(b, i + 4, i + 8);
    const chunk = b.subarray(i, i + 12 + len);
    const expected = u32be(b, i + 8 + len);
    if (crc32(b.subarray(i + 4, i + 8 + len)) !== expected) throw fail('corrupt_image');
    if (first) {
      if (type !== 'IHDR' || len !== 13) throw fail('corrupt_image');
      first = false;
    }
    if (PNG_KEEP.has(type)) {
      if (type === 'IDAT') sawIdat = true;
      parts.push(chunk);
    } else if (type.charCodeAt(0) >= 0x41 && type.charCodeAt(0) <= 0x5a) {
      throw fail('corrupt_image', 'It uses a PNG feature that is not supported.');
    } else if (type === 'eXIf') {
      removed.push('exif');
    } else if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      removed.push('text');
    } else if (type === 'tIME') {
      removed.push('timestamp');
    } else {
      removed.push('app');
    }
    i += 12 + len;
    if (type === 'IEND') {
      ended = true;
      trailingBytes = b.length - i;
      break;
    }
  }
  if (!ended || !sawIdat) throw fail('corrupt_image');
  if (trailingBytes > 0) removed.push('trailing_data');
  return { bytes: concat(parts), removed: [...new Set(removed)], hadGps: removed.includes('exif') ? null : false, orientationKept: null, trailingBytes };
}

// ---------------------------------------------------------------------------
// WebP
// ---------------------------------------------------------------------------

export function stripWebpMetadata(input) {
  const b = toUint8(input);
  if (b.length < 20 || !startsWith(b, 'RIFF') || !startsWith(b, 'WEBP', 8)) throw fail('corrupt_image');
  const riffSize = u32le(b, 4);
  const end = riffSize + 8;
  if (riffSize < 12 || end > b.length) throw fail('corrupt_image');
  const trailingBytes = b.length - end;
  const parts = [];
  const removed = [];
  let vp8xIndex = -1;
  let i = 12;
  let sawImage = false;
  while (i < end) {
    if (i + 8 > end) throw fail('corrupt_image');
    const type = ascii(b, i, i + 4);
    const size = u32le(b, i + 4);
    const total = 8 + size + (size & 1);
    if (i + 8 + size > end) throw fail('corrupt_image');
    const chunk = b.subarray(i, Math.min(i + total, end));
    if (type === 'EXIF') removed.push('exif');
    else if (type === 'XMP ') removed.push('xmp');
    else {
      if (type === 'VP8 ' || type === 'VP8L' || type === 'ANMF') sawImage = true;
      if (type === 'VP8X') vp8xIndex = parts.length;
      parts.push(chunk);
    }
    i += total;
  }
  if (!sawImage) throw fail('corrupt_image');
  if (vp8xIndex >= 0 && removed.length) {
    const copy = Uint8Array.from(parts[vp8xIndex]);
    if (copy.length > 8) copy[8] &= ~(0x08 | 0x04);
    parts[vp8xIndex] = copy;
  }
  const body = concat(parts);
  const head = new Uint8Array(12);
  head.set([0x52, 0x49, 0x46, 0x46], 0);
  const size = body.length + 4;
  head[4] = size & 0xff;
  head[5] = (size >>> 8) & 0xff;
  head[6] = (size >>> 16) & 0xff;
  head[7] = (size >>> 24) & 0xff;
  head.set([0x57, 0x45, 0x42, 0x50], 8);
  if (trailingBytes > 0) removed.push('trailing_data');
  return { bytes: concat([head, body]), removed: [...new Set(removed)], hadGps: removed.includes('exif') ? null : false, orientationKept: null, trailingBytes };
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

const PDF_ACTIVE_KEYS = ['JavaScript', 'JS', 'Launch', 'EmbeddedFile', 'EmbeddedFiles', 'OpenAction', 'AA', 'RichMedia', 'SubmitForm', 'ImportData', 'GoToE', 'XFA'];
const INFO_KEYS = ['Author', 'Creator', 'Producer', 'Title', 'Subject', 'Keywords', 'Company', 'LastModifiedBy'];

function decodeNameEscapes(text) {
  return text.replace(/\/[^\s/[\]<>()%]*/g, (m) => m.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
}

function blankValue(raw) {
  if (raw.startsWith('(')) return `(${' '.repeat(raw.length - 2)})`;
  return `<${raw.slice(1, -1).replace(/[0-9A-Fa-f]/g, '0')}>`;
}

export function inspectPdf(input) {
  const b = toUint8(input);
  if (!startsWith(b, '%PDF-')) throw fail('corrupt_pdf');
  const tail = ascii(b, Math.max(0, b.length - 1100), b.length);
  if (!tail.includes('%%EOF')) throw fail('corrupt_pdf', 'The end of the file is missing.');
  // Latin-1 view keeps byte offsets identical to string offsets.
  const text = ascii(b, 0, b.length);
  const scan = decodeNameEscapes(text);
  if (/\/Encrypt\b/.test(scan)) throw fail('pdf_encrypted');
  const active = [];
  for (const key of PDF_ACTIVE_KEYS) {
    if (new RegExp(`/${key}(?![A-Za-z0-9])`).test(scan)) active.push(key);
  }
  if (active.length) throw fail('pdf_active_content', `Found: ${active.join(', ')}.`);

  const removed = [];
  const warnings = [];
  const out = Uint8Array.from(b);
  const infoRefs = [...text.matchAll(/\/Info\s+(\d+)\s+(\d+)\s+R/g)];
  let scrubbed = 0;
  for (const ref of infoRefs) {
    const objRe = new RegExp(`(^|[\\s>])${ref[1]}\\s+${ref[2]}\\s+obj\\b`, 'g');
    let m;
    while ((m = objRe.exec(text)) !== null) {
      const start = m.index + m[1].length;
      const stop = text.indexOf('endobj', start);
      if (stop < 0) continue;
      const slice = text.slice(start, stop);
      const valueRe = new RegExp(`/(${INFO_KEYS.join('|')})\\s*(\\((?:\\\\.|[^\\\\)])*\\)|<[0-9A-Fa-f\\s]*>)`, 'g');
      let v;
      while ((v = valueRe.exec(slice)) !== null) {
        const raw = v[2];
        const valueStart = start + v.index + v[0].length - raw.length;
        const blank = blankValue(raw);
        for (let k = 0; k < blank.length; k += 1) out[valueStart + k] = blank.charCodeAt(k);
        scrubbed += 1;
      }
    }
  }
  if (scrubbed) removed.push('document_info');
  else if (infoRefs.length) warnings.push('pdf_info_not_found');
  if (/<x:xmpmeta|\/Type\s*\/Metadata/.test(text)) warnings.push('pdf_xmp_remains');
  return { bytes: out, removed, warnings, trailingBytes: 0, hadGps: false, orientationKept: null };
}

// ---------------------------------------------------------------------------
// Hashing
// ---------------------------------------------------------------------------

export async function sha256Hex(input) {
  const b = toUint8(input);
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) throw fail('read_failed', 'Secure hashing is not available in this browser.');
  const digest = new Uint8Array(await subtle.digest('SHA-256', b));
  return Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// Policy checks
// ---------------------------------------------------------------------------

export function validatePolicy(policy) {
  const p = policy || {};
  const problems = [];
  const int = (key, min, max) => {
    if (!Number.isInteger(p[key]) || p[key] < min || p[key] > max) problems.push(`${key} must be a whole number from ${min} to ${max}`);
  };
  int('maxInputBytes', 1024, HARD_LIMITS.maxInputBytes);
  int('maxOutputBytes', 1024, HARD_LIMITS.maxOutputBytes);
  int('maxFiles', 1, HARD_LIMITS.maxFiles);
  int('maxTotalBytes', 1024, HARD_LIMITS.maxTotalBytes);
  int('maxImageEdgePx', HARD_LIMITS.minImageEdgePx, HARD_LIMITS.maxImageEdgePx);
  int('targetImageBytes', 1024, HARD_LIMITS.maxOutputBytes);
  if (!Array.isArray(p.allowedTypes) || p.allowedTypes.length === 0 || p.allowedTypes.some((t) => !SUPPORTED_TYPES.includes(t))) {
    problems.push(`allowedTypes must be a non-empty subset of ${SUPPORTED_TYPES.join(', ')}`);
  }
  if (Number.isInteger(p.maxOutputBytes) && Number.isInteger(p.maxInputBytes) && p.maxOutputBytes > p.maxInputBytes) {
    problems.push('maxOutputBytes cannot exceed maxInputBytes');
  }
  if (Number.isInteger(p.maxOutputBytes) && Number.isInteger(p.maxTotalBytes) && p.maxOutputBytes > p.maxTotalBytes) {
    problems.push('maxOutputBytes cannot exceed maxTotalBytes');
  }
  if (Number.isInteger(p.targetImageBytes) && Number.isInteger(p.maxOutputBytes) && p.targetImageBytes > p.maxOutputBytes) {
    problems.push('targetImageBytes cannot exceed maxOutputBytes');
  }
  if (typeof p.officialSource !== 'string' || p.officialSource.trim().length < 5 || p.officialSource.length > 300) {
    problems.push('officialSource must name the document the limits come from (5 to 300 characters)');
  }
  if (typeof p.lastVerifiedAt !== 'string' || Number.isNaN(Date.parse(p.lastVerifiedAt))) {
    problems.push('lastVerifiedAt must be an ISO date');
  }
  return { ok: problems.length === 0, problems };
}

// ---------------------------------------------------------------------------
// Prepare one attachment
// ---------------------------------------------------------------------------

function errorResult(err, name) {
  const e = err instanceof AttachmentError ? err : fail('read_failed');
  return { ok: false, error: { code: e.code, message: e.message, fix: e.fix, retryable: e.retryable, fileName: name } };
}

function stripByType(mime, bytes) {
  if (mime === 'image/jpeg') return stripJpegMetadata(bytes);
  if (mime === 'image/png') return stripPngMetadata(bytes);
  if (mime === 'image/webp') return stripWebpMetadata(bytes);
  return inspectPdf(bytes);
}

const QUALITY_STEPS = [0.82, 0.72, 0.62, 0.5, 0.4];

async function maybeCompress(mime, stripped, policy, encoder) {
  const info = { applied: false, reason: 'not_needed', before: stripped.length, after: stripped.length };
  if (mime === 'application/pdf') {
    info.reason = 'pdf_not_recompressed';
    return { bytes: stripped, mime, info };
  }
  if (stripped.length <= policy.targetImageBytes) return { bytes: stripped, mime, info };
  if (typeof encoder !== 'function') {
    info.reason = 'no_encoder';
    return { bytes: stripped, mime, info };
  }
  const outMime = mime === 'image/png' ? 'image/jpeg' : mime;
  let best = null;
  for (const quality of QUALITY_STEPS) {
    let res;
    try {
      res = await encoder(stripped, outMime, { maxEdge: policy.maxImageEdgePx, quality });
    } catch {
      throw fail('encode_failed');
    }
    if (!res || !res.bytes || sniffType(res.bytes) !== outMime) throw fail('encode_failed');
    const bytes = toUint8(res.bytes);
    if (!best || bytes.length < best.bytes.length) best = { bytes, width: res.width, height: res.height, quality };
    if (bytes.length <= policy.targetImageBytes) break;
  }
  if (best.bytes.length >= stripped.length) {
    info.reason = 'no_gain';
    return { bytes: stripped, mime, info };
  }
  return {
    bytes: best.bytes,
    mime: outMime,
    info: {
      applied: true,
      reason: outMime !== mime ? 'converted_to_jpeg' : 'recompressed',
      before: stripped.length,
      after: best.bytes.length,
      quality: best.quality,
      width: best.width || null,
      height: best.height || null,
    },
  };
}

/**
 * @param {{name:string,type?:string,bytes:Uint8Array|ArrayBuffer}} file
 * @param {object} [policy]
 * @param {{encoder?:Function, now?:()=>Date}} [deps]
 * @returns {Promise<{ok:true,attachment:object}|{ok:false,error:object}>}
 */
export async function prepareAttachment(file, policy = DEFAULT_POLICY, deps = {}) {
  const name = String(file && file.name ? file.name : 'attachment');
  try {
    const check = validatePolicy(policy);
    if (!check.ok) throw fail('invalid_input', check.problems[0]);
    const bytes = toUint8(file && file.bytes);
    if (bytes.length === 0) throw fail('empty_file');
    if (bytes.length > policy.maxInputBytes) throw fail('file_too_large', `The limit is ${formatBytes(policy.maxInputBytes)}.`);
    const real = sniffType(bytes);
    if (!real) throw fail('unsupported_type');
    if (!policy.allowedTypes.includes(real)) throw fail('unsupported_type');
    const declared = file.type ? String(file.type).toLowerCase() : '';
    const ext = extensionOf(name);
    if ((declared && declared !== real && !(declared === 'image/jpg' && real === 'image/jpeg')) || (ext && !EXTENSIONS[real].includes(ext))) {
      throw fail('type_mismatch');
    }

    const stripped = stripByType(real, bytes);
    const compressed = await maybeCompress(real, stripped.bytes, policy, deps.encoder);
    const finalBytes = compressed.bytes;
    if (finalBytes.length > policy.maxOutputBytes) throw fail('still_too_large', `The limit is ${formatBytes(policy.maxOutputBytes)}.`);

    const warnings = [...(stripped.warnings || [])];
    if (compressed.info.reason === 'no_encoder') warnings.push('image_not_compressed');
    const hash = await sha256Hex(finalBytes);
    const now = (deps.now ? deps.now() : new Date()).toISOString();
    const removed = compressed.info.applied ? [...new Set([...stripped.removed, 'all_embedded_metadata'])] : stripped.removed;
    return {
      ok: true,
      attachment: {
        schema: ATTACHMENT_SCHEMA,
        id: `att_${hash.slice(0, 12)}`,
        displayName: sanitizeFileName(name, compressed.mime),
        mime: compressed.mime,
        originalBytes: bytes.length,
        finalBytes: finalBytes.length,
        sha256: hash,
        metadata: {
          removed,
          gpsFound: stripped.hadGps,
          orientationKept: compressed.info.applied ? null : stripped.orientationKept,
          trailingBytesRemoved: stripped.trailingBytes || 0,
        },
        compression: compressed.info,
        warnings,
        reviewRequired: warnings.some((w) => w.startsWith('pdf_')),
        status: 'ready',
        preparedAt: now,
        bytes: finalBytes,
      },
    };
  } catch (err) {
    return errorResult(err, name);
  }
}

export function formatBytes(n) {
  if (n >= MB) return `${(n / MB).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

export const WARNING_TEXT = {
  image_not_compressed: 'This photo is large and could not be shrunk on this device. It is still within the limit.',
  pdf_xmp_remains: 'This PDF has an embedded metadata packet that cannot be removed here. A moderator will check it before it is shared.',
  pdf_info_not_found: 'The PDF document information could not be located to clear. A moderator will check it before it is shared.',
};

export const REMOVED_TEXT = {
  exif: 'camera and time details',
  gps: 'GPS location',
  xmp: 'editing metadata',
  iptc: 'caption and author details',
  comment: 'embedded comments',
  thumbnail: 'embedded thumbnail',
  text: 'text notes',
  timestamp: 'save time',
  app: 'application data',
  app0: 'application data',
  trailing_data: 'hidden bytes after the image',
  document_info: 'PDF author, title and producer fields',
  all_embedded_metadata: 'all embedded metadata (photo was re-encoded)',
};

// ---------------------------------------------------------------------------
// Batch for one complaint form: limits, duplicates, retry
// ---------------------------------------------------------------------------

export function createAttachmentBatch({ policy: initialPolicy = DEFAULT_POLICY, encoder, now } = {}) {
  const items = [];
  let policy = initialPolicy;

  const total = () => items.reduce((s, a) => s + a.finalBytes, 0);

  return {
    /** New limits apply to files added from now on; files already prepared are kept. */
    setPolicy(next) {
      const check = validatePolicy(next);
      if (!check.ok) throw fail('invalid_input', check.problems[0]);
      policy = next;
    },
    async add(file) {
      const res = await prepareAttachment(file, policy, { encoder, now });
      if (!res.ok) return res;
      const a = res.attachment;
      const same = items.find((x) => x.sha256 === a.sha256);
      if (same) {
        const e = fail('duplicate', `It matches "${same.displayName}".`);
        return errorResult(e, file.name);
      }
      if (items.length >= policy.maxFiles) {
        return errorResult(fail('too_many_files', `The limit is ${policy.maxFiles}.`), file.name);
      }
      if (total() + a.finalBytes > policy.maxTotalBytes) {
        return errorResult(fail('total_too_large', `The total limit is ${formatBytes(policy.maxTotalBytes)}.`), file.name);
      }
      let displayName = a.displayName;
      let k = 2;
      while (items.some((x) => x.displayName === displayName)) {
        const dot = a.displayName.lastIndexOf('.');
        displayName = `${a.displayName.slice(0, dot)}_${k}${a.displayName.slice(dot)}`;
        k += 1;
      }
      const stored = { ...a, displayName };
      items.push(stored);
      return { ok: true, attachment: stored };
    },
    remove(id) {
      const i = items.findIndex((x) => x.id === id);
      if (i < 0) return false;
      items.splice(i, 1);
      return true;
    },
    list: () => items.slice(),
    totalBytes: total,
    /** Manifest for the complaint payload: no file bytes, no original file names. */
    manifest() {
      return items.map((a) => ({
        schema: ATTACHMENT_SCHEMA,
        id: a.id,
        displayName: a.displayName,
        mime: a.mime,
        bytes: a.finalBytes,
        sha256: a.sha256,
        metadataRemoved: a.metadata.removed,
        reviewRequired: a.reviewRequired,
      }));
    },
  };
}

// ---------------------------------------------------------------------------
// Policy administration and moderation with history
// ---------------------------------------------------------------------------

const ADMIN_ROLES = new Set(['admin']);
const MODERATOR_ROLES = new Set(['moderator', 'admin']);

function requireRole(actor, roles) {
  if (!actor || typeof actor.id !== 'string' || !actor.id || !roles.has(actor.role)) throw fail('forbidden');
}

export function createUploadPolicyRegistry({ initial = DEFAULT_POLICY, now = () => new Date() } = {}) {
  const check = validatePolicy(initial);
  if (!check.ok) throw fail('invalid_input', check.problems[0]);
  let current = Object.freeze({ ...initial });
  const history = [
    { version: 1, at: now().toISOString(), actorId: 'system', action: 'initial', reason: 'Initial policy', changes: {} },
  ];
  const reviews = [];

  return {
    getPolicy: () => current,
    history: () => history.map((h) => ({ ...h })),
    /** Only an administrator can change limits. Every change is kept with a reason. */
    updatePolicy(actor, patch, reason) {
      requireRole(actor, ADMIN_ROLES);
      if (typeof reason !== 'string' || reason.trim().length < 5) throw fail('invalid_input', 'A reason of at least 5 characters is required.');
      if (!patch || typeof patch !== 'object') throw fail('invalid_input');
      const allowedKeys = Object.keys(DEFAULT_POLICY).filter((k) => k !== 'schema');
      const unknown = Object.keys(patch).filter((k) => !allowedKeys.includes(k));
      if (unknown.length) throw fail('invalid_input', `Unknown field: ${unknown[0]}.`);
      const next = { ...current, ...patch };
      const verdict = validatePolicy(next);
      if (!verdict.ok) throw fail('invalid_input', verdict.problems[0]);
      const changes = {};
      for (const k of Object.keys(patch)) {
        if (JSON.stringify(current[k]) !== JSON.stringify(next[k])) changes[k] = { from: current[k], to: next[k] };
      }
      if (Object.keys(changes).length === 0) throw fail('invalid_input', 'Nothing changed.');
      current = Object.freeze(next);
      history.push({ version: history.length + 1, at: now().toISOString(), actorId: actor.id, action: 'update', reason: reason.trim(), changes });
      return current;
    },
    /** A moderator decides on an attachment flagged for review. Citizens cannot. */
    reviewAttachment(actor, attachment, decision, reason) {
      requireRole(actor, MODERATOR_ROLES);
      if (!attachment || typeof attachment.id !== 'string') throw fail('invalid_input');
      if (!['approve', 'reject'].includes(decision)) throw fail('invalid_input', 'Decision must be approve or reject.');
      if (typeof reason !== 'string' || reason.trim().length < 5) throw fail('invalid_input', 'A reason of at least 5 characters is required.');
      if (!attachment.reviewRequired) throw fail('invalid_input', 'This attachment was not flagged for review.');
      const record = { attachmentId: attachment.id, decision, reason: reason.trim(), actorId: actor.id, at: now().toISOString() };
      reviews.push(record);
      return { ...record };
    },
    reviews: () => reviews.map((r) => ({ ...r })),
  };
}
