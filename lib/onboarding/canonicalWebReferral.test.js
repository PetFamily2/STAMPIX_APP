import { describe, expect, test } from 'bun:test';
import {
  clearCanonicalWebReferral,
  parseCanonicalWebReferral,
  readCanonicalWebReferral,
  storeCanonicalWebReferral,
} from './canonicalWebReferral';

describe('canonical PWA business referral intent', () => {
  test('only accepts a normalized B2B-shaped token', () => {
    expect(parseCanonicalWebReferral('ABCD123456')).toBe('ABCD123456');
    expect(parseCanonicalWebReferral('bad token')).toBeNull();
    expect(parseCanonicalWebReferral('x'.repeat(25))).toBeNull();
  });

  test('binds a confirmed referral to the same account and can clear it', () => {
    const values = new Map();
    const scope = globalThis;
    const previous = scope.window;
    scope.window = {
      sessionStorage: {
        setItem: (key, value) => values.set(key, value),
        getItem: (key) => values.get(key) ?? null,
        removeItem: (key) => values.delete(key),
      },
    };
    try {
      expect(storeCanonicalWebReferral('first-user', 'ABCD123456')).toBe(true);
      expect(readCanonicalWebReferral('first-user')).toBe('ABCD123456');
      expect(readCanonicalWebReferral('another-user')).toBeNull();
      expect(storeCanonicalWebReferral('another-user', 'bad token')).toBe(
        false
      );
      const key = [...values.keys()][0];
      values.set(
        key,
        JSON.stringify({
          userId: 'first-user',
          code: 'ABCD123456',
          expiresAt: Date.now() - 1,
        })
      );
      expect(readCanonicalWebReferral('first-user')).toBeNull();
      clearCanonicalWebReferral('first-user');
      expect(values.size).toBe(0);
    } finally {
      if (previous === undefined) delete scope.window;
      else scope.window = previous;
    }
  });
});
