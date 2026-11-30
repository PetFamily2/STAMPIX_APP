import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalMutation } from './_generated/server';

const WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const PAGE_SIZE = 16;
const EVENTS_PER_CONTACT = 128;

// The checkpoint and its successor are committed in the same transaction.
export const measurePage = internalMutation({
  args: { runId: v.id('campaignRuns'), page: v.number() },
  returns: v.null(),
  handler: async (ctx, { runId, page }) => {
    const run = await ctx.db.get(runId);
    const progress = run?.managementMeasurement;
    if (
      !run ||
      !progress ||
      progress.state !== 'pending' ||
      progress.page !== page ||
      run.executionKind ||
      run.sentAt === undefined
    )
      return null;
    const { sentAt } = run;
    const batch = await ctx.db
      .query('messageLog')
      .withIndex('by_businessId_createdAt', (q) =>
        q.eq('businessId', run.businessId).eq('createdAt', sentAt)
      )
      .paginate({ cursor: progress.cursor ?? null, numItems: PAGE_SIZE });
    const next = { ...progress };
    const unavailable = async () => {
      await ctx.db.patch(runId, {
        managementMeasurement: {
          ...progress,
          state: 'unavailable',
          cursor: undefined,
        },
      });
      return null;
    };
    for (const log of batch.page) {
      if (
        log.campaignId !== run.campaignId ||
        log.channel !== 'in_app' ||
        log.status !== 'sent'
      )
        continue;
      const contactAt = Math.max(log.createdAt, log._creationTime);
      const closesAt = contactAt + WINDOW_MS;
      if (closesAt > Date.now()) {
        await ctx.scheduler.runAt(
          closesAt,
          internal.managementCampaignMeasurement.measurePage,
          {
            runId,
            page,
          }
        );
        return null;
      }
      const matching = await ctx.db
        .query('messageLog')
        .withIndex('by_campaignId_toUserId_createdAt', (q) =>
          q
            .eq('campaignId', run.campaignId)
            .eq('toUserId', log.toUserId)
            .eq('createdAt', sentAt)
        )
        .take(5);
      if (
        matching.length === 5 ||
        matching.filter(
          (entry) =>
            entry.businessId === run.businessId &&
            entry.channel === 'in_app' &&
            entry.status === 'sent'
        ).length !== 1
      )
        return await unavailable();
      const events = await ctx.db
        .query('events')
        .withIndex('by_businessId_customerUserId_createdAt', (q) =>
          q
            .eq('businessId', run.businessId)
            .eq('customerUserId', log.toUserId)
            .gt('createdAt', contactAt)
            .lte('createdAt', closesAt)
        )
        .take(EVENTS_PER_CONTACT + 1);
      if (events.length > EVENTS_PER_CONTACT) return await unavailable();
      const effective = events.filter(
        (event) =>
          event.reversalEventId === undefined &&
          event.revertsEventId === undefined
      );
      next.contacted++;
      if (effective.some((event) => event.type === 'STAMP_ADDED'))
        next.returned++;
      next.redemptions += effective.filter(
        (event) => event.type === 'REWARD_REDEEMED'
      ).length;
      if (next.contacted > run.deliveredCount) return await unavailable();
    }
    if (batch.isDone) {
      if (next.contacted !== run.deliveredCount) return await unavailable();
      await ctx.db.patch(runId, {
        managementMeasurement: {
          ...next,
          state: 'complete',
          cursor: undefined,
        },
        returnedCustomers14d: next.returned,
        rewardRedemptions14d: next.redemptions,
        summaryStatus: 'ready',
        updatedAt: Date.now(),
      });
      return null;
    }
    await ctx.db.patch(runId, {
      managementMeasurement: {
        ...next,
        cursor: batch.continueCursor,
        page: page + 1,
      },
    });
    await ctx.scheduler.runAfter(
      0,
      internal.managementCampaignMeasurement.measurePage,
      {
        runId,
        page: page + 1,
      }
    );
    return null;
  },
});
