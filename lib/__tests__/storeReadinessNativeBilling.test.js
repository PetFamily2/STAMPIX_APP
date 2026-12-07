import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const NATIVE_ROOTS = [
  'app/(auth)',
  'app/(authenticated)',
  'app/billing',
  'app/(web-business)',
  'components',
  'screens',
];

const NATIVE_FORBIDDEN = [
  /purchasePackage\s*\(/,
  /restorePurchases\s*\(/,
  /Purchases\.purchasePackage/,
  /Purchases\.restorePurchases/,
  /paymentPageLink/,
  /createSUMITCheckout/,
  /SumitReturnSurface/,
  /BusinessWebBilling/,
  /המשך לרכישה/,
  /שחזור רכישות/,
  /הצגת אפשרויות רכישה/,
  /apps\.apple\.com\/account\/subscriptions/,
  /play\.google\.com\/store\/account\/subscriptions/,
  /window\.location\.assign/,
  /onBillingPeriodChange/,
];

function isWebOnlySource(relativePath) {
  return (
    relativePath.endsWith('.web.tsx') ||
    relativePath.endsWith('.web.ts') ||
    relativePath.replaceAll('\\', '/').includes('components/business-web/')
  );
}

function collectSources(root, includeWeb = false) {
  const rootPath = path.join(process.cwd(), root);
  const files = [];
  for (const entry of readdirSync(rootPath)) {
    const absolute = path.join(rootPath, entry);
    const relative = path.join(root, entry).replaceAll('\\', '/');
    const stats = statSync(absolute);
    if (stats.isDirectory()) {
      files.push(...collectSources(relative, includeWeb));
      continue;
    }
    if (!absolute.endsWith('.ts') && !absolute.endsWith('.tsx')) {
      continue;
    }
    if (!includeWeb && isWebOnlySource(relative)) {
      continue;
    }
    files.push(relative);
  }
  return files;
}

describe('native store billing isolation', () => {
  test('native sources cannot expose purchase, restore, price, or SUMIT checkout UI', () => {
    const offenders = [];
    for (const file of NATIVE_ROOTS.flatMap((root) => collectSources(root))) {
      const source = readFileSync(file, 'utf8');
      for (const pattern of NATIVE_FORBIDDEN) {
        if (pattern.test(source)) {
          offenders.push(`${file}: ${pattern}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test('native billing routes redirect and web SUMIT checkout stays enabled', () => {
    const webBilling = readFileSync(
      'components/business-web/BusinessWebBilling.tsx',
      'utf8'
    );
    const webRoute = readFileSync(
      'app/(web-business)/business/billing.web.tsx',
      'utf8'
    );
    const webSuccess = readFileSync(
      'app/billing/sumit/success.web.tsx',
      'utf8'
    );
    const webCancel = readFileSync('app/billing/sumit/cancel.web.tsx', 'utf8');

    expect(webBilling).toContain('createSUMITCheckout');
    expect(webBilling).toContain(
      'window.location.assign(result.paymentPageLink)'
    );
    expect(webRoute).toContain('BusinessWebBilling');
    expect(webSuccess).toContain('verifySUMITCheckoutPayment');
    expect(webCancel).toContain('SumitReturnSurface');

    for (const file of [
      'app/(web-business)/business/billing.tsx',
      'app/billing/sumit/success.tsx',
      'app/billing/sumit/cancel.tsx',
    ]) {
      const source = readFileSync(file, 'utf8');
      expect(source).toContain('NativeCompanionRedirect');
      expect(source).not.toContain('paymentPageLink');
      expect(source).not.toContain('BusinessWebBilling');
      expect(source).not.toContain('SumitReturnSurface');
    }
  });

  test('no active client includes the retired purchases provider or SDK', () => {
    expect(existsSync('contexts/RevenueCatContext.tsx')).toBe(false);
    expect(existsSync('utils/revenueCatConfig.ts')).toBe(false);

    const roots = [
      'app',
      'components',
      'config',
      'contexts',
      'hooks',
      'lib',
      'screens',
      'utils',
    ];
    const sources = roots.flatMap((root) => collectSources(root, true));
    const runtimeCode = sources
      .filter((file) => !file.includes('/__tests__/'))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    expect(runtimeCode).not.toMatch(
      /RevenueCatProvider|react-native-purchases|EXPO_PUBLIC_REVENUECAT_|EXPO_PUBLIC_RC_PACKAGE_/
    );
    expect(
      JSON.parse(readFileSync('package.json', 'utf8')).dependencies
    ).not.toHaveProperty('react-native-purchases');
    expect(
      JSON.parse(readFileSync('package.json', 'utf8')).dependencies
    ).not.toHaveProperty('react-native-purchases-ui');
    expect(readFileSync('bun.lock', 'utf8')).not.toMatch(
      /react-native-purchases/
    );
  });
});
