import { describe, expect, test } from 'bun:test';
import {
  buildCampaignInboxSnapshot,
  campaignStrategyFingerprint,
  estimateIncentiveBreakEven,
  learnFromComparableCampaignCohorts,
  readCohortStrategyFingerprint,
  recommendCampaignReview,
} from '../lib/campaignStrategyReview';

describe('campaign strategy review', () => {
  const review = (deliveredCount, returnedCustomers14d) =>
    recommendCampaignReview({
      run: { deliveredCount },
      measurement: { returnedCustomers14d, rewardRedemptions14d: 0 },
    });

  test('no escalation recommendation from small or invalid samples', () => {
    expect(review(5, 0).state).toBe('insufficient_evidence');
    expect(review(5, 6)).toBeNull();
  });
  test('zero returns in a mature cohort prompts review, not automatic escalation', () => {
    expect(review(20, 0).state).toBe('review_message_or_offer');
    expect(review(20, 4)).toMatchObject({
      state: 'observe',
      observedReturnRate: 0.2,
    });
  });
  test('owner-assumption break even excludes invented revenue', () => {
    expect(
      estimateIncentiveBreakEven({
        contributionPerIncrementalVisit: 12,
        incentiveCostPerRedemption: 5,
        expectedRedemptions: 10,
      })
    ).toEqual({ totalCost: 50, incrementalVisits: 5 });
    expect(
      estimateIncentiveBreakEven({
        contributionPerIncrementalVisit: 0,
        incentiveCostPerRedemption: 5,
        expectedRedemptions: 10,
      })
    ).toBeNull();
  });
});

test('learning compares only the same frozen strategy and disjoint customer cohorts', () => {
  const campaign = {
    type: 'winback',
    rules: { audience: 'inactive_days', daysInactive: 30 },
    messageBody: 'return',
    channels: ['in_app'],
  };
  const fingerprint = campaignStrategyFingerprint(campaign);
  const changed = campaignStrategyFingerprint({
    ...campaign,
    messageBody: 'different',
  });
  expect(changed).not.toBe(fingerprint);
  const cohort = (prefix, key = fingerprint) => ({
    fingerprint: key,
    contacted: 10,
    returned: 0,
    recipientIds: Array.from({ length: 10 }, (_, i) => prefix + i),
  });
  expect(
    learnFromComparableCampaignCohorts({
      fingerprint,
      cohorts: [cohort('a'), cohort('a'), cohort('b', changed)],
    })
  ).toMatchObject({ cohortCount: 1, state: 'insufficient_evidence' });
  expect(
    learnFromComparableCampaignCohorts({
      fingerprint,
      cohorts: [cohort('a'), cohort('b')],
    })
  ).toMatchObject({ cohortCount: 2, contacted: 20, state: 'review_strategy' });
});

test('inbox snapshots freeze actual message and only homogeneous cohorts qualify', () => {
  const campaign = {
    type: 'winback',
    messageTitle: 'Original',
    messageBody: 'Return',
    channels: ['in_app'],
  };
  const first = buildCampaignInboxSnapshot(campaign);
  const changed = buildCampaignInboxSnapshot({
    ...campaign,
    messageBody: 'Changed',
  });
  expect(first.body).toBe('Return');
  expect(
    readCohortStrategyFingerprint([
      { inboxPayload: first },
      { inboxPayload: first },
    ])
  ).toBe(campaignStrategyFingerprint(campaign));
  expect(
    readCohortStrategyFingerprint([
      { inboxPayload: first },
      { inboxPayload: changed },
    ])
  ).toBeUndefined();
  expect(
    readCohortStrategyFingerprint([{ inboxPayload: first }, {}])
  ).toBeUndefined();
});
