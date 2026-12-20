import { describe, expect, test } from 'bun:test';
import { LOGICAL_SUBSCRIPTION_PRODUCTS } from '../lib/billing/productionContract';
import {
  buildSumitCheckoutDraft,
  buildSumitHostedCheckoutUrl,
} from '../lib/billing/sumit/checkout';
import {
  buildSumitReturnUrls,
  resolveSumitConfig,
} from '../lib/billing/sumit/config';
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

test('rehearse all six checkout and return contracts in memory, without opening checkout', () => {
  const env = fixture();
  const config = resolveSumitConfig(env);
  expect(config.liveCheckoutEnabled).toBe(false);
  expect(config.liveApiEnabled).toBe(false);
  const links = new Set();
  for (const offer of inspectSumitProductionReadiness(env).products) {
    const [plan, billingPeriod] = offer.logicalProductId.split('_');
    const draft = buildSumitCheckoutDraft({
      checkoutId: 'su_offline_rehearsal_' + offer.logicalProductId,
      businessId: 'fixture',
      ownerUserId: 'owner',
      actorUserId: 'owner',
      businessActive: true,
      plan,
      billingPeriod,
      now: 1,
    });
    expect(draft.logicalProductId).toBe(offer.logicalProductId);
    const hostedUrl = config.products[draft.logicalProductId].hostedUrl;
    const link = new URL(buildSumitHostedCheckoutUrl({ hostedUrl, ...draft }));
    expect(link.origin).toBe('https://pay.sumit.co.il');
    expect(link.searchParams.getAll('externalidentifier')).toEqual([
      draft.checkoutId,
    ]);
    expect(link.searchParams.getAll('fixedprice')).toEqual([
      String(offer.amount),
    ]);
    links.add(link.pathname);
  }
  expect(links.size).toBe(6);
  expect(buildSumitReturnUrls(config.webOrigin)).toEqual({
    success: 'https://business.stampaix.com/billing/sumit/success',
    cancel: 'https://business.stampaix.com/billing/sumit/cancel',
  });
});

test.each([
  '%2Fpage',
  'a//b',
])('reject ambiguous production page paths %s', (path) => {
  const result = inspectSumitProductionReadiness(
    fixture((products) => {
      products.pro_yearly.hostedUrl = 'https://pay.sumit.co.il/' + path;
    })
  );
  expect(result.blockers).toContain('SUMIT_PRODUCTION_PAGE_INVALID:pro_yearly');
});

test.each([
  { CONVEX_CLOUD_URL: 'https://aware-llama-850.convex.cloud' },
  { CONVEX_DEPLOYMENT: 'prod:example' },
  { STAMPAIX_ENV: ' Production ' },
])('blocks TEST credentials on a production deployment %j', (target) => {
  const config = resolveSumitConfig(
    fixture(undefined, { SUMIT_ENV: 'test', ...target })
  );
  expect(config.liveApiEnabled).toBe(false);
  expect(config.liveCheckoutEnabled).toBe(false);
  expect(config.missingCheckout).toContain('SUMIT_TEST_FORBIDDEN_IN_PRODUCTION');
});

test('configured DEV checkout remains available on TEST only', () => {
  const target = { CONVEX_CLOUD_URL: 'https://utmost-fennec-280.convex.cloud' };
  const config = resolveSumitConfig(
    fixture(undefined, { ...target, SUMIT_ENV: 'test' })
  );
  expect(config.liveCheckoutEnabled).toBe(true);
  expect(resolveSumitConfig(fixture(undefined, target)).liveApiEnabled).toBe(false);
});

test('server approvals never enable checkout or disclose company settings', () => {
  const env = fixture(null, {
    CONVEX_CLOUD_URL: 'https://aware-llama-850.convex.cloud',
    STAMPAIX_ENV: 'production',
    SUMIT_VERIFIED_COMPANY_ID: '987654321',
    SUMIT_APPROVED_COMPANY_ID: '987654321',
    SUMIT_SETTLEMENT_MODE: 'enabled',
  });
  const result = inspectSumitProductionReadiness(env);
  expect(result.settlementGatePassed).toBe(true);
  expect(result.liveCheckoutEnabled).toBe(false);
  expect(resolveSumitConfig(env).liveApiEnabled).toBe(false);
  expect(JSON.stringify(result)).not.toContain(env.SUMIT_COMPANY_ID);
  expect(JSON.stringify(result)).not.toContain(env.SUMIT_API_KEY);
});
