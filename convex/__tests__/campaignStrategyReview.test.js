import { describe, expect, test } from 'bun:test';
import { recommendCampaignReview, estimateIncentiveBreakEven } from '../lib/campaignStrategyReview';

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
    expect(review(20, 4)).toMatchObject({ state: 'observe', observedReturnRate: 0.2 });
  });
  test('owner-assumption break even excludes invented revenue', () => {
    expect(estimateIncentiveBreakEven({
      contributionPerIncrementalVisit: 12,
      incentiveCostPerRedemption: 5,
      expectedRedemptions: 10,
    })).toEqual({ totalCost: 50, incrementalVisits: 5 });
    expect(estimateIncentiveBreakEven({
      contributionPerIncrementalVisit: 0,
      incentiveCostPerRedemption: 5,
      expectedRedemptions: 10,
    })).toBeNull();
  });
});
