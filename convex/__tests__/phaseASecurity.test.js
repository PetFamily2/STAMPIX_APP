import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import {
  canStartRevenueCatPurchase,
  evaluateRevenueCatBillingGuard,
  isServerConfirmedPaidEntitlement,
} from '../../lib/subscription/billingGuards';
import { createOrUpdateUser } from '../auth';
import * as debugFunctions from '../debug';
import {
  debugEntitlementConstants,
  syncBusinessSubscription,
} from '../entitlements';
import { addStamp, redeemReward } from '../scanner';
import * as seedFunctions from '../seed';
import * as userFunctions from '../users';
import {
  debugIdentity,
  getById,
  listActive,
  updateProfile,
  updateSubscriptionPlan,
  wipeAllDataHard,
} from '../users';

function expectInternalFunction(fn) {
  expect(typeof fn).toBe('function');
  expect(fn.isInternal).toBe(true);
}

async function expectRejectsWithCode(fn, code) {
  await expect(fn()).rejects.toThrow(code);
}

describe('Phase A production exposure hardening', () => {
  test('seed and debug maintenance functions are internal only', () => {
    for (const [name, fn] of Object.entries(seedFunctions)) {
      expectInternalFunction(fn, `seed.${name}`);
    }

    for (const [name, fn] of Object.entries(debugFunctions)) {
      expectInternalFunction(fn, `debug.${name}`);
    }

    expectInternalFunction(
      debugEntitlementConstants,
      'entitlements.debugEntitlementConstants'
    );
  });

  test('arbitrary user deletion is removed and legacy account wipe functions are internal only', () => {
    expect(userFunctions.remove).toBeUndefined();
    expectInternalFunction(wipeAllDataHard, 'users.wipeAllDataHard');
    expectInternalFunction(getById, 'users.getById');
    expectInternalFunction(listActive, 'users.listActive');
    expectInternalFunction(updateProfile, 'users.updateProfile');
    expectInternalFunction(debugIdentity, 'users.debugIdentity');
  });

  test('legacy scanner write mutations are internal only', () => {
    expectInternalFunction(addStamp, 'scanner.addStamp');
    expectInternalFunction(redeemReward, 'scanner.redeemReward');
  });
});

