import { expect, test } from 'bun:test';
import { inspect } from '../migrations/activityCounts';

const b = {
  _id: 'b',
  externalId: 'business',
  businessPhone: 'private-phone',
  businessPublicId: 'private-id',
};
function run(extra = {}) {
  const data = {
    businesses: [b],
    memberships: [
      {
        businessId: 'b',
        userId: 'private-user',
        currentStamps: 3,
        isActive: true,
      },
      {
        businessId: 'b',
        userId: 'private-user',
        currentStamps: 9,
        isActive: false,
      },
      { businessId: 'c', userId: 'other' },
    ],
    events: [
      'STAMP_ADDED',
      'STAMP_REVERTED',
      'REWARD_REDEEMED',
      'REWARD_REDEEM_REVERTED',
      'OTHER',
    ].map((type) => ({ businessId: 'b', type })),
    loyaltyPrograms: [{ businessId: 'b', isActive: true, status: 'draft' }],
    campaigns: [{ businessId: 'c', message: 'private-message' }],
    ...extra,
  };
  const db = {
    query: (table) => ({
      withIndex: (index, fn) => {
        let rows = data[table];
        fn({
          eq: (k, v) => {
            expect(index).toBe('by_' + k);
            rows = rows.filter((row) => row[k] === v);
          },
        });
        return { take: async (n) => rows.slice(0, n) };
      },
    }),
  };
  return inspect._handler({ db }, { externalId: 'business' });
}
test('counts distinguish customers, memberships, balances, events and reversals without identities', async () => {
  const result = await run();
  expect(result).toEqual({
    uniqueCustomers: 1,
    memberships: 2,
    activeMemberships: 1,
    outstandingStamps: 3,
    stampEvents: 1,
    stampReversals: 1,
    redeems: 1,
    redeemReversals: 1,
    otherEvents: 1,
    campaigns: 0,
    activeDrafts: 1,
    activeArchives: 0,
    hasPublicJoinId: true,
    hasBusinessPhone: true,
    hasLogoUrl: false,
  });
  expect(JSON.stringify(result)).not.toContain('private');
});
test('duplicate external ID and over-limit samples never produce a complete report', async () => {
  await expect(run({ businesses: [b, b] })).rejects.toThrow('AMBIGUOUS');
  await expect(
    run({ events: Array(1001).fill({ businessId: 'b' }) })
  ).rejects.toThrow('PAGED_REVIEW');
});
