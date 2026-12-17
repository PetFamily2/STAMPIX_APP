import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { internalMutation } from '../_generated/server';
import { programNeedsActivityRestore } from '../lib/verifiedActivityRestore';

// Prior broad recovery is complete. A list of external IDs alone can only
// preview counts. Never infer ownership, grant staff status or revive cards.
export const restore = internalMutation({
  args: {
    externalIds: v.array(v.string()),
    approvedPrograms: v.optional(
      v.array(
        v.object({
          businessId: v.id('businesses'),
          ownerUserId: v.id('users'),
          programId: v.id('loyaltyPrograms'),
          expectedUpdatedAt: v.number(),
        })
      )
    ),
    apply: v.optional(v.boolean()),
  },
  returns: v.object({
    dryRun: v.boolean(),
    businesses: v.number(),
    candidates: v.number(),
    programsActivated: v.number(),
    businessesActivated: v.number(),
    staffEnsured: v.number(),
    ownersUpdated: v.number(),
    cardsActivated: v.number(),
  }),
  handler: async (
    ctx,
    { externalIds, approvedPrograms = [], apply = false }
  ) => {
    if (
      !externalIds.length ||
      externalIds.length > 20 ||
      new Set(externalIds).size !== externalIds.length ||
      externalIds.some((x) => !x.trim() || x !== x.trim()) ||
      approvedPrograms.length > 100 ||
      (apply && !approvedPrograms.length) ||
      new Set(approvedPrograms.map((p) => p.programId)).size !==
        approvedPrograms.length
    ) {
      throw new Error('VERIFIED_ACTIVITY_SCOPE_INVALID');
    }
    const candidates = new Map<
      Id<'loyaltyPrograms'>,
      {
        businessId: Id<'businesses'>;
        ownerUserId: Id<'users'>;
        updatedAt: number;
      }
    >();
    for (const id of externalIds) {
      const matches = await ctx.db
        .query('businesses')
        .withIndex('by_externalId', (q) => q.eq('externalId', id))
        .take(2);
      const business = matches[0];
      if (
        matches.length !== 1 ||
        !business?.isActive ||
        business.closedAt !== undefined ||
        business.permanentDeletionStatus !== undefined ||
        !(await ctx.db.get(business.ownerUserId))?.isActive
      ) {
        throw new Error('VERIFIED_ACTIVITY_BUSINESS_MISMATCH');
      }
      const programs = await ctx.db
        .query('loyaltyPrograms')
        .withIndex('by_businessId', (q) => q.eq('businessId', business._id))
        .take(101);
      if (programs.length > 100)
        throw new Error('VERIFIED_ACTIVITY_REVIEW_LIMIT');
      for (const program of programs) {
        if (programNeedsActivityRestore(program)) {
          candidates.set(program._id, {
            businessId: business._id,
            ownerUserId: business.ownerUserId,
            updatedAt: program.updatedAt,
          });
        }
      }
    }
    for (const item of approvedPrograms) {
      const current = candidates.get(item.programId);
      if (
        !current ||
        current.businessId !== item.businessId ||
        current.ownerUserId !== item.ownerUserId ||
        current.updatedAt !== item.expectedUpdatedAt
      )
        throw new Error('VERIFIED_ACTIVITY_REVIEW_STALE');
    }
    if (apply) {
      const now = Date.now();
      for (const item of approvedPrograms) {
        await ctx.db.patch(item.programId, { isActive: true, updatedAt: now });
      }
    }
    return {
      dryRun: !apply,
      businesses: externalIds.length,
      candidates: candidates.size,
      programsActivated: apply ? approvedPrograms.length : 0,
      businessesActivated: 0,
      staffEnsured: 0,
      ownersUpdated: 0,
      cardsActivated: 0,
    };
  },
});
