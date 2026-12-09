/**
 * Browser image encoder for attachmentSafeUploadService (#2845).
 *
 * Decodes the image with the browser (applying the EXIF rotation), scales it
 * down so the longest edge fits the policy, and re-encodes it on a canvas. A
 * canvas export carries no EXIF, GPS or XMP, so the result is also free of
 * embedded metadata. Pass it as the `encoder` dependency. `env` is injectable
 * so the logic can be tested without a browser.
 */

export function createCanvasEncoder(env = globalThis) {
  return async function encode(bytes, mime, { maxEdge, quality }) {
    if (typeof env.createImageBitmap !== 'function' || typeof env.Blob !== 'function') {
      throw new Error('image encoding is not supported here');
    }
    const bitmap = await env.createImageBitmap(new env.Blob([bytes]), { imageOrientation: 'from-image' });
    try {
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = env.document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d canvas');
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
      if (!blob) throw new Error('canvas export failed');
      return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
    } finally {
      if (typeof bitmap.close === 'function') bitmap.close();
    }
  };
}
