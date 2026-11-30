import type { Doc } from '../_generated/dataModel';

export const CAMPAIGN_REVIEW_MIN_COHORT = 20;

// Historical observation, not an uplift estimate. Never automatically change
// campaign content, audience, budget, or promised benefit.
export function recommendCampaignReview(input: {
  run: Pick<Doc<'campaignRuns'>, 'deliveredCount'>;
  measurement: { returnedCustomers14d: number; rewardRedemptions14d: number };
}) {
  const contacted = input.run.deliveredCount;
  const returned = input.measurement.returnedCustomers14d;
  if (!Number.isInteger(contacted) || contacted < 1 ||
      !Number.isInteger(returned) || returned < 0 || returned > contacted) {
    return null;
  }
  const state =
    contacted < CAMPAIGN_REVIEW_MIN_COHORT
      ? ('insufficient_evidence' as const)
      : returned === 0
        ? ('review_message_or_offer' as const)
        : ('observe' as const);
  return {
    state,
    contacted,
    returned,
    redemptions: input.measurement.rewardRedemptions14d,
    observedReturnRate: returned / contacted,
  };
}

// An owner-supplied planning assumption, never calculated revenue or ROI.
// Every incremental visit needs to cover its own variable incentive cost;
// if the offer costs as much as the contribution, no positive margin remains.
export function estimateIncentiveBreakEven(input: {
  contributionPerIncrementalVisit: number;
  incentiveCostPerRedemption: number;
  expectedRedemptions: number;
}) {
  const { contributionPerIncrementalVisit, incentiveCostPerRedemption, expectedRedemptions } = input;
  if (!Number.isFinite(contributionPerIncrementalVisit) ||
      contributionPerIncrementalVisit <= 0 ||
      !Number.isFinite(incentiveCostPerRedemption) ||
      incentiveCostPerRedemption < 0 ||
      !Number.isSafeInteger(expectedRedemptions) || expectedRedemptions < 0) return null;
  const totalCost = incentiveCostPerRedemption * expectedRedemptions;
  const incrementalVisits = Math.ceil(totalCost / contributionPerIncrementalVisit);
  if (!Number.isFinite(totalCost) || !Number.isSafeInteger(incrementalVisits)) return null;
  return { totalCost, incrementalVisits };
}
