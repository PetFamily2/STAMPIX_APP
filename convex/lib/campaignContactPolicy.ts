import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

const DAY_MS = 24 * 60 * 60 * 1000;
const CONTACT_HISTORY_LIMIT = 64;

// Read both delivery paths in the same mutation as the send/claim. Convex
// conflict detection serializes overlapping writes to these indexed ranges.
// A provider-accepted push has no guaranteed messageLog row, so also consult
// the Smart Manager recipient state. No new external dispatch or reservation.
export async function hasConflictingCampaignContact(
  ctx: Pick<QueryCtx, 'db'>,
  args: {
    businessId: Id<'businesses'>;
    userId: Id<'users'>;
    campaignId: Id<'campaigns'>;
    campaignRunId?: Id<'campaignRuns'>;
    now: number;
    cooldownDays: number;
  }
): Promise<boolean> {
  if (!Number.isFinite(args.cooldownDays) || args.cooldownDays < 0) {
    return true;
  }
  const start = args.now - args.cooldownDays * DAY_MS;
  const logs = await ctx.db
    .query('messageLog')
    .withIndex('by_toUserId_createdAt', (q) =>
      q.eq('toUserId', args.userId).gte('createdAt', start)
    )
    .take(CONTACT_HISTORY_LIMIT + 1);
  // Never assume a truncated history proves eligibility.
  if (logs.length > CONTACT_HISTORY_LIMIT) return true;
  if (
    logs.some(
      (log) =>
        log.businessId === args.businessId &&
        log.campaignId !== undefined &&
        log.campaignId !== args.campaignId
    )
  ) {
    return true;
  }

  const recipients = await ctx.db
    .query('campaignRunRecipients')
    .withIndex('by_businessId_userId', (q) =>
      q.eq('businessId', args.businessId).eq('userId', args.userId)
    )
    .take(CONTACT_HISTORY_LIMIT + 1);
  if (recipients.length > CONTACT_HISTORY_LIMIT) return true;
  return recipients.some((recipient) => {
    if (recipient.campaignRunId === args.campaignRunId) return false;
    // A claim or unresolved retry must finish before another campaign contacts
    // this user. An accepted/ambiguous result is conservative contact evidence.
    if (
      recipient.executionState === 'dispatching' ||
      recipient.executionState === 'retryable'
    )
      return true;
    return (
      (recipient.executionState === 'push_accepted' ||
        recipient.executionState === 'in_app_available' ||
        recipient.providerStatus === 'ambiguous') &&
      (recipient.terminalAt ?? recipient.updatedAt) >= start
    );
  });
}
