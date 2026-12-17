import type { Doc } from '../_generated/dataModel';
import { hashSmartManagerValue } from './smartManagerPolicy';

export const CAMPAIGN_REVIEW_MIN_COHORT = 20;

// Historical observation, not an uplift estimate. Never automatically change
// campaign content, audience, budget, or promised benefit.
export function recommendCampaignReview(input: {
  run: Pick<Doc<'campaignRuns'>, 'deliveredCount'>;
  measurement: { returnedCustomers14d: number; rewardRedemptions14d: number };
}) {
  const contacted = input.run.deliveredCount;
  const returned = input.measurement.returnedCustomers14d;
  if (
    !Number.isInteger(contacted) ||
    contacted < 1 ||
    !Number.isInteger(returned) ||
    returned < 0 ||
    returned > contacted
  ) {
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
// Break-even compares total assumed redemption cost with incremental
// contribution before the incentive. It does not estimate incremental visits.
export function estimateIncentiveBreakEven(input: {
  contributionPerIncrementalVisit: number;
  incentiveCostPerRedemption: number;
  expectedRedemptions: number;
}) {
  const {
    contributionPerIncrementalVisit,
    incentiveCostPerRedemption,
    expectedRedemptions,
  } = input;
  if (
    !Number.isFinite(contributionPerIncrementalVisit) ||
    contributionPerIncrementalVisit <= 0 ||
    !Number.isFinite(incentiveCostPerRedemption) ||
    incentiveCostPerRedemption < 0 ||
    !Number.isSafeInteger(expectedRedemptions) ||
    expectedRedemptions < 0
  )
    return null;
  const totalCost = incentiveCostPerRedemption * expectedRedemptions;
  const incrementalVisits = Math.ceil(
    totalCost / contributionPerIncrementalVisit
  );
  if (!Number.isFinite(totalCost) || !Number.isSafeInteger(incrementalVisits))
    return null;
  return { totalCost, incrementalVisits };
}

// Freeze the actual strategy, not updatedAt (which also changes on delivery).
export function campaignStrategyFingerprint(
  campaign: Pick<
    Doc<'campaigns'>,
    'type' | 'programId' | 'rules' | 'messageTitle' | 'messageBody' | 'channels'
  >
) {
  return hashSmartManagerValue({
    version: 'campaign-strategy-v1',
    type: campaign.type,
    programId: campaign.programId ?? null,
    rules: campaign.rules ?? null,
    messageTitle: campaign.messageTitle ?? '',
    messageBody: campaign.messageBody ?? '',
    channels: campaign.channels ?? [],
  });
}

export function learnFromComparableCampaignCohorts(input: {
  fingerprint: string;
  cohorts: Array<{
    fingerprint?: string;
    contacted: number;
    returned: number;
    recipientIds: string[];
  }>;
}) {
  const seen = new Set<string>();
  let contacted = 0;
  let returned = 0;
  let cohortCount = 0;
  for (const cohort of input.cohorts) {
    if (
      cohort.fingerprint !== input.fingerprint ||
      !Number.isInteger(cohort.contacted) ||
      cohort.contacted < 1 ||
      !Number.isInteger(cohort.returned) ||
      cohort.returned < 0 ||
      cohort.returned > cohort.contacted ||
      new Set(cohort.recipientIds).size !== cohort.contacted ||
      cohort.recipientIds.some((id) => seen.has(id))
    )
      continue;
    for (const id of cohort.recipientIds) seen.add(id);
    contacted += cohort.contacted;
    returned += cohort.returned;
    cohortCount++;
  }
  return {
    cohortCount,
    contacted,
    returned,
    state:
      cohortCount < 2 || contacted < CAMPAIGN_REVIEW_MIN_COHORT
        ? ('insufficient_evidence' as const)
        : returned === 0
          ? ('review_strategy' as const)
          : ('observe' as const),
  };
}

export function buildCampaignInboxSnapshot(
  campaign: Pick<
    Doc<'campaigns'>,
    | 'type'
    | 'programId'
    | 'rules'
    | 'messageTitle'
    | 'messageBody'
    | 'channels'
    | 'title'
  >
) {
  return {
    title: campaign.messageTitle ?? campaign.title ?? 'עדכון חדש מהעסק',
    body: campaign.messageBody ?? 'יש לכם עדכון חדש. היכנסו לצפות בפרטים.',
    campaignStrategyFingerprint: campaignStrategyFingerprint(campaign),
  };
}

// Every delivery in the exact verified cohort must have the same frozen
// strategy. Legacy inbox entries without snapshots cannot authorize learning.
export function readCohortStrategyFingerprint(
  logs: Pick<Doc<'messageLog'>, 'inboxPayload'>[]
) {
  let fingerprint: string | undefined;
  for (const log of logs) {
    const value = log.inboxPayload?.campaignStrategyFingerprint;
    if (
      typeof value !== 'string' ||
      !value.startsWith('sm_sha256_') ||
      (fingerprint !== undefined && fingerprint !== value)
    )
      return undefined;
    fingerprint = value;
  }
  return fingerprint;
}
