import { describe, expect, test } from 'bun:test';
import { measureManagementCampaignReturns } from '../lib/campaignObservedReturns';

const day = 24 * 60 * 60 * 1000;
const sentAt = 100 * day;
const run = {
  businessId: 'business_a',
  campaignId: 'campaign_a',
  sentAt,
  deliveredCount: 2,
};
const log = (user, extra = {}) => ({
  businessId: run.businessId,
  campaignId: run.campaignId,
  createdAt: sentAt,
  _creationTime: sentAt,
  toUserId: user,
  channel: 'in_app',
  status: 'sent',
  ...extra,
});
const event = (user, extra = {}) => ({
  businessId: run.businessId,
  customerUserId: user,
  type: 'STAMP_ADDED',
  createdAt: sentAt + day,
  ...extra,
});

describe('management campaign observed returns', () => {
  test('counts only exact contacted recipients and effective post-contact events', () => {
    const result = measureManagementCampaignReturns({
      run,
      logs: [log('a'), log('b')],
      events: [
        event('a'),
        event('a'),
        event('b', { reversalEventId: 'undo' }),
        event('c'),
        event('a', { type: 'REWARD_REDEEMED' }),
        event('b', { type: 'REWARD_REDEEMED', businessId: 'other' }),
      ],
      now: sentAt + 15 * day,
    });
    expect(result).toEqual({
      returnedCustomers14d: 1,
      rewardRedemptions14d: 1,
    });
  });

  test('does not invent a summary when the cohort is partial or duplicated', () => {
    for (const logs of [[log('a')], [log('a'), log('a')]]) {
      expect(
        measureManagementCampaignReturns({
          run,
          logs,
          events: [],
          now: sentAt + 15 * day,
        })
      ).toBeNull();
    }
  });

  test('waits for the full window after the actual last insertion', () => {
    const logs = [log('a'), log('b', { _creationTime: sentAt + day })];
    expect(
      measureManagementCampaignReturns({
        run,
        logs,
        events: [],
        now: sentAt + 14 * day,
      })
    ).toBeNull();
    expect(
      measureManagementCampaignReturns({
        run,
        logs,
        events: [event('b')],
        now: sentAt + 15 * day,
      })
    ).toEqual({ returnedCustomers14d: 0, rewardRedemptions14d: 0 });
  });

  test('does not treat prepared Smart Manager delivery as legacy logs', () => {
    expect(
      measureManagementCampaignReturns({
        run: { ...run, executionKind: 'smart_manager_v1' },
        logs: [log('a'), log('b')],
        events: [],
        now: sentAt + 15 * day,
      })
    ).toBeNull();
  });
});
