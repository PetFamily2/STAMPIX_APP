import { v } from 'convex/values';
import { internalQuery } from '../_generated/server';

// Internal, aggregate-only reconciliation for a single small migrated business.
// Reject oversized scopes rather than passing off a sample as the full ledger.
export const inspect = internalQuery({
  args: { externalId: v.string() },
  returns: v.object({
    uniqueCustomers: v.number(),
    memberships: v.number(),
    activeMemberships: v.number(),
    outstandingStamps: v.number(),
    stampEvents: v.number(),
    redeems: v.number(),
    stampReversals: v.number(),
    redeemReversals: v.number(),
    otherEvents: v.number(),
    campaigns: v.number(),
    activeDrafts: v.number(),
    activeArchives: v.number(),
    hasPublicJoinId: v.boolean(),
    hasLogoUrl: v.boolean(),
    hasBusinessPhone: v.boolean(),
  }),
  handler: async (ctx, { externalId }) => {
    if (!externalId.trim()) throw new Error('ACTIVITY_SCOPE_REQUIRED');
    const matches = await ctx.db
      .query('businesses')
      .withIndex('by_externalId', (q) => q.eq('externalId', externalId))
      .take(2);
    if (matches.length !== 1) throw new Error('ACTIVITY_SCOPE_AMBIGUOUS');
    const business = matches[0];
    const id = business._id;
    const cards = await ctx.db
      .query('memberships')
      .withIndex('by_businessId', (q) => q.eq('businessId', id))
      .take(501);
    const events = await ctx.db
      .query('events')
      .withIndex('by_businessId', (q) => q.eq('businessId', id))
      .take(1001);
    const campaigns = await ctx.db
      .query('campaigns')
      .withIndex('by_businessId', (q) => q.eq('businessId', id))
      .take(101);
    const programs = await ctx.db
      .query('loyaltyPrograms')
      .withIndex('by_businessId', (q) => q.eq('businessId', id))
      .take(101);
    if (
      cards.length > 500 ||
      events.length > 1000 ||
      campaigns.length > 100 ||
      programs.length > 100
    )
      throw new Error('ACTIVITY_REQUIRES_PAGED_REVIEW');
    const active = cards.filter((row) => row.isActive);
    const counters = {
      stampEvents: 0,
      redeems: 0,
      stampReversals: 0,
      redeemReversals: 0,
      otherEvents: 0,
    };
    for (const event of events) {
      switch (event.type) {
        case 'STAMP_ADDED':
          counters.stampEvents++;
          break;
        case 'REWARD_REDEEMED':
          counters.redeems++;
          break;
        case 'STAMP_REVERTED':
          counters.stampReversals++;
          break;
        case 'REWARD_REDEEM_REVERTED':
          counters.redeemReversals++;
          break;
        default:
          counters.otherEvents++;
      }
    }
    return {
      ...counters,
      uniqueCustomers: new Set(cards.map((row) => row.userId)).size,
      memberships: cards.length,
      activeMemberships: active.length,
      outstandingStamps: active.reduce(
        (sum, row) => sum + row.currentStamps,
        0
      ),
      campaigns: campaigns.length,
      activeDrafts: programs.filter(
        (row) => row.status === 'draft' && row.isActive
      ).length,
      activeArchives: programs.filter(
        (row) =>
          (row.status === 'archived' || row.isArchived === true) && row.isActive
      ).length,
      hasPublicJoinId: Boolean(business.businessPublicId?.trim()),
      hasLogoUrl: Boolean(business.logoUrl?.trim()),
      hasBusinessPhone: Boolean(business.businessPhone?.trim()),
    };
  },
});
