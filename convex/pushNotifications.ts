import { makeFunctionReference } from 'convex/server';
import { v } from 'convex/values';
import type { Id } from './_generated/dataModel';
import {
  internalAction,
  internalMutation,
  mutation,
  query,
} from './_generated/server';
import { requireCurrentUser } from './guards';
import { scheduleWebPush, webPushDeliveryConfigured } from './webPush';

function normalizePushToken(value: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new Error('PUSH_TOKEN_REQUIRED');
  }
  return normalized;
}

// Legacy dispatch claims remain readable. New jobs use only browser push.
const PUSH_CLAIM_TIMEOUT_MS = 15 * 60 * 1000;
const PUSH_OUTBOX_RECOVERY_PAGE_SIZE = 25;
const retireQueuedNativePushRef = makeFunctionReference<'mutation'>(
  'pushNotifications:retireQueuedNativePush'
);
export async function sendPushNotificationToUser(
  ctx: any,
  args: {
    businessId: Id<'businesses'>;
    toUserId: Id<'users'>;
    title: string;
    body: string;
    campaignId?: Id<'campaigns'>;
    dedupeKey?: string;
  }
) {
  const deliveryKey = args.dedupeKey
    ? `event:${args.toUserId}:${args.dedupeKey}`
    : args.campaignId
      ? `campaign:${args.campaignId}:${args.toUserId}`
      : undefined;
  if (deliveryKey) {
    const previous = await ctx.db
      .query('pushDeliveryOutbox')
      .withIndex('by_deliveryKey', (q: any) => q.eq('deliveryKey', deliveryKey))
      .first();
    if (previous) return { queued: false };
  }
  const now = Date.now();
  const outboxId = await ctx.db.insert('pushDeliveryOutbox', {
    businessId: args.businessId,
    campaignId: args.campaignId,
    toUserId: args.toUserId,
    deliveryKey,
    title: args.title,
    body: args.body,
    status: 'skipped',
    outcome: 'native_transport_retired',
    completedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await scheduleWebPush(ctx, args.toUserId, outboxId);
  return { queued: true };
}

export const retireQueuedNativePush = internalMutation({
  args: { outboxId: v.id('pushDeliveryOutbox') },
  handler: async (ctx, { outboxId }) => {
    const job = await ctx.db.get(outboxId);
    if (!job || job.status !== 'pending') return false;
    const now = Date.now();
    await ctx.db.patch(outboxId, {
      status: 'skipped',
      outcome: 'native_transport_retired',
      completedAt: now,
      updatedAt: now,
    });
    return true;
  },
});

// Compatibility target for jobs already in the scheduler at deployment.
// Never send them again, and leave any independent browser work untouched.
export const deliverQueuedPush = internalAction({
  args: { outboxId: v.id('pushDeliveryOutbox') },
  handler: async (ctx, { outboxId }) => {
    await ctx.runMutation(retireQueuedNativePushRef, { outboxId });
    return { status: 'native_transport_retired' as const };
  },
});

// Keep browser recovery independent. An old in-flight native job is still
// marked unknown, never retrospectively treated as unsent or dispatched again.
export const recoverPendingPushOutbox = internalMutation({
  args: {},
  handler: async (ctx) => {
    const pending = await ctx.db
      .query('pushDeliveryOutbox')
      .withIndex('by_status_createdAt', (q) => q.eq('status', 'pending'))
      .take(PUSH_OUTBOX_RECOVERY_PAGE_SIZE);
    for (const job of pending) {
      const now = Date.now();
      await ctx.db.patch(job._id, {
        status: 'skipped',
        outcome: 'native_transport_retired',
        completedAt: now,
        updatedAt: now,
      });
    }
    const stale = await ctx.db
      .query('pushDeliveryOutbox')
      .withIndex('by_status_claimedAt', (q) =>
        q
          .eq('status', 'sending')
          .lte('claimedAt', Date.now() - PUSH_CLAIM_TIMEOUT_MS)
      )
      .take(PUSH_OUTBOX_RECOVERY_PAGE_SIZE);
    for (const job of stale) {
      await ctx.db.patch(job._id, {
        status: 'unknown',
        outcome: 'claim_expired_after_possible_send',
        completedAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
    const webPending = webPushDeliveryConfigured()
      ? await ctx.db
          .query('pushDeliveryOutbox')
          .withIndex('by_web_status_createdAt', (q) =>
            q.eq('webDeliveryStatus', 'pending')
          )
          .take(PUSH_OUTBOX_RECOVERY_PAGE_SIZE)
      : [];
    for (const job of webPending) {
      await ctx.scheduler.runAfter(
        0,
        makeFunctionReference<'action'>('webPushDelivery:send'),
        { userId: job.toUserId, outboxId: job._id }
      );
    }
    const webStale = await ctx.db
      .query('pushDeliveryOutbox')
      .withIndex('by_web_status_claimedAt', (q) =>
        q
          .eq('webDeliveryStatus', 'sending')
          .lte('webClaimedAt', Date.now() - PUSH_CLAIM_TIMEOUT_MS)
      )
      .take(PUSH_OUTBOX_RECOVERY_PAGE_SIZE);
    for (const job of webStale)
      await ctx.db.patch(job._id, { webDeliveryStatus: 'unknown' });
    return {
      scheduled: 0,
      nativeRetired: pending.length,
      unknown: stale.length,
      webScheduled: webPending.length,
      webUnknown: webStale.length,
    };
  },
});

// Old clients cannot enroll new native destinations. Keep the compatibility
// shape during rollout; authenticated opt-out of older destinations still works.
export const registerPushToken = mutation({
  args: {
    token: v.string(),
    platform: v.union(v.literal('ios'), v.literal('android')),
  },
  handler: async (
    ctx
  ): Promise<{ ok: true; pushTokenId: Id<'pushTokens'> }> => {
    await requireCurrentUser(ctx);
    throw new Error('NATIVE_PUSH_RETIRED');
  },
});

export const disablePushToken = mutation({
  args: {
    token: v.string(),
  },
  handler: async (ctx, { token }) => {
    const user = await requireCurrentUser(ctx);
    const normalizedToken = normalizePushToken(token);
    const existing = await ctx.db
      .query('pushTokens')
      .withIndex('by_token', (q: any) => q.eq('token', normalizedToken))
      .first();

    if (!existing || String(existing.userId) !== String(user._id)) {
      return { ok: true };
    }

    await ctx.db.patch(existing._id, {
      isActive: false,
      updatedAt: Date.now(),
    });
    return { ok: true };
  },
});

export const disableAllMyPushTokens = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const tokens = await ctx.db
      .query('pushTokens')
      .withIndex('by_userId', (q: any) => q.eq('userId', user._id))
      .filter((q: any) => q.eq(q.field('isActive'), true))
      .collect();

    const now = Date.now();
    for (const token of tokens) {
      await ctx.db.patch(token._id, {
        isActive: false,
        updatedAt: now,
      });
    }

    return {
      ok: true,
      disabledCount: tokens.length,
    };
  },
});

export const getMyPushTokenState = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const tokens = await ctx.db
      .query('pushTokens')
      .withIndex('by_userId', (q: any) => q.eq('userId', user._id))
      .collect();

    return {
      activeTokenCount: tokens.filter((token) => token.isActive === true)
        .length,
      tokens: tokens.map((token) => ({
        pushTokenId: token._id,
        platform: token.platform,
        isActive: token.isActive,
        lastRegisteredAt: token.lastRegisteredAt,
      })),
    };
  },
});
