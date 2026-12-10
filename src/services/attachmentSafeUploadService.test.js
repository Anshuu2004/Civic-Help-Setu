import { describe, it, expect } from 'vitest';
import {
  DEFAULT_POLICY,
  HARD_LIMITS,
  sniffType,
  sanitizeFileName,
  stripJpegMetadata,
  stripPngMetadata,
  stripWebpMetadata,
  inspectPdf,
  prepareAttachment,
  createAttachmentBatch,
  createUploadPolicyRegistry,
  validatePolicy,
  formatBytes,
  sha256Hex,
} from './attachmentSafeUploadService.js';
import { createCanvasEncoder } from './attachmentCanvasEncoder.js';

// ---- synthetic fixtures (no real photos, no real people) ------------------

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
const seg = (marker, payload) => cat(Uint8Array.from([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]), payload);

/** Exif block with Orientation=6 and a GPS IFD pointer (big endian). */
function exifWithGps(orientation = 6) {
  const tiff = Uint8Array.from([
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
    0x00, 0x02,
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00,
    0x88, 0x25, 0x00, 0x04, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x2c,
    0x00, 0x00, 0x00, 0x00,
  ]);
  return seg(0xe1, cat(enc('Exif\0\0'), tiff));
}

function makeJpeg({ exif = true, trailing = 0, jfifThumb = false, entropyLen = 40 } = {}) {
  const jfifPayload = cat(enc('JFIF\0'), Uint8Array.from([1, 1, 0, 0, 72, 0, 72, jfifThumb ? 2 : 0, jfifThumb ? 1 : 0]), jfifThumb ? new Uint8Array(6) : new Uint8Array(0));
  const entropy = new Uint8Array(entropyLen).fill(0x11);
  entropy[3] = 0xff; // stuffed byte
  entropy[4] = 0x00;
  return cat(
    Uint8Array.from([0xff, 0xd8]),
    seg(0xe0, jfifPayload),
    exif ? exifWithGps() : new Uint8Array(0),
    seg(0xe1, enc('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>')),
    seg(0xed, enc('Photoshop 3.0\0author text')),
    seg(0xfe, enc('shot by synthetic user')),
    seg(0xdb, new Uint8Array(65).fill(2)),
    seg(0xc0, Uint8Array.from([8, 0, 8, 0, 8, 1, 1, 0x11, 0])),
    seg(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0])),
    entropy,
    Uint8Array.from([0xff, 0xd9]),
    new Uint8Array(trailing).fill(0x41),
  );
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
const be32 = (n) => Uint8Array.from([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
function pngChunk(type, data = new Uint8Array(0)) {
  const body = cat(enc(type), data);
  return cat(be32(data.length), body, be32(crc32(body)));
}
function makePng({ text = true, trailing = 0, badCrc = false } = {}) {
  const ihdr = cat(be32(1), be32(1), Uint8Array.from([8, 2, 0, 0, 0]));
  const idat = pngChunk('IDAT', Uint8Array.from([0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0, 0, 0, 4, 0, 1]));
  const out = cat(
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    text ? pngChunk('tEXt', enc('Author\0synthetic')) : new Uint8Array(0),
    text ? pngChunk('eXIf', enc('MM\0*\0\0\0\b')) : new Uint8Array(0),
    text ? pngChunk('tIME', new Uint8Array(7)) : new Uint8Array(0),
    idat,
    pngChunk('IEND'),
    new Uint8Array(trailing).fill(0x42),
  );
  if (badCrc) out[out.length - trailing - 1] ^= 0xff;
  return out;
}

const le32 = (n) => Uint8Array.from([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
function riffChunk(type, data) {
  return cat(enc(type), le32(data.length), data, data.length & 1 ? Uint8Array.from([0]) : new Uint8Array(0));
}
function makeWebp({ exif = true } = {}) {
  const vp8x = riffChunk('VP8X', cat(Uint8Array.from([exif ? 0x0c : 0x00, 0, 0, 0]), Uint8Array.from([0, 0, 0, 0, 0, 0])));
  const body = cat(
    enc('WEBP'),
    vp8x,
    riffChunk('VP8 ', new Uint8Array(11).fill(7)),
    exif ? riffChunk('EXIF', enc('Exif synthetic gps')) : new Uint8Array(0),
    exif ? riffChunk('XMP ', enc('<x:xmpmeta/>')) : new Uint8Array(0),
  );
  return cat(enc('RIFF'), le32(body.length), body);
}

function makePdf({ extra = '', info = true, encrypt = false, eof = true } = {}) {
  const parts = [
    '%PDF-1.4\n',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n',
    info ? '3 0 obj\n<< /Author (Synthetic Person) /Producer (Fake Writer 1.0) /Title <48656C6C6F> /CreationDate (D:20260101000000Z) >>\nendobj\n' : '',
    extra,
    `trailer\n<< /Root 1 0 R ${info ? '/Info 3 0 R ' : ''}${encrypt ? '/Encrypt 9 0 R ' : ''}>>\n`,
    eof ? 'startxref\n0\n%%EOF\n' : 'startxref\n0\n',
  ];
  return enc(parts.join(''));
}
const pdfText = (b) => Array.from(b, (x) => String.fromCharCode(x)).join('');

const fakeEncoderFactory = ({ sizes, mime = 'image/jpeg', fail = false } = {}) => {
  const calls = [];
  const fn = async (_bytes, outMime, opts) => {
    calls.push({ outMime, ...opts });
    if (fail) throw new Error('boom');
    const size = sizes[Math.min(calls.length - 1, sizes.length - 1)];
    const body = new Uint8Array(size).fill(0x22);
    body[0] = 0xff;
    body[1] = 0xd8;
    body[2] = 0xff;
    return { bytes: mime === 'image/jpeg' ? body : cat(enc('RIFF'), new Uint8Array(4), enc('WEBP'), new Uint8Array(size)), width: 1000, height: 800 };
  };
  fn.calls = calls;
  return fn;
};

const NOW = () => new Date('2026-12-09T10:00:00.000Z');

// ---- type detection --------------------------------------------------------

describe('file type detection and names', () => {
  it('detects the real type from leading bytes', () => {
    expect(sniffType(makeJpeg())).toBe('image/jpeg');
    expect(sniffType(makePng())).toBe('image/png');
    expect(sniffType(makeWebp())).toBe('image/webp');
    expect(sniffType(makePdf())).toBe('application/pdf');
    expect(sniffType(enc('MZ\x90\0 executable'))).toBe(null);
    expect(sniffType(new Uint8Array(0))).toBe(null);
  });

  it('sanitizes display names and forces the extension to match the real type', () => {
    expect(sanitizeFileName('..\\..\\evil<script>.html', 'image/png')).toBe('evil_script_.png');
    expect(sanitizeFileName('', 'application/pdf')).toBe('attachment.pdf');
    expect(sanitizeFileName('road photo (1).JPG', 'image/jpeg')).toBe('road_photo_1_.jpg');
    expect(sanitizeFileName('a'.repeat(200), 'image/jpeg').length).toBeLessThanOrEqual(64);
  });
});

// ---- JPEG ------------------------------------------------------------------

describe('stripJpegMetadata', () => {
  it('removes EXIF, GPS, XMP, IPTC, comment and trailing bytes and keeps image data', () => {
    const src = makeJpeg({ trailing: 12 });
    const r = stripJpegMetadata(src);
    expect(r.removed).toEqual(expect.arrayContaining(['exif', 'gps', 'xmp', 'iptc', 'comment', 'trailing_data']));
    expect(r.hadGps).toBe(true);
    expect(r.trailingBytes).toBe(12);
    const text = pdfText(r.bytes);
    expect(text).not.toContain('synthetic user');
    expect(text).not.toContain('xmpmeta');
    expect(text).not.toContain('Photoshop');
    expect(r.bytes[r.bytes.length - 2]).toBe(0xff);
    expect(r.bytes[r.bytes.length - 1]).toBe(0xd9);
    expect(r.bytes.length).toBeLessThan(src.length);
    expect(sniffType(r.bytes)).toBe('image/jpeg');
  });

  it('keeps only the orientation tag so the photo still displays upright, with no GPS', () => {
    const r = stripJpegMetadata(makeJpeg());
    expect(r.orientationKept).toBe(6);
    const again = stripJpegMetadata(r.bytes);
    expect(again.orientationKept).toBe(6);
    expect(again.hadGps).toBe(false);
    // the kept EXIF block is the 36 byte orientation-only block
    expect(r.bytes.length).toBeGreaterThan(0);
    expect(pdfText(r.bytes)).not.toContain('\x88\x25');
  });

  it('adds no EXIF block when there was no rotation', () => {
    const r = stripJpegMetadata(makeJpeg({ exif: false }));
    expect(r.orientationKept).toBe(null);
    expect(pdfText(r.bytes)).not.toContain('Exif');
  });

  it('drops an embedded JFIF thumbnail', () => {
    const r = stripJpegMetadata(makeJpeg({ jfifThumb: true }));
    expect(r.removed).toContain('thumbnail');
  });

  it('keeps entropy-coded bytes including stuffed 0xFF00 intact', () => {
    const src = makeJpeg({ exif: false });
    const r = stripJpegMetadata(src);
    const i = r.bytes.findIndex((b, k) => b === 0xff && r.bytes[k + 1] === 0x00);
    expect(i).toBeGreaterThan(0);
  });

  it('rejects truncated, empty-scan and non-jpeg data', () => {
    const good = makeJpeg();
    expect(() => stripJpegMetadata(good.subarray(0, good.length - 30))).toThrow(/damaged/);
    expect(() => stripJpegMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toThrow(/damaged/);
    expect(() => stripJpegMetadata(enc('not a jpeg at all'))).toThrow(/damaged/);
    const badLen = good.slice();
    badLen[4] = 0xff;
    badLen[5] = 0xff;
    expect(() => stripJpegMetadata(badLen)).toThrow(/damaged/);
  });
});

// ---- PNG -------------------------------------------------------------------

describe('stripPngMetadata', () => {
  it('drops text, exif and time chunks and trailing bytes, keeps pixel chunks', () => {
    const src = makePng({ trailing: 9 });
    const r = stripPngMetadata(src);
    expect(r.removed).toEqual(expect.arrayContaining(['text', 'exif', 'timestamp', 'trailing_data']));
    expect(pdfText(r.bytes)).not.toContain('synthetic');
    expect(pdfText(r.bytes)).toContain('IDAT');
    expect(r.bytes.length).toBeLessThan(src.length);
    expect(() => stripPngMetadata(r.bytes)).not.toThrow();
  });

  it('rejects a bad chunk checksum and missing IEND', () => {
    expect(() => stripPngMetadata(makePng({ text: false, badCrc: true }))).toThrow(/damaged/);
    const good = makePng({ text: false });
    expect(() => stripPngMetadata(good.subarray(0, good.length - 12))).toThrow(/damaged/);
  });
});

// ---- WebP ------------------------------------------------------------------

describe('stripWebpMetadata', () => {
  it('drops EXIF and XMP chunks, clears the flags and fixes the RIFF size', () => {
    const src = makeWebp();
    const r = stripWebpMetadata(src);
    expect(r.removed).toEqual(expect.arrayContaining(['exif', 'xmp']));
    expect(pdfText(r.bytes)).not.toContain('synthetic gps');
    expect(r.bytes[20] & 0x0c).toBe(0);
    const size = (r.bytes[4] | (r.bytes[5] << 8) | (r.bytes[6] << 16) | (r.bytes[7] << 24)) >>> 0;
    expect(size).toBe(r.bytes.length - 8);
    expect(() => stripWebpMetadata(r.bytes)).not.toThrow();
  });

  it('rejects a RIFF size larger than the file', () => {
    const bad = makeWebp().slice();
    bad[4] = 0xff;
    bad[5] = 0xff;
    expect(() => stripWebpMetadata(bad)).toThrow(/damaged/);
  });
});

// ---- PDF -------------------------------------------------------------------

describe('inspectPdf', () => {
  it('blanks the document information strings in place and keeps the file length', () => {
    const src = makePdf();
    const r = inspectPdf(src);
    const text = pdfText(r.bytes);
    expect(r.bytes.length).toBe(src.length);
    expect(text).not.toContain('Synthetic Person');
    expect(text).not.toContain('Fake Writer');
    expect(text).not.toContain('48656C6C6F');
    expect(text).toContain('/CreationDate (D:20260101000000Z)');
    expect(r.removed).toContain('document_info');
    expect(r.warnings).toEqual([]);
  });

  it('does not touch a /Title in an unrelated object', () => {
    const src = makePdf({ extra: '4 0 obj\n<< /Title (Chapter one) /Parent 2 0 R >>\nendobj\n' });
    expect(pdfText(inspectPdf(src).bytes)).toContain('Chapter one');
  });

  it('warns when XMP metadata remains because it cannot be removed here', () => {
    const src = makePdf({ extra: '5 0 obj\n<< /Type /Metadata /Subtype /XML /Length 20 >>\nstream\n<x:xmpmeta></x:xmpmeta>\nendstream\nendobj\n' });
    expect(inspectPdf(src).warnings).toContain('pdf_xmp_remains');
  });

  it('rejects encrypted, active-content, truncated and non-pdf files', () => {
    expect(() => inspectPdf(makePdf({ encrypt: true }))).toThrow(/password/);
    expect(() => inspectPdf(makePdf({ extra: '6 0 obj\n<< /S /JavaScript /JS (app.alert(1)) >>\nendobj\n' }))).toThrow(/scripts/);
    expect(() => inspectPdf(makePdf({ extra: '6 0 obj\n<< /S /#4Aava#53cript >>\nendobj\n' }))).toThrow(/scripts/);
    expect(() => inspectPdf(makePdf({ extra: '7 0 obj\n<< /Type /EmbeddedFile >>\nendobj\n' }))).toThrow(/embedded files/);
    expect(() => inspectPdf(makePdf({ eof: false }))).toThrow(/damaged/);
    expect(() => inspectPdf(enc('hello'))).toThrow(/damaged/);
  });
});

// ---- prepareAttachment -----------------------------------------------------

describe('prepareAttachment', () => {
  it('prepares a jpeg: strips metadata, hashes, and reports what was removed', async () => {
    const r = await prepareAttachment({ name: 'IMG_0001.JPG', type: 'image/jpeg', bytes: makeJpeg() }, DEFAULT_POLICY, { now: NOW });
    expect(r.ok).toBe(true);
    const a = r.attachment;
    expect(a.schema).toBe('complaint-attachment/1');
    expect(a.displayName).toBe('IMG_0001.jpg');
    expect(a.mime).toBe('image/jpeg');
    expect(a.metadata.gpsFound).toBe(true);
    expect(a.metadata.removed).toContain('gps');
    expect(a.finalBytes).toBeLessThan(a.originalBytes);
    expect(a.sha256).toBe(await sha256Hex(a.bytes));
    expect(a.id).toBe(`att_${a.sha256.slice(0, 12)}`);
    expect(a.preparedAt).toBe('2026-12-09T10:00:00.000Z');
    expect(a.compression.applied).toBe(false);
    expect(a.reviewRequired).toBe(false);
  });

  it('rejects an empty file, a file over the input limit and a bad policy', async () => {
    const e1 = await prepareAttachment({ name: 'a.jpg', bytes: new Uint8Array(0) });
    expect(e1.error.code).toBe('empty_file');
    const policy = { ...DEFAULT_POLICY, maxInputBytes: 2048, maxOutputBytes: 2048, maxTotalBytes: 4096, targetImageBytes: 1024 };
    const e2 = await prepareAttachment({ name: 'a.jpg', bytes: makeJpeg({ entropyLen: 4000 }) }, policy);
    expect(e2.error.code).toBe('file_too_large');
    expect(e2.error.message).toContain('2 KB');
    const e3 = await prepareAttachment({ name: 'a.jpg', bytes: makeJpeg() }, { ...DEFAULT_POLICY, maxFiles: 0 });
    expect(e3.error.code).toBe('invalid_input');
  });

  it('rejects renamed executables and mismatched type or extension', async () => {
    const exe = await prepareAttachment({ name: 'photo.jpg', type: 'image/jpeg', bytes: enc('MZ\x90\0\x03\0\0\0 payload') });
    expect(exe.error.code).toBe('unsupported_type');
    const png = await prepareAttachment({ name: 'photo.jpg', type: 'image/jpeg', bytes: makePng() });
    expect(png.error.code).toBe('type_mismatch');
    const declared = await prepareAttachment({ name: 'photo.png', type: 'application/pdf', bytes: makePng() });
    expect(declared.error.code).toBe('type_mismatch');
    const noExt = await prepareAttachment({ name: 'photo', type: '', bytes: makePng() });
    expect(noExt.ok).toBe(true);
  });

  it('honours the allowed type list', async () => {
    const policy = { ...DEFAULT_POLICY, allowedTypes: ['application/pdf'] };
    const r = await prepareAttachment({ name: 'a.png', bytes: makePng() }, policy);
    expect(r.error.code).toBe('unsupported_type');
  });

  it('prepares a pdf, flags remaining xmp for moderator review and does not recompress', async () => {
    const pdf = makePdf({ extra: '5 0 obj\n<< /Type /Metadata >>\nendobj\n' });
    const r = await prepareAttachment({ name: 'letter.pdf', type: 'application/pdf', bytes: pdf });
    expect(r.ok).toBe(true);
    expect(r.attachment.warnings).toContain('pdf_xmp_remains');
    expect(r.attachment.reviewRequired).toBe(true);
    expect(r.attachment.compression.reason).toBe('pdf_not_recompressed');
    expect(r.attachment.metadata.removed).toContain('document_info');
  });

  it('reports pdf errors with a plain next step', async () => {
    const r = await prepareAttachment({ name: 'x.pdf', bytes: makePdf({ encrypt: true }) });
    expect(r.error.code).toBe('pdf_encrypted');
    expect(r.error.fix).toMatch(/Remove the password/);
    expect(r.error.retryable).toBe(false);
  });

  it('compresses a large image through the encoder and stops at the first size under target', async () => {
    const policy = { ...DEFAULT_POLICY, targetImageBytes: 3000 };
    const encoder = fakeEncoderFactory({ sizes: [5000, 2500] });
    const r = await prepareAttachment({ name: 'big.jpg', bytes: makeJpeg({ entropyLen: 9000 }) }, policy, { encoder });
    expect(r.ok).toBe(true);
    expect(encoder.calls.map((c) => c.quality)).toEqual([0.82, 0.72]);
    expect(encoder.calls[0].maxEdge).toBe(2048);
    expect(r.attachment.finalBytes).toBe(2500);
    expect(r.attachment.compression).toMatchObject({ applied: true, reason: 'recompressed', after: 2500 });
    expect(r.attachment.metadata.removed).toContain('all_embedded_metadata');
    expect(r.attachment.metadata.orientationKept).toBe(null);
  });

  it('converts a large png to jpeg and keeps the stripped png when compression gives no gain', async () => {
    const policy = { ...DEFAULT_POLICY, targetImageBytes: 1024 };
    const ihdr = cat(be32(1), be32(1), Uint8Array.from([8, 2, 0, 0, 0]));
    const big = cat(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), pngChunk('IDAT', new Uint8Array(4000).fill(5)), pngChunk('IEND'));
    const good = await prepareAttachment({ name: 'shot.png', bytes: big }, policy, { encoder: fakeEncoderFactory({ sizes: [900] }) });
    expect(good.attachment.mime).toBe('image/jpeg');
    expect(good.attachment.displayName).toBe('shot.jpg');
    expect(good.attachment.compression.reason).toBe('converted_to_jpeg');
    const noGain = await prepareAttachment({ name: 'shot.png', bytes: big }, policy, { encoder: fakeEncoderFactory({ sizes: [9000] }) });
    expect(noGain.attachment.mime).toBe('image/png');
    expect(noGain.attachment.compression.reason).toBe('no_gain');
  });

  it('warns but still accepts a large image when no encoder exists', async () => {
    const policy = { ...DEFAULT_POLICY, targetImageBytes: 1024 };
    const r = await prepareAttachment({ name: 'big.jpg', bytes: makeJpeg({ entropyLen: 4000 }) }, policy);
    expect(r.ok).toBe(true);
    expect(r.attachment.warnings).toContain('image_not_compressed');
  });

  it('fails with still_too_large when compression cannot reach the hard output limit', async () => {
    const policy = { ...DEFAULT_POLICY, maxOutputBytes: 3000, targetImageBytes: 2000, maxTotalBytes: 6000 };
    const r = await prepareAttachment({ name: 'big.jpg', bytes: makeJpeg({ entropyLen: 9000 }) }, policy, { encoder: fakeEncoderFactory({ sizes: [8000] }) });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe('still_too_large');
  });

  it('marks an encoder failure as retryable and rejects an encoder that returns the wrong type', async () => {
    const policy = { ...DEFAULT_POLICY, targetImageBytes: 1024 };
    const failed = await prepareAttachment({ name: 'a.jpg', bytes: makeJpeg({ entropyLen: 4000 }) }, policy, { encoder: fakeEncoderFactory({ sizes: [1], fail: true }) });
    expect(failed.error.code).toBe('encode_failed');
    expect(failed.error.retryable).toBe(true);
    const wrong = await prepareAttachment({ name: 'a.jpg', bytes: makeJpeg({ entropyLen: 4000 }) }, policy, { encoder: async () => ({ bytes: enc('not an image') }) });
    expect(wrong.error.code).toBe('encode_failed');
  });

  it('never throws for odd input and reports it', async () => {
    const r = await prepareAttachment({ name: 'a.jpg', bytes: 'a string' });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe('invalid_input');
    const r2 = await prepareAttachment(null);
    expect(r2.ok).toBe(false);
  });
});

// ---- canvas encoder (fake browser) -----------------------------------------

describe('createCanvasEncoder', () => {
  function fakeEnv({ width = 4000, height = 3000, exportNull = false } = {}) {
    const log = { fills: 0, drawn: null, exportArgs: null, closed: false, canvas: null };
    const env = {
      Blob: class { constructor(parts) { this.parts = parts; } },
      createImageBitmap: async (_b, opts) => {
        log.opts = opts;
        return { width, height, close() { log.closed = true; } };
      },
      document: {
        createElement() {
          const canvas = {
            width: 0,
            height: 0,
            getContext: () => ({ fillRect() { log.fills += 1; }, drawImage(_b, _x, _y, w, h) { log.drawn = [w, h]; } }),
            toBlob(cb, mime, q) {
              log.exportArgs = [mime, q];
              cb(exportNull ? null : { arrayBuffer: async () => Uint8Array.from([0xff, 0xd8, 0xff]).buffer });
            },
          };
          log.canvas = canvas;
          return canvas;
        },
      },
    };
    return { env, log };
  }

  it('scales to the longest edge, applies EXIF rotation, whitens jpeg background and closes the bitmap', async () => {
    const { env, log } = fakeEnv();
    const out = await createCanvasEncoder(env)(new Uint8Array(3), 'image/jpeg', { maxEdge: 2000, quality: 0.7 });
    expect(out.width).toBe(2000);
    expect(out.height).toBe(1500);
    expect(log.drawn).toEqual([2000, 1500]);
    expect(log.opts).toEqual({ imageOrientation: 'from-image' });
    expect(log.fills).toBe(1);
    expect(log.exportArgs).toEqual(['image/jpeg', 0.7]);
    expect(log.closed).toBe(true);
    expect(sniffType(out.bytes)).toBe('image/jpeg');
  });

  it('does not upscale small images and fails when the canvas cannot export', async () => {
    const small = fakeEnv({ width: 800, height: 600 });
    const out = await createCanvasEncoder(small.env)(new Uint8Array(3), 'image/webp', { maxEdge: 2000, quality: 0.7 });
    expect(out.width).toBe(800);
    expect(small.log.fills).toBe(0);
    const bad = fakeEnv({ exportNull: true });
    await expect(createCanvasEncoder(bad.env)(new Uint8Array(3), 'image/jpeg', { maxEdge: 2000, quality: 0.7 })).rejects.toThrow(/export/);
    expect(bad.log.closed).toBe(true);
    await expect(createCanvasEncoder({})(new Uint8Array(3), 'image/jpeg', { maxEdge: 1, quality: 1 })).rejects.toThrow(/not supported/);
  });
});

// ---- batch -----------------------------------------------------------------

describe('createAttachmentBatch', () => {
  const small = { maxFiles: 2 };

  it('adds files, rejects an identical file and keeps unique display names', async () => {
    const batch = createAttachmentBatch({ now: NOW });
    const a = await batch.add({ name: 'photo.jpg', bytes: makeJpeg() });
    expect(a.ok).toBe(true);
    const dup = await batch.add({ name: 'copy-of-photo.jpg', bytes: makeJpeg() });
    expect(dup.error.code).toBe('duplicate');
    expect(dup.error.message).toContain('photo.jpg');
    // same name, different content
    const b = await batch.add({ name: 'photo.jpg', bytes: makeJpeg({ entropyLen: 80 }) });
    expect(b.attachment.displayName).toBe('photo_2.jpg');
    expect(batch.list()).toHaveLength(2);
  });

  it('treats the same photo with different EXIF as a duplicate because metadata is removed first', async () => {
    const batch = createAttachmentBatch({ now: NOW });
    await batch.add({ name: 'a.jpg', bytes: makeJpeg({ exif: true }) });
    const again = await batch.add({ name: 'b.jpg', bytes: makeJpeg({ exif: true, trailing: 5 }) });
    expect(again.error.code).toBe('duplicate');
  });

  it('enforces file count and total size', async () => {
    const batch = createAttachmentBatch({ policy: { ...DEFAULT_POLICY, ...small }, now: NOW });
    await batch.add({ name: 'a.jpg', bytes: makeJpeg({ entropyLen: 50 }) });
    await batch.add({ name: 'b.jpg', bytes: makeJpeg({ entropyLen: 60 }) });
    const third = await batch.add({ name: 'c.jpg', bytes: makeJpeg({ entropyLen: 70 }) });
    expect(third.error.code).toBe('too_many_files');
    const tight = createAttachmentBatch({ policy: { ...DEFAULT_POLICY, maxTotalBytes: 1500, maxOutputBytes: 1500, targetImageBytes: 1400 }, now: NOW });
    await tight.add({ name: 'a.jpg', bytes: makeJpeg({ entropyLen: 700 }) });
    const over = await tight.add({ name: 'b.jpg', bytes: makeJpeg({ entropyLen: 800 }) });
    expect(over.error.code).toBe('total_too_large');
  });

  it('allows retry after a failed add and removal frees a slot', async () => {
    const batch = createAttachmentBatch({ policy: { ...DEFAULT_POLICY, targetImageBytes: 1024 }, encoder: undefined, now: NOW });
    let flaky = true;
    const withEncoder = createAttachmentBatch({
      policy: { ...DEFAULT_POLICY, targetImageBytes: 1024 },
      encoder: async (...args) => {
        if (flaky) {
          flaky = false;
          throw new Error('transient');
        }
        return fakeEncoderFactory({ sizes: [500] })(...args);
      },
      now: NOW,
    });
    const file = { name: 'a.jpg', bytes: makeJpeg({ entropyLen: 4000 }) };
    const first = await withEncoder.add(file);
    expect(first.error.retryable).toBe(true);
    const second = await withEncoder.add(file);
    expect(second.ok).toBe(true);
    expect(withEncoder.list()).toHaveLength(1);
    expect(withEncoder.remove(second.attachment.id)).toBe(true);
    expect(withEncoder.remove('nope')).toBe(false);
    expect(batch.list()).toHaveLength(0);
  });

  it('applies new limits to later files and keeps files already prepared', async () => {
    const batch = createAttachmentBatch({ now: NOW });
    await batch.add({ name: 'a.jpg', bytes: makeJpeg({ entropyLen: 50 }) });
    batch.setPolicy({ ...DEFAULT_POLICY, maxFiles: 1 });
    expect(batch.list()).toHaveLength(1);
    const r = await batch.add({ name: 'b.jpg', bytes: makeJpeg({ entropyLen: 60 }) });
    expect(r.error.code).toBe('too_many_files');
    expect(() => batch.setPolicy({ ...DEFAULT_POLICY, maxFiles: 0 })).toThrow(/maxFiles/);
  });

  it('builds a manifest with no bytes and no original file name', async () => {
    const batch = createAttachmentBatch({ now: NOW });
    await batch.add({ name: 'C:\\Users\\someone\\My Photo.jpg', bytes: makeJpeg() });
    const m = batch.manifest();
    expect(m).toHaveLength(1);
    expect(Object.keys(m[0]).sort()).toEqual(['bytes', 'displayName', 'id', 'metadataRemoved', 'mime', 'reviewRequired', 'schema', 'sha256']);
    expect(typeof m[0].bytes).toBe('number');
    expect(m[0].displayName).toBe('My_Photo.jpg');
    expect(JSON.stringify(m)).not.toContain('someone');
  });
});

// ---- policy administration and moderation ----------------------------------

describe('upload policy registry', () => {
  const admin = { id: 'adm-1', role: 'admin' };
  const moderator = { id: 'mod-1', role: 'moderator' };
  const citizen = { id: 'cit-1', role: 'citizen' };

  it('validates the default policy and hard limits', () => {
    expect(validatePolicy(DEFAULT_POLICY).ok).toBe(true);
    expect(validatePolicy({ ...DEFAULT_POLICY, maxFiles: HARD_LIMITS.maxFiles + 1 }).ok).toBe(false);
    expect(validatePolicy({ ...DEFAULT_POLICY, allowedTypes: ['image/svg+xml'] }).ok).toBe(false);
    expect(validatePolicy({ ...DEFAULT_POLICY, allowedTypes: [] }).ok).toBe(false);
    expect(validatePolicy({ ...DEFAULT_POLICY, officialSource: '' }).ok).toBe(false);
    expect(validatePolicy({ ...DEFAULT_POLICY, lastVerifiedAt: 'nope' }).ok).toBe(false);
    expect(validatePolicy({ ...DEFAULT_POLICY, maxOutputBytes: DEFAULT_POLICY.maxInputBytes + 1 }).ok).toBe(false);
    expect(validatePolicy({ ...DEFAULT_POLICY, targetImageBytes: DEFAULT_POLICY.maxOutputBytes + 1 }).ok).toBe(false);
    expect(validatePolicy(null).ok).toBe(false);
  });

  it('lets only an administrator change limits and keeps change history with reasons', () => {
    const reg = createUploadPolicyRegistry({ now: NOW });
    expect(reg.history()).toHaveLength(1);
    for (const who of [citizen, moderator, null, { id: '', role: 'admin' }, { id: 'x', role: 'Admin' }]) {
      expect(() => reg.updatePolicy(who, { maxFiles: 3 }, 'because I want to')).toThrow(/permission/);
    }
    const next = reg.updatePolicy(admin, { maxFiles: 3, lastVerifiedAt: '2026-12-09T00:00:00.000Z' }, 'Department circular update');
    expect(next.maxFiles).toBe(3);
    const h = reg.history();
    expect(h).toHaveLength(2);
    expect(h[1]).toMatchObject({ version: 2, actorId: 'adm-1', action: 'update', reason: 'Department circular update' });
    expect(h[1].changes.maxFiles).toEqual({ from: 5, to: 3 });
    expect(reg.getPolicy().maxFiles).toBe(3);
  });

  it('rejects invalid, unknown and no-op changes without altering the policy', () => {
    const reg = createUploadPolicyRegistry({ now: NOW });
    expect(() => reg.updatePolicy(admin, { maxFiles: 99 }, 'too many files')).toThrow(/maxFiles/);
    expect(() => reg.updatePolicy(admin, { shell: 'rm' }, 'unknown key here')).toThrow(/Unknown field/);
    expect(() => reg.updatePolicy(admin, { maxFiles: 5 }, 'same value again')).toThrow(/Nothing changed/);
    expect(() => reg.updatePolicy(admin, { maxFiles: 4 }, '')).toThrow(/reason/);
    expect(() => reg.updatePolicy(admin, null, 'a good reason')).toThrow();
    expect(reg.getPolicy().maxFiles).toBe(5);
    expect(reg.history()).toHaveLength(1);
  });

  it('returns copies so callers cannot rewrite history', () => {
    const reg = createUploadPolicyRegistry({ now: NOW });
    reg.history()[0].reason = 'tampered';
    expect(reg.history()[0].reason).toBe('Initial policy');
    expect(Object.isFrozen(reg.getPolicy())).toBe(true);
    expect(() => createUploadPolicyRegistry({ initial: { ...DEFAULT_POLICY, maxFiles: 0 } })).toThrow(/maxFiles/);
  });

  it('lets moderators and admins review flagged attachments, never citizens', async () => {
    const reg = createUploadPolicyRegistry({ now: NOW });
    const flagged = (await prepareAttachment({ name: 'l.pdf', bytes: makePdf({ extra: '5 0 obj\n<< /Type /Metadata >>\nendobj\n' }) })).attachment;
    const clean = (await prepareAttachment({ name: 'a.jpg', bytes: makeJpeg() })).attachment;
    expect(() => reg.reviewAttachment(citizen, flagged, 'approve', 'looks fine to me')).toThrow(/permission/);
    expect(() => reg.reviewAttachment(moderator, clean, 'approve', 'looks fine to me')).toThrow(/not flagged/);
    expect(() => reg.reviewAttachment(moderator, flagged, 'maybe', 'looks fine to me')).toThrow(/approve or reject/);
    expect(() => reg.reviewAttachment(moderator, flagged, 'reject', 'no')).toThrow(/reason/);
    const rec = reg.reviewAttachment(moderator, flagged, 'reject', 'Metadata packet could not be cleared');
    expect(rec).toMatchObject({ attachmentId: flagged.id, decision: 'reject', actorId: 'mod-1' });
    expect(reg.reviews()).toHaveLength(1);
    expect(reg.reviewAttachment(admin, flagged, 'approve', 'Checked by hand').decision).toBe('approve');
  });
});

describe('formatBytes', () => {
  it('formats sizes for messages', () => {
    expect(formatBytes(12)).toBe('12 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
