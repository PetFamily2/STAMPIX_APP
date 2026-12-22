import { describe, expect, test } from 'bun:test';

import { buildBusinessEntitlementsFromBusiness } from '../entitlements';
import { applyVerifiedBillingEvent } from '../lib/billing/applyVerifiedBillingEvent';
import { mapRevenueCatToCanonicalEvent } from '../lib/billing/canonicalEvent';

const BUSINESS_ID = 'abc123def456ghi789jkl012mno345pq';
const OWNER_ID = 'user_owner';

function createMockCtx(initial = {}) {
  const tableNames = [
    'businesses',
    'subscriptions',
    'revenueCatWebhookEvents',
    'businessBillingAccounts',
    'businessPaidServicePeriods',
    'businessReferralRelationships',
    'businessReferralRewards',
    'businessStaff',
    'staffInvites',
    'staffEvents',
  ];
  const state = Object.fromEntries(
    tableNames.map((tableName) => [
      tableName,
      new Map((initial[tableName] ?? []).map((row) => [row._id, { ...row }])),
    ])
  );
  const rows = (tableName) => Array.from(state[tableName].values());
  const ctx = {
    db: {
      get: async (id) => {
        for (const tableName of tableNames) {
          const row = state[tableName].get(id);
          if (row) {
            return row;
          }
        }
        return null;
      },
      normalizeId: (tableName, id) => (state[tableName]?.has(id) ? id : null),
      insert: async (tableName, doc) => {
        const id = doc._id ?? `${tableName}_${state[tableName].size + 1}`;
        state[tableName].set(id, { _id: id, ...doc });
        return id;
      },
      patch: async (id, patch) => {
        for (const tableName of tableNames) {
          const row = state[tableName].get(id);
          if (row) {
            state[tableName].set(id, { ...row, ...patch });
            return;
          }
        }
        throw new Error(`UNKNOWN_PATCH_TARGET:${id}`);
      },
      query: (tableName) => {
        const buildResult = (filters = []) => {
          const filtered = rows(tableName).filter((row) =>
            filters.every(([field, value]) => row[field] === value)
          );
          return {
            collect: async () => filtered,
            first: async () => filtered[0] ?? null,
          };
        };
        return {
          withIndex: (_indexName, buildIndex) => {
            const filters = [];
            const q = {
              eq(field, value) {
                filters.push([field, value]);
                return q;
              },
            };
            buildIndex(q);
            return buildResult(filters);
          },
          collect: async () => rows(tableName),
          first: async () => rows(tableName)[0] ?? null,
        };
      },
    },
    rows,
  };
  return ctx;
}

function buildBusiness(overrides = {}) {
  const now = Date.now();
  return {
    _id: BUSINESS_ID,
    ownerUserId: OWNER_ID,
    externalId: 'ext',
    name: 'Biz',
    isActive: true,
    createdAt: now,
    updatedAt: now,
    subscriptionPlan: 'starter',
    subscriptionStatus: 'inactive',
    subscriptionStartAt: null,
    subscriptionEndAt: null,
    billingPeriod: null,
    ...overrides,
  };
}

