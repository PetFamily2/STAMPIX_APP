import type { Doc } from '../_generated/dataModel';

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 14;
export const MANAGEMENT_OUTCOME_COHORT_LIMIT = 200;
export const MANAGEMENT_OUTCOME_DEDUPE_PREFIX =
  'CAMPAIGN_RESULT_READY:observed-v2:';

// Legacy management sends store one in-app log per unique recipient, at the
// frozen run reference time. Actual insertion can be later for paged delivery.
// Only exact, complete cohorts can be measured; no extrapolation or causality.
export function measureManagementCampaignReturns(input: {
  run: Doc<'campaignRuns'>;
  logs: Doc<'messageLog'>[];
  events: Doc<'events'>[];
  now: number;
}) {
  const { run, logs, events, now } = input;
  if (
    run.executionKind === 'smart_manager_v1' ||
    !Number.isFinite(run.sentAt) ||
    !Number.isInteger(run.deliveredCount) ||
    run.deliveredCount < 1 ||
    logs.length > MANAGEMENT_OUTCOME_COHORT_LIMIT
  )
    return null;

  const contacts = new Map<string, number>();
  for (const log of logs) {
    if (
      log.businessId !== run.businessId ||
      log.campaignId !== run.campaignId ||
      log.createdAt !== run.sentAt ||
      log.channel !== 'in_app' ||
      log.status !== 'sent'
    )
      continue;
    const contactAt = Math.max(log.createdAt, log._creationTime);
    if (!Number.isFinite(contactAt) || contacts.has(String(log.toUserId))) {
      return null;
    }
    contacts.set(String(log.toUserId), contactAt);
  }
  if (contacts.size !== run.deliveredCount) return null;
  if (
    [...contacts.values()].some(
      (contactAt) => contactAt + WINDOW_DAYS * DAY_MS > now
    )
  )
    return null;

  const returned = new Set<string>();
  let redemptions = 0;
  for (const event of events) {
    if (
      event.businessId !== run.businessId ||
      !event.customerUserId ||
      event.revertsEventId !== undefined ||
      event.reversalEventId !== undefined
    )
      continue;
    const key = String(event.customerUserId);
    const contactAt = contacts.get(key);
    if (
      contactAt === undefined ||
      event.createdAt <= contactAt ||
      event.createdAt > contactAt + WINDOW_DAYS * DAY_MS
    )
      continue;
    if (event.type === 'STAMP_ADDED') returned.add(key);
    else if (event.type === 'REWARD_REDEEMED') redemptions++;
  }
  return {
    returnedCustomers14d: returned.size,
    rewardRedemptions14d: redemptions,
  };
}
