const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export type PickedImageAsset = {
  uri?: string | null;
  mimeType?: string | null;
  file?: Blob | null;
  fileSize?: number | null;
};

export function normalizeImageContentType(
  contentType: string | null | undefined
) {
  const base = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'image/jpg' || base === 'image/pjpeg') {
    return 'image/jpeg';
  }
  if (base === 'image/jpeg' || base === 'image/png' || base === 'image/webp') {
    return base;
  }
  return null;
}

export function describePickedImageFailure(error: unknown, fallback: string) {
  switch (readFailureCode(error)) {
    case 'IMAGE_TYPE':
    case 'LOGO_FILE_TYPE':
      return 'אפשר להעלות תמונה בפורמט JPG, PNG או WebP.';
    case 'IMAGE_TOO_LARGE':
    case 'LOGO_FILE_TOO_LARGE':
      return 'התמונה גדולה מדי. הגודל המרבי הוא 2MB.';
    case 'IMAGE_FILE_UNAVAILABLE':
      return 'לא הצלחנו לקרוא את הקובץ שנבחר.';
    case 'UPLOAD_FAILED':
      return 'הדפדפן חסם את שליחת הקובץ.';
    case 'UPLOAD_REJECTED':
      return 'האחסון דחה את הקובץ.';
    default:
      return fallback;
  }
}

export function readFailureCode(error: unknown) {
  const direct = (error as { data?: unknown } | null)?.data;
  if (typeof direct === 'string' && direct.trim().length > 0) {
    return direct.trim();
  }
  const message = error instanceof Error ? error.message : String(error ?? '');
  const match = message.match(
    /\b(IMAGE_TYPE|IMAGE_TOO_LARGE|IMAGE_FILE_UNAVAILABLE|UPLOAD_FAILED|UPLOAD_REJECTED|LOGO_FILE_TYPE|LOGO_FILE_TOO_LARGE|LOGO_FILE_MISSING|NOT_AUTHORIZED|BUSINESS_INACTIVE)\b/
  );
  return match?.[1] ?? null;
}

export async function readPickedImage(asset: PickedImageAsset) {
  const file = asset.file instanceof Blob ? asset.file : null;
  const contentType = normalizeImageContentType(
    asset.mimeType || file?.type || null
  );
  if (!contentType) {
    throw new Error('IMAGE_TYPE');
  }

  let body = file;
  if (!body) {
    if (!asset.uri || asset.uri.startsWith('blob:')) {
      throw new Error('IMAGE_FILE_UNAVAILABLE');
    }
    const response = await fetch(asset.uri);
    if (!response.ok) {
      throw new Error('IMAGE_FILE_UNAVAILABLE');
    }
    body = await response.blob();
  }

  const size = typeof asset.fileSize === 'number' ? asset.fileSize : body.size;
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error('IMAGE_FILE_UNAVAILABLE');
  }
  if (size > MAX_IMAGE_BYTES) {
    throw new Error('IMAGE_TOO_LARGE');
  }

  return { body, contentType, size };
}

export async function uploadPickedImage(
  uploadUrl: string,
  asset: PickedImageAsset
) {
  const image = await readPickedImage(asset);
  let response: Response;
  try {
    response = await fetch(uploadUrl, {
      method: 'POST',
      headers: { 'Content-Type': image.contentType },
      body: image.body,
    });
  } catch {
    throw new Error('UPLOAD_FAILED');
  }
  if (!response.ok) {
    throw new Error('UPLOAD_REJECTED');
  }
  let payload: { storageId?: string };
  try {
    payload = (await response.json()) as { storageId?: string };
  } catch {
    throw new Error('UPLOAD_REJECTED');
  }
  if (!payload.storageId) {
    throw new Error('UPLOAD_REJECTED');
  }
  return {
    storageId: payload.storageId,
    contentType: image.contentType,
    size: image.size,
  };
}