describe('Phase A client-forgery denials', () => {
  test('public auth helper rejects client-supplied identity linking data', async () => {
    await expectRejectsWithCode(
      () =>
        createOrUpdateUser._handler(
          {},
          {
            existingUserId: 'u_victim',
            provider: 'google',
            profile: { email: 'attacker@example.com' },
          }
        ),
      'PUBLIC_AUTH_LINKING_DISABLED'
    );
  });

  test('user subscription mutation rejects client-forged billing state in production', async () => {
    const previous = process.env.STAMPAIX_ALLOW_MOCK_BILLING;
    process.env.STAMPAIX_ALLOW_MOCK_BILLING = 'true';
    try {
      await expectRejectsWithCode(
        () =>
          updateSubscriptionPlan._handler(
            {},
            {
              plan: 'premium',
              productId: 'forged-product',
              status: 'active',
            }
          ),
        'SUBSCRIPTION_CLIENT_SYNC_DISABLED'
      );
    } finally {
      if (previous === undefined) {
        delete process.env.STAMPAIX_ALLOW_MOCK_BILLING;
      } else {
        process.env.STAMPAIX_ALLOW_MOCK_BILLING = previous;
      }
    }
  });

  test('business subscription mutation rejects client-forged billing state in production', async () => {
    const previous = process.env.STAMPAIX_ALLOW_MOCK_BILLING;
    process.env.STAMPAIX_ALLOW_MOCK_BILLING = 'true';
    try {
      await expectRejectsWithCode(
        () =>
          syncBusinessSubscription._handler(
            {},
            {
              businessId: 'b_target',
              plan: 'premium',
              status: 'active',
              period: 'yearly',
              provider: 'manual',
            }
          ),
        'SUBSCRIPTION_CLIENT_SYNC_DISABLED'
      );
    } finally {
      if (previous === undefined) {
        delete process.env.STAMPAIX_ALLOW_MOCK_BILLING;
      } else {
        process.env.STAMPAIX_ALLOW_MOCK_BILLING = previous;
      }
    }
  });

  test('billing guard is disabled by default without explicit inputs', () => {
    expect(canStartRevenueCatPurchase()).toBe(false);
  });

  test('billing guard requires payment, server billing, config, package, native build, and business identity', () => {
    const enabled = {
      paymentSystemEnabled: true,
      serverAuthoritativeBillingEnabled: true,
      isRevenueCatConfigured: true,
      isExpoGo: false,
      packageId: 'pro_monthly',
      businessAppUserId: 'business:abc123',
    };

    expect(evaluateRevenueCatBillingGuard(enabled)).toMatchObject({
      canStart: true,
    });

    for (const [key, value, code] of [
      ['paymentSystemEnabled', false, 'payment_disabled'],
      ['serverAuthoritativeBillingEnabled', false, 'server_billing_disabled'],
      ['isRevenueCatConfigured', false, 'revenuecat_not_configured'],
      ['isExpoGo', true, 'expo_go'],
      ['packageId', null, 'missing_package'],
      ['businessAppUserId', 'user:abc123', 'invalid_business_identity'],
    ]) {
      expect(
        evaluateRevenueCatBillingGuard({ ...enabled, [key]: value })
      ).toMatchObject({ canStart: false, code });
    }
  });

  test('server entitlement confirmation requires active paid Convex state', () => {
    expect(
      isServerConfirmedPaidEntitlement(
        {
          plan: 'pro',
          effectivePlan: 'pro',
          billingPeriod: 'monthly',
          isSubscriptionActive: true,
        },
        'pro',
        'monthly'
      )
    ).toBe(true);

    expect(
      isServerConfirmedPaidEntitlement(
        {
          plan: 'pro',
          effectivePlan: 'pro',
          billingPeriod: 'monthly',
          isSubscriptionActive: false,
        },
        'pro',
        'monthly'
      )
    ).toBe(false);

    expect(
      isServerConfirmedPaidEntitlement(
        {
          entitlements: { active: { pro: {} } },
        },
        'pro',
        'monthly'
      )
    ).toBe(false);
  });

  test('auth paywall does not expose a native purchase surface', () => {
    const source = readFileSync('app/(auth)/paywall/index.tsx', 'utf8');

    expect(source).not.toContain('purchasePackage');
    expect(source).not.toContain('restorePurchases');
    expect(source).not.toContain('RevenueCatUI');
    expect(source).not.toContain('המשך לרכישה');
    expect(source).not.toContain('שחזור רכישות');
    expect(source).toContain('NativeCompanionRedirect');
    expect(source).not.toContain("safeBack('/(auth)/sign-up')");
  });

  test('native purchase UI components are removed from the store candidate', () => {
    expect(existsSync('components/subscription/UpgradeModal.tsx')).toBe(false);
    expect(
      existsSync('components/subscription/SubscriptionSalesPanel.tsx')
    ).toBe(false);
    expect(existsSync('components/subscription/PlanComparisonTable.tsx')).toBe(
      false
    );
  });

  test('retired client billing cannot grant local premium', () => {
    expect(existsSync('contexts/RevenueCatContext.tsx')).toBe(false);
    const source = readFileSync('app/_layout.tsx', 'utf8');
    expect(source).not.toMatch(/RevenueCatProvider|react-native-purchases/);
  });

  test('business plan onboarding does not expose a RevenueCat purchase entry point', () => {
    const source = readFileSync(
      'app/(auth)/onboarding-business-plan.tsx',
      'utf8'
    );

    expect(source).not.toContain('Purchases.purchasePackage');
    expect(source).not.toContain('RevenueCatUI.presentPaywall');
    expect(source).not.toContain('presentCustomerCenter');
  });
});
