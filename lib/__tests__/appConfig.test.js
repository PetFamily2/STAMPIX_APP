import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';

import defineConfig, { withSafeWebRouteLoading } from '../../app.config';

describe('Web-only Expo build configuration', () => {
  test('keeps the Web build and has no native credentials or distribution config', () => {
    const config = defineConfig({});
    expect(config.platforms).toEqual(['web']);
    expect(config.web).toEqual({
      bundler: 'metro',
      output: 'single',
      favicon: './assets/images/StampAix_LOGO_S.png',
    });
    expect(existsSync(config.web.favicon)).toBe(true);
    expect(config.plugins).toEqual([
      ['expo-router', { asyncRoutes: { web: false } }],
      'expo-font',
      'expo-asset',
    ]);
    for (const key of [
      'android',
      'androidStatusBar',
      'ios',
      'runtimeVersion',
      'owner',
      'scheme',
      'splash',
      'updates',
    ]) {
      expect(config[key]).toBeUndefined();
    }
    expect(config.extra).not.toHaveProperty('eas');
  });

  test('builds production Web configuration without Android Firebase credentials', () => {
    const previous = process.env.EXPO_PUBLIC_APP_ENV;
    process.env.EXPO_PUBLIC_APP_ENV = 'production';
    try {
      expect(defineConfig({}).platforms).toEqual(['web']);
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
      else process.env.EXPO_PUBLIC_APP_ENV = previous;
    }
  });

  test('forces stable Web routing without losing other Expo Router options', () => {
    const input = {
      plugins: [
        [
          'expo-router',
          { origin: 'https://example.invalid', asyncRoutes: true },
        ],
        'expo-font',
      ],
    };
    expect(withSafeWebRouteLoading(input).plugins).toEqual([
      [
        'expo-router',
        {
          origin: 'https://example.invalid',
          asyncRoutes: { default: true, web: false },
        },
      ],
      'expo-font',
    ]);
  });
});
