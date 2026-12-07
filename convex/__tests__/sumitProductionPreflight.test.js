import { describe, expect, test } from 'bun:test';
import { LOGICAL_SUBSCRIPTION_PRODUCTS } from '../lib/billing/productionContract';
import { inspectSumitProductionReadiness } from '../lib/billing/sumit/productionPreflight';
import { runRegisteredHandler } from '../lib/runRegisteredHandler';
import { getSUMITProductionReadiness } from '../sumitBilling';

function fixture(mutate, overrides = {}) {
  const products = Object.fromEntries(
    LOGICAL_SUBSCRIPTION_PRODUCTS.map((key, idx) => [
      key,
      {
        hostedUrl: `https://pay.sumit.co.il/test-fixture/fixture-page-${idx}/payment/`,
        productId: `fixture-product-${idx}`,
      },
    ])
  );
  mutate?.(products);
  return {
    SUMIT_ENV: 'production',
    SUMIT_COMPANY_ID: '987654321',
    SUMIT_API_KEY: 'fake-secret-not-returned',
    SUMIT_WEB_ORIGIN: 'https://business.stampaix.com',
    SUMIT_PRODUCTS_JSON: JSON.stringify(products),
    ...overrides,
  };
}

describe('SUMIT production read-only preflight', () => {
  test('enumerates six canonical offers without enabling production or leaking config', () => {
    const result = inspectSumitProductionReadiness(fixture());
    expect(result.configurationReady).toBe(true);
    expect(result.liveCheckoutEnabled).toBe(false);
    expect(result.adminAssistedLinkEnabled).toBe(false);
    expect(result.providerVerificationRequired).toBe(true);
    expect(
      result.products.map(({ amount, recurringMonths, currency }) => [
        amount,
        recurringMonths,
        currency,
      ])
    ).toEqual([
      [149, 1, 'ILS'],
      [1490, 12, 'ILS'],
      [299, 1, 'ILS'],
      [2990, 12, 'ILS'],
      [499, 1, 'ILS'],
      [4990, 12, 'ILS'],
    ]);
    for (const privateValue of [
      'fake-secret-not-returned',
      'fixture-product-',
      'fixture-page-',
      '987654321',
    ]) {
      expect(JSON.stringify(result)).not.toContain(privateValue);
    }
  });

  test('blocks TEST, fixture gaps, and mismatched commercial return origin', () => {
    const result = inspectSumitProductionReadiness(
      fixture(
        (p) => {
          delete p.premium_yearly;
        },
        {
          SUMIT_ENV: 'test',
          SUMIT_WEB_ORIGIN: 'https://review.example.test',
          SUMIT_API_KEY: undefined,
        }
      )
    );
    expect(result.configurationReady).toBe(false);
    expect(result.blockers).toEqual([
      'SUMIT_EXPECTED_PRODUCTION_ENVIRONMENT',
      'SUMIT_API_KEY',
      'SUMIT_PRODUCTS_JSON:premium_yearly',
      'SUMIT_COMMERCIAL_RETURN_ORIGIN_MISMATCH',
    ]);
  });

  test('query parameters or case and trailing slash cannot disguise duplicate hosted pages/products', () => {
    const result = inspectSumitProductionReadiness(
      fixture((p) => {
        p.starter_yearly.hostedUrl =
          p.starter_monthly.hostedUrl.toUpperCase().slice(0, -1) +
          '?fixedprice=1';
        p.starter_yearly.productId = p.starter_monthly.productId.toUpperCase();
      })
    );
    expect(result.blockers).toEqual([
      'SUMIT_PRODUCTION_PAGE_INVALID:starter_yearly',
      'SUMIT_DUPLICATE_HOSTED_PAGE:starter_yearly',
      'SUMIT_DUPLICATE_PROVIDER_PRODUCT:starter_yearly',
    ]);
  });

  test('redacts malformed config errors and permits no requests besides the auth lookup', async () => {
    expect(
      inspectSumitProductionReadiness(
        fixture(null, { SUMIT_PRODUCTS_JSON: '{private broken json' })
      ).blockers
    ).toEqual(['SUMIT_CONFIGURATION_INVALID']);
    const context = (isAdmin, signedIn = true) => ({
      auth: {
        getUserIdentity: async () =>
          signedIn ? { subject: 'user-id|session-id' } : null,
      },
      db: { get: async () => ({ _id: 'user-id', isAdmin }) },
    });
    await expect(
      runRegisteredHandler(getSUMITProductionReadiness, context(false), {})
    ).rejects.toThrow('ADMIN_REQUIRED');
    await expect(
      runRegisteredHandler(
        getSUMITProductionReadiness,
        context(true, false),
        {}
      )
    ).rejects.toThrow('NOT_AUTHENTICATED');
    expect(
      (
        await runRegisteredHandler(
          getSUMITProductionReadiness,
          context(true),
          {}
        )
      ).liveCheckoutEnabled
    ).toBe(false);
  });
});
