/**
 * Generates a compact 320px-wide WebP thumbnail Blob in the browser using an offscreen canvas.
 * Replaces server-side native sharp so the backend runs cleanly on Cloudflare Workers.
 */
export async function createWebpThumbnailBlob(
  source: string | Blob,
  maxWidth = 320,
): Promise<Blob | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  let objectUrl: string | null = null;
  try {
    let srcUrl: string;
    if (typeof source === 'string') {
      if (!source) return null;
      if (source.startsWith('data:') || source.startsWith('blob:')) {
        srcUrl = source;
      } else {
        const res = await fetch(source);
        if (!res.ok) return null;
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        srcUrl = objectUrl;
      }
    } else {
      objectUrl = URL.createObjectURL(source);
      srcUrl = objectUrl;
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image failed to decode for thumbnail.'));
      el.src = srcUrl;
    });

    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (!naturalW || !naturalH) return null;

    const targetW = Math.min(maxWidth, naturalW);
    const targetH = Math.max(1, Math.round((naturalH / naturalW) * targetW));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const webpBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.78);
    });
    if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
      return webpBlob;
    }

    // Fallback to PNG if a browser lacks canvas WebP encoding
    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
  } catch {
    return null;
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
