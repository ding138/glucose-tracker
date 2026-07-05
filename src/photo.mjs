const PHOTO_ERROR = '无法处理这张照片';
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_EDGE = 2048;

function isValidNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function closeBitmap(bitmap) {
  try {
    bitmap?.close();
  } catch {
    // Closing is best-effort cleanup and must not hide the processing result.
  }
}

export async function compressPhoto(file, options = {}) {
  let bitmap;
  let bitmapClosed = false;

  try {
    const { maxEdge = 1280, quality = 0.78 } = options ?? {};
    if (
      !(file instanceof Blob)
      || !isValidNumber(file.size)
      || file.size <= 0
      || file.size > MAX_FILE_BYTES
    ) {
      throw new Error(PHOTO_ERROR);
    }
    if (!isValidNumber(maxEdge) || maxEdge <= 0 || maxEdge > MAX_EDGE) {
      throw new Error(PHOTO_ERROR);
    }
    if (!isValidNumber(quality) || quality <= 0 || quality > 1) {
      throw new Error(PHOTO_ERROR);
    }

    bitmap = await createImageBitmap(file);
    if (
      !isValidNumber(bitmap.width)
      || bitmap.width <= 0
      || !isValidNumber(bitmap.height)
      || bitmap.height <= 0
    ) {
      throw new Error(PHOTO_ERROR);
    }

    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(PHOTO_ERROR);

    try {
      context.drawImage(bitmap, 0, 0, width, height);
    } finally {
      closeBitmap(bitmap);
      bitmapClosed = true;
    }

    return await new Promise((resolve, reject) => {
      try {
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error(PHOTO_ERROR))),
          'image/jpeg',
          quality,
        );
      } catch (error) {
        reject(error);
      }
    });
  } catch {
    if (!bitmapClosed) closeBitmap(bitmap);
    throw new Error(PHOTO_ERROR);
  }
}
