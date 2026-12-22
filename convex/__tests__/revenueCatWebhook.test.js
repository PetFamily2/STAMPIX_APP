import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import {
  confirmReferralRewardRedemption,
  prepareReferralRewardRedemption,
} from '../businessReferralEngine';
import * as entitlements from '../entitlements';
import http from '../http';
import { runRegisteredHandler } from '../lib/runRegisteredHandler';
import {
  createSUMITCheckout,
  verifySUMITCheckoutPayment,
} from '../sumitBilling';

const BUSINESS_ID = 'business_test';
const REWARD_ID = 'reward_test';

function context({ rewardStatus = 'earned', alreadyApplied = false } = {}) {
  const rows = {
    user: { _id: 'user', isActive: true },
    [BUSINESS_ID]: { _id: BUSINESS_ID, isActive: true },
    [REWARD_ID]: { beneficiaryBusinessId: BUSINESS_ID, status: rewardStatus },
  };
  return {
    auth: { getUserIdentity: async () => ({ subject: 'user|session' }) },
    db: {
      get: async (id) => rows[id],
      query: (table) => ({
        withIndex: () => ({
          first: async () => {
            if (table === 'businessStaff')
              return { staffRole: 'owner', status: 'active', isActive: true };
            if (table === 'businessReferralRewardRedemptions')
              return alreadyApplied ? { status: 'confirmed' } : null;
            throw new Error('UNEXPECTED_READ');
          },
        }),
      }),
      patch: () => {
        throw new Error('UNEXPECTED_WRITE');
      },
      insert: () => {
        throw new Error('UNEXPECTED_WRITE');
      },
    },
  };
}

describe('retired store billing ingress and outbound rewards', () => {
  test('no webhook is registered and no provider-event write is exported', () => {
    expect(http.lookup('/revenuecat/webhook', 'POST')).toBeNull();
    expect(entitlements.applyRevenueCatWebhookEvent).toBeUndefined();
    expect(existsSync('convex/lib/referrals/redemptionProvider.ts')).toBe(
      false
    );
    const referralEngine = readFileSync(
      'convex/businessReferralEngine.ts',
      'utf8'
    );
    expect(referralEngine).not.toMatch(
      /api\.revenuecat\.com|REVENUECAT_SECRET|promotional_offer/
    );
  });

  test('Apple and Google redemptions fail closed without changing a reward', async () => {
    for (const store of ['apple', 'google']) {
      expect(
        await runRegisteredHandler(prepareReferralRewardRedemption, context(), {
          businessId: BUSINESS_ID,
          rewardId: REWARD_ID,
          store,
        })
      ).toMatchObject({ canRedeem: false, code: 'STORE_REDEMPTION_RETIRED' });
    }
    const args = {
      businessId: BUSINESS_ID,
      rewardId: REWARD_ID,
      monthsConfirmed: 1,
    };
    await expect(
      runRegisteredHandler(confirmReferralRewardRedemption, context(), args)
    ).rejects.toThrow('STORE_REDEMPTION_RETIRED');
    expect(
      await runRegisteredHandler(
        confirmReferralRewardRedemption,
        context({ alreadyApplied: true }),
        args
      )
    ).toEqual({ ok: true, duplicate: true });
  });

  test('SUMIT retains its actions and public client billing writes stay closed', async () => {
    expect(typeof createSUMITCheckout).toBe('function');
    expect(typeof verifySUMITCheckoutPayment).toBe('function');
    await expect(
      runRegisteredHandler(
        entitlements.syncBusinessSubscription,
        {},
        {
          businessId: BUSINESS_ID,
          plan: 'premium',
          status: 'active',
          period: 'yearly',
          provider: 'manual',
        }
      )
    ).rejects.toThrow('SUBSCRIPTION_CLIENT_SYNC_DISABLED');
  });
});
