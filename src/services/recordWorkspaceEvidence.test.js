import { describe, it, expect } from 'vitest';
import { MAX_EVIDENCE_FILES, prepareEvidence } from './recordWorkspaceEvidence.js';

// A tiny JPEG: SOI, an EXIF APP1 block with a GPS pointer, a comment, a frame, a scan and EOI,
// followed by bytes hidden after the image.
function jpegWithMetadata() {
  const exif = [
    0xff, 0xe1, 0x00, 0x22,
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
    0x00, 0x01,
    0x88, 0x25, 0x00, 0x04, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x1a,
    0x00, 0x00, 0x00, 0x00,
  ];
  const comment = [0xff, 0xfe, 0x00, 0x07, 0x68, 0x6f, 0x6d, 0x65, 0x21];
  const frame = [0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00];
  const scan = [0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x12, 0x34];
  const end = [0xff, 0xd9];
  const hidden = [0x73, 0x65, 0x63, 0x72, 0x65, 0x74];
  return Uint8Array.from([0xff, 0xd8, ...exif, ...comment, ...frame, ...scan, ...end, ...hidden]);
}

function contains(bytes, ascii) {
  const needle = [...ascii].map((c) => c.charCodeAt(0));
  for (let i = 0; i + needle.length <= bytes.length; i += 1) {
    if (needle.every((b, j) => bytes[i + j] === b)) return true;
  }
  return false;
}

describe('prepareEvidence', () => {
  it('removes EXIF with GPS, comments and hidden trailing data, and gives a checksum', async () => {
    const input = jpegWithMetadata();
    expect(contains(input, 'Exif')).toBe(true);
    const out = await prepareEvidence(input, '../../Meter photo.JPG');
    expect(out.type).toBe('image/jpeg');
    expect(out.name).toBe('Meter_photo.jpg');
    expect(contains(out.bytes, 'Exif')).toBe(false);
    expect(contains(out.bytes, 'home!')).toBe(false);
    expect(contains(out.bytes, 'secret')).toBe(false);
    expect(out.removed).toEqual(expect.arrayContaining(['camera details (EXIF)', 'GPS location', 'comments', 'data hidden after the image']));
    expect(out.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(out.size).toBe(out.bytes.length);
  });

  it('refuses PDFs, unknown types, empty, damaged and oversized files with a plain message', async () => {
    await expect(prepareEvidence(new TextEncoder().encode('%PDF-1.7\n...'), 'bill.pdf')).rejects.toThrow(/PDFs cannot be added/);
    await expect(prepareEvidence(new TextEncoder().encode('just text'), 'photo.jpg')).rejects.toThrow(/Only JPEG, PNG or WebP/);
    await expect(prepareEvidence(new Uint8Array(0), 'empty.jpg')).rejects.toThrow(/empty/);
    await expect(prepareEvidence(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x00]), 'cut.jpg')).rejects.toThrow(/damaged or incomplete/);
    const big = new Uint8Array(15 * 1024 * 1024 + 1);
    big.set([0xff, 0xd8, 0xff]);
    await expect(prepareEvidence(big, 'big.jpg')).rejects.toThrow(/larger than 15 MB/);
    await expect(prepareEvidence('not bytes', 'x.jpg')).rejects.toThrow(/could not be read/);
  });

  it('stops at the photo limit', async () => {
    await expect(prepareEvidence(jpegWithMetadata(), 'x.jpg', { count: MAX_EVIDENCE_FILES })).rejects.toThrow(/at most/);
  });
});
