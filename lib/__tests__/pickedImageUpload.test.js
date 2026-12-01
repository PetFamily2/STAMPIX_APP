import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import {
  describePickedImageFailure,
  readPickedImage,
  uploadPickedImage,
} from '../uploads/pickedImageUpload';

describe('picked image upload', () => {
  test('posts the selected file without fetching a blob url', async () => {
    const file = new Blob([new Uint8Array([1, 2, 3, 4])], {
      type: 'image/png',
    });
    const fetched = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      fetched.push(String(url));
      expect(init.method).toBe('POST');
      expect(init.headers['Content-Type']).toBe('image/png');
      expect(init.body).toBe(file);
      return new Response(JSON.stringify({ storageId: 'storage_png' }), {
        status: 200,
      });
    };
    try {
      const uploaded = await uploadPickedImage('https://upload.example/logo', {
        uri: 'blob:https://review.example/logo',
        mimeType: 'image/png',
        file,
        fileSize: file.size,
      });
      expect(uploaded).toEqual({
        storageId: 'storage_png',
        contentType: 'image/png',
        size: file.size,
      });
      expect(fetched).toEqual(['https://upload.example/logo']);
    } finally {
      globalThis.fetch = original;
    }
  });

  test('accepts jpg and webp and rejects the other cases with a specific code', async () => {
    const jpg = await readPickedImage({
      mimeType: 'image/jpg',
      file: new Blob([new Uint8Array([9])], { type: 'image/jpg' }),
      fileSize: 1,
    });
    const webp = await readPickedImage({
      mimeType: 'image/webp',
      file: new Blob([new Uint8Array([8, 8])], { type: 'image/webp' }),
    });
    expect(jpg.contentType).toBe('image/jpeg');
    expect(webp.contentType).toBe('image/webp');
    expect(webp.size).toBe(2);

    await expect(
      readPickedImage({
        mimeType: 'image/gif',
        file: new Blob([new Uint8Array([1])], { type: 'image/gif' }),
      })
    ).rejects.toThrow('IMAGE_TYPE');
    await expect(
      readPickedImage({
        mimeType: 'image/jpeg',
        file: new Blob([new Uint8Array(8)], { type: 'image/jpeg' }),
        fileSize: 3 * 1024 * 1024,
      })
    ).rejects.toThrow('IMAGE_TOO_LARGE');
    await expect(
      readPickedImage({
        uri: 'blob:https://review.example/missing',
        mimeType: 'image/png',
      })
    ).rejects.toThrow('IMAGE_FILE_UNAVAILABLE');
    expect(
      describePickedImageFailure(new Error('UPLOAD_FAILED'), 'fallback')
    ).toBe('הדפדפן חסם את שליחת הקובץ.');
    expect(describePickedImageFailure(new Error('SOMETHING'), 'fallback')).toBe(
      'fallback'
    );
  });

  test('logo and card uploads share the file body path', () => {
    const logo = readFileSync(
      'components/business-web/BusinessLogoField.tsx',
      'utf8'
    );
    const card = readFileSync(
      'components/business-web/BusinessWebCardEditor.web.tsx',
      'utf8'
    );
    const nativeCard = readFileSync(
      'app/(authenticated)/(business)/cards/[programId].tsx',
      'utf8'
    );
    const onboarding = readFileSync(
      'app/(authenticated)/merchant/onboarding/create-program.tsx',
      'utf8'
    );
    for (const source of [logo, card, nativeCard, onboarding]) {
      expect(source).toContain('uploadPickedImage');
      expect(source).not.toContain('fetch(asset.uri)');
    }
    expect(logo).toContain('אין הרשאה לעדכן את הלוגו של העסק הזה.');
    expect(logo).toContain('אפשר להעלות לוגו בפורמט JPG, PNG או WebP.');
    expect(logo).toContain('פרטי העסק עודכנו במקום אחר.');
    expect(logo).not.toContain('generateProgramImageUploadUrl');
  });
});
