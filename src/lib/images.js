export const MAX_AVATAR_DATA_URL_LENGTH = 65000;
export const MAX_LISTING_PHOTO_DATA_URL_LENGTH = 160000;
export const MAX_LISTING_PHOTOS_TOTAL_BYTES = 700000;

export function isSafeImageDataUrl(value) {
  return typeof value === 'string' && /^data:image\/(jpeg|png|webp);base64,/i.test(value);
}

export function estimateListingPhotosBytes(photos) {
  if (!Array.isArray(photos)) return 0;
  return photos.reduce((total, photo) => {
    const src = typeof photo?.src === 'string' ? photo.src : '';
    return total + src.length;
  }, 0);
}

function renderToDataUrl(bitmap, maxDimension, quality) {
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('This browser could not prepare the image.');
  }

  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('This image could not be processed.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve({ blob, dataUrl: reader.result });
        else reject(new Error('This image could not be read.'));
      };
      reader.onerror = () => reject(new Error('This image could not be read.'));
      reader.readAsDataURL(blob);
    }, 'image/jpeg', quality);
  });
}

export async function optimizeImage(file, {
  maxDimension = 1600,
  quality = 0.82,
  maxDataUrlLength = 0,
} = {}) {
  if (!file || !file.type || !file.type.startsWith('image/')) {
    throw new Error('Choose an image file.');
  }

  const bitmap = await createImageBitmap(file);
  try {
    const attempts = maxDataUrlLength > 0
      ? [
        { dim: maxDimension, q: quality },
        { dim: maxDimension, q: Math.min(quality, 0.68) },
        { dim: Math.max(160, Math.round(maxDimension * 0.8)), q: 0.6 },
        { dim: Math.max(128, Math.round(maxDimension * 0.65)), q: 0.5 },
        { dim: Math.max(128, Math.round(maxDimension * 0.5)), q: 0.42 },
      ]
      : [{ dim: maxDimension, q: quality }];

    let lastResult = null;
    for (const attempt of attempts) {
      // eslint-disable-next-line no-await-in-loop
      lastResult = await renderToDataUrl(bitmap, attempt.dim, attempt.q);
      if (!maxDataUrlLength || lastResult.dataUrl.length <= maxDataUrlLength) {
        return lastResult;
      }
    }

    throw new Error('This image is too large to save directly in the database. Choose a simpler or smaller image.');
  } finally {
    bitmap.close();
  }
}
