// Browser-side image compression for cloud jackets.
// Produces a tiny WebP data URL suitable for fast list rendering.

export interface CompressOptions {
  maxSize?: number;   // Longest edge in pixels. Default 96.
  quality?: number;   // 0-1. Default 0.7.
  type?: string;      // 'image/webp' or 'image/jpeg'. Default webp.
}

/** Load any data: / blob: / http URL into an HTMLImageElement. */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

/**
 * Returns a data URL of the source image scaled to fit `maxSize` and encoded
 * as WebP (or JPEG fallback). Works for data:, blob:, and same-origin URLs.
 * For cross-origin URLs that block CORS, returns the original src unchanged.
 */
export async function compressJacket(src: string, opts: CompressOptions = {}): Promise<string> {
  const { maxSize = 96, quality = 0.7, type = 'image/webp' } = opts;
  if (!src) return src;
  try {
    const img = await loadImage(src);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return src;
    const scale = Math.min(1, maxSize / Math.max(w, h));
    const tw = Math.max(1, Math.round(w * scale));
    const th = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) return src;
    ctx.drawImage(img, 0, 0, tw, th);
    let out = canvas.toDataURL(type, quality);
    // Some browsers silently fall back to PNG if webp unsupported; accept that.
    if (!out || out === 'data:,') out = canvas.toDataURL('image/jpeg', quality);
    return out;
  } catch (err) {
    console.warn('compressJacket failed, using original', err);
    return src;
  }
}