function buildRelationship(overrides = {}) {
  return {
    _id: 'rel_1',
    referrerBusinessId: 'biz_referrer',
    referredBusinessId: BUSINESS_ID,
    status: 'claimed',
    paidMonthsConfirmed: 0,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function accountOf(ctx) {
  return ctx.rows('businessBillingAccounts')[0];
}

function businessOf(ctx) {
  return ctx.rows('businesses')[0];
}

describe('unpaid entitlement defaults', () => {
  test('unpaid Starter mirror state does not grant operational access', () => {
    const business = buildBusiness({
      subscriptionPlan: 'starter',
      subscriptionStatus: 'active',
      billingPeriod: 'monthly',
      subscriptionEndAt: Date.now() + 86_400_000,
    });
    const withoutAccount = buildBusinessEntitlementsFromBusiness(business);
    expect(withoutAccount.plan).toBe('starter');
    expect(withoutAccount.isSubscriptionActive).toBe(false);

    const withInactiveAccount = buildBusinessEntitlementsFromBusiness(
      business,
      Date.now(),
      {
        billingAccount: {
          plan: undefined,
          lastPlan: undefined,
          status: 'inactive',
          billingPeriod: null,
          hasProviderEvidence: false,
          currentPeriodEndAt: null,
        },
      }
    );
    expect(withInactiveAccount.plan).toBe('starter');
    expect(withInactiveAccount.isSubscriptionActive).toBe(false);
    expect(withInactiveAccount.features.marketingHub).toBe(false);
  });
});

describe('canonical billing event mapping', () => {
  test('maps RevenueCat effects without collapsing paid-period or revoke flags', () => {
    const base = {
      eventId: 'evt_map',
      businessId: BUSINESS_ID,
      plan: 'pro',
      billingPeriod: 'monthly',
      purchasedAt: 10,
      expirationAt: 20,
      providerEventAt: 15,
      providerProductId: 'pro_monthly',
      providerSubscriptionId: 'tx_1',
      now: 100,
    };
    const cases = [
      ['INITIAL_PURCHASE', 'initial_payment', true, false],
      ['NON_RENEWING_PURCHASE', 'initial_payment', false, false],
      ['TRIAL_STARTED', 'initial_payment', false, false],
      ['RENEWAL', 'renewal', true, false],
      ['PRODUCT_CHANGE', 'plan_change', false, false],
      ['BILLING_ISSUE', 'billing_issue', false, false],
      ['UNCANCELLATION', 'recovery', false, false],
      ['SUBSCRIPTION_EXTENDED', 'recovery', false, false],
      ['REFUND_REVERSED', 'recovery', false, false],
      ['CANCELLATION', 'cancellation', false, false],
      ['EXPIRATION', 'expiration', false, true],
      ['REFUND', 'refund', false, true],
      ['SUBSCRIPTION_PAUSED', 'pause', false, false],
    ];

    for (const [eventType, eventKind, recordsPaid, revokes] of cases) {
      const event = mapRevenueCatToCanonicalEvent({
        ...base,
        eventType,
      });
      expect(event.eventKind).toBe(eventKind);
      expect(event.recordsPaidServicePeriod).toBe(recordsPaid);
      expect(event.revokesReferral).toBe(revokes);
      expect(event.provider).toBe('revenuecat');
      expect(event).not.toHaveProperty('referralEventType');
      expect(JSON.stringify(event)).not.toContain(eventType);
    }

    expect(
      mapRevenueCatToCanonicalEvent({
        ...base,
        eventType: 'CANCELLATION',
      }).canceledAtAction
    ).toEqual({ kind: 'set', value: 100 });
    expect(
      mapRevenueCatToCanonicalEvent({
        ...base,
        eventType: 'UNCANCELLATION',
      }).canceledAtAction
    ).toEqual({ kind: 'clear' });
    expect(
      mapRevenueCatToCanonicalEvent({
        ...base,
        eventType: 'RENEWAL',
      }).canceledAtAction
    ).toEqual({ kind: 'preserve' });
    expect(
      mapRevenueCatToCanonicalEvent({
        ...base,
        eventType: 'RENEWAL',
      }).revokeAction
    ).toEqual({ kind: 'clear' });
    expect(
      mapRevenueCatToCanonicalEvent({
        ...base,
        eventType: 'REFUND',
      }).revokeAction
    ).toEqual({ kind: 'set', value: 100, reason: 'refund' });
    expect(
      mapRevenueCatToCanonicalEvent({
        ...base,
        eventType: 'BILLING_ISSUE',
        gracePeriodEndAt: 50,
      }).graceAction
    ).toEqual({ kind: 'set', value: 50 });
    expect(
      mapRevenueCatToCanonicalEvent({
        ...base,
        eventType: 'RENEWAL',
      }).graceAction
    ).toEqual({ kind: 'clear' });
    expect(
      mapRevenueCatToCanonicalEvent({
        ...base,
        eventType: 'INITIAL_PURCHASE',
        providerEventAt: undefined,
      }).occurredAt
    ).toBe(100);
  });
});

describe('canonical billing application', () => {
  function canonicalEvent(overrides = {}) {
    return {
      provider: 'revenuecat',
      externalEventId: 'evt_direct',
      businessId: BUSINESS_ID,
      occurredAt: 5_000,
      appliedAt: 5_100,
      eventKind: 'renewal',
      plan: 'pro',
      billingPeriod: 'monthly',
      status: 'active',
      periodStartAt: 5_000,
      periodEndAt: 9_000,
      providerProductId: 'pro_monthly',
      providerSubscriptionId: 'tx_1',
      recordsPaidServicePeriod: true,
      revokesReferral: false,
      canceledAtAction: { kind: 'preserve' },
      revokeAction: { kind: 'clear' },
      graceAction: { kind: 'clear' },
      ...overrides,
    };
  }

  test('writes the billing account and business mirror without provider logs', async () => {
    const ctx = createMockCtx({
      businesses: [buildBusiness()],
      businessBillingAccounts: [
        {
          _id: 'billing_1',
          businessId: BUSINESS_ID,
          ownerUserId: OWNER_ID,
          providerAppUserId: `business:${BUSINESS_ID}`,
          status: 'inactive',
          hasProviderEvidence: false,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });

    const result = await applyVerifiedBillingEvent(ctx, canonicalEvent());

    expect(result).toEqual({
      applied: true,
      businessId: BUSINESS_ID,
      plan: 'pro',
      status: 'active',
    });
    expect(accountOf(ctx)).toMatchObject({
      plan: 'pro',
      status: 'active',
      hasProviderEvidence: true,
      currentPeriodStartAt: 5_000,
      currentPeriodEndAt: 9_000,
      lastProviderEventAt: 5_000,
      lastProviderEventId: 'evt_direct',
      provider: 'revenuecat',
    });
    expect(businessOf(ctx)).toMatchObject({
      subscriptionPlan: 'pro',
      subscriptionStatus: 'active',
      subscriptionEndAt: 9_000,
    });
    expect(ctx.rows('subscriptions')).toHaveLength(0);
    expect(ctx.rows('revenueCatWebhookEvents')).toHaveLength(0);
    expect(ctx.rows('businessPaidServicePeriods')).toHaveLength(0);
  });

  test('stale canonical events do not change stored billing state', async () => {
    const ctx = createMockCtx({
      businesses: [buildBusiness({ subscriptionPlan: 'premium' })],
      businessBillingAccounts: [
        {
          _id: 'billing_1',
          businessId: BUSINESS_ID,
          ownerUserId: OWNER_ID,
          providerAppUserId: 'ba_existing',
          plan: 'premium',
          status: 'active',
          hasProviderEvidence: true,
          lastProviderEventAt: 8_000,
          lastProviderEventId: 'evt_newer',
          currentPeriodEndAt: 12_000,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });

    const result = await applyVerifiedBillingEvent(
      ctx,
      canonicalEvent({
        externalEventId: 'evt_older',
        occurredAt: 7_000,
        plan: 'starter',
      })
    );

    expect(result).toEqual({
      applied: false,
      reason: 'stale_event',
      businessId: BUSINESS_ID,
    });
    expect(accountOf(ctx)).toMatchObject({
      plan: 'premium',
      lastProviderEventId: 'evt_newer',
      currentPeriodEndAt: 12_000,
    });
    expect(businessOf(ctx).subscriptionPlan).toBe('premium');
  });

  test('paid periods follow canonical kind and the records flag', async () => {
    const ctx = createMockCtx({
      businesses: [buildBusiness()],
      businessBillingAccounts: [
        {
          _id: 'billing_1',
          businessId: BUSINESS_ID,
          ownerUserId: OWNER_ID,
          providerAppUserId: 'ba_existing',
          status: 'inactive',
          hasProviderEvidence: false,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      businessReferralRelationships: [buildRelationship()],
    });

    await applyVerifiedBillingEvent(
      ctx,
      canonicalEvent({
        externalEventId: 'evt_plan_change',
        occurredAt: 5_000,
        eventKind: 'plan_change',
        recordsPaidServicePeriod: true,
      })
    );
    expect(ctx.rows('businessPaidServicePeriods')).toHaveLength(0);
    expect(ctx.rows('businessReferralRelationships')[0].status).toBe(
      'qualification_pending'
    );

    await applyVerifiedBillingEvent(
      ctx,
      canonicalEvent({
        externalEventId: 'evt_non_cycle',
        occurredAt: 5_500,
        eventKind: 'initial_payment',
        recordsPaidServicePeriod: false,
      })
    );
    expect(ctx.rows('businessPaidServicePeriods')).toHaveLength(0);
    expect(
      ctx.rows('businessReferralRelationships')[0].subscriptionStartedAt
    ).toBeUndefined();

    await applyVerifiedBillingEvent(
      ctx,
      canonicalEvent({
        externalEventId: 'evt_paid',
        occurredAt: 6_000,
        eventKind: 'initial_payment',
        recordsPaidServicePeriod: true,
      })
    );
    expect(ctx.rows('businessPaidServicePeriods')).toHaveLength(1);
    expect(ctx.rows('businessPaidServicePeriods')[0].idempotencyKey).toBe(
      'paid:evt_paid'
    );
    expect(ctx.rows('businessReferralRelationships')[0].status).toBe(
      'subscription_started'
    );

    await applyVerifiedBillingEvent(
      ctx,
      canonicalEvent({
        externalEventId: 'evt_renew_without_record',
        occurredAt: 6_500,
        eventKind: 'renewal',
        recordsPaidServicePeriod: false,
      })
    );
    expect(ctx.rows('businessPaidServicePeriods')).toHaveLength(1);

    await applyVerifiedBillingEvent(
      ctx,
      canonicalEvent({
        externalEventId: 'evt_renew_paid',
        occurredAt: 7_000,
        eventKind: 'renewal',
        recordsPaidServicePeriod: true,
      })
    );
    expect(ctx.rows('businessPaidServicePeriods')).toHaveLength(2);
    expect(ctx.rows('businessReferralRelationships')[0].status).toBe(
      'qualification_pending'
    );

    await applyVerifiedBillingEvent(
      ctx,
      canonicalEvent({
        externalEventId: 'evt_refund',
        occurredAt: 8_000,
        eventKind: 'refund',
        recordsPaidServicePeriod: true,
        revokesReferral: true,
        status: 'inactive',
        revokeAction: { kind: 'set', value: 8_000, reason: 'refund' },
      })
    );
    expect(ctx.rows('businessPaidServicePeriods')).toHaveLength(2);
    expect(
      ctx
        .rows('businessPaidServicePeriods')
        .every((period) => !period.isRefunded)
    ).toBe(true);
    expect(ctx.rows('businessReferralRelationships')[0].status).toBe('revoked');
  });
});
