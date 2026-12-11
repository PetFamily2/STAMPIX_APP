import { v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import { ensureBusinessOwnerStaff } from '../business';
import {
  ownerActivityPatch,
  programNeedsActivityRestore,
  selectVerifiedBusinesses,
} from '../lib/verifiedActivityRestore';

export const restore = internalMutation({
  args: {
    externalIds: v.array(v.string()),
  },
  handler: async (ctx, { externalIds }) => {
    const now = Date.now();
    const uniqueIds = [...new Set(externalIds)];
    if (uniqueIds.length === 0 || uniqueIds.length > 20) {
      throw new Error('VERIFIED_ACTIVITY_SCOPE_INVALID');
    }
    const businesses = await ctx.db.query('businesses').collect();
    const selected = selectVerifiedBusinesses(businesses, uniqueIds);
    if (selected.length !== uniqueIds.length) {
      throw new Error('VERIFIED_ACTIVITY_BUSINESS_MISMATCH');
    }

    let businessesActivated = 0;
    let staffEnsured = 0;
    let ownersUpdated = 0;
    let programsActivated = 0;
    let cardsActivated = 0;
    const ownerIds = new Map<string, (typeof selected)[number]['ownerUserId']>();

    for (const business of selected) {
      if (business.isActive !== true) {
        await ctx.db.patch(business._id, { isActive: true, updatedAt: now });
        businessesActivated += 1;
      }
      await ensureBusinessOwnerStaff(ctx, business._id, business.ownerUserId, now);
      staffEnsured += 1;
      ownerIds.set(String(business.ownerUserId), business.ownerUserId);

      const programs = await ctx.db
        .query('loyaltyPrograms')
        .withIndex('by_businessId', (q) => q.eq('businessId', business._id))
        .collect();
      for (const program of programs) {
        if (!programNeedsActivityRestore(program)) continue;
        await ctx.db.patch(program._id, {
          isActive: true,
          status: program.status === 'archived' ? program.status : 'active',
          updatedAt: now,
        });
        programsActivated += 1;
      }

      const cards = await ctx.db
        .query('memberships')
        .withIndex('by_businessId', (q) => q.eq('businessId', business._id))
        .collect();
      for (const card of cards) {
        if (card.isActive === true) continue;
        await ctx.db.patch(card._id, { isActive: true, updatedAt: now });
        cardsActivated += 1;
      }
    }

    for (const ownerId of ownerIds.values()) {
      const owner = await ctx.db.get(ownerId);
      if (!owner) throw new Error('VERIFIED_ACTIVITY_OWNER_MISSING');
      const patch = ownerActivityPatch(owner, now);
      if (Object.keys(patch).length === 0) continue;
      await ctx.db.patch(owner._id, { ...patch, updatedAt: now });
      ownersUpdated += 1;
    }

    return {
      businesses: selected.length,
      businessesActivated,
      staffEnsured,
      ownersUpdated,
      programsActivated,
      cardsActivated,
    };
  },
});
