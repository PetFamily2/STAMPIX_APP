import {
  type CampaignStateInput,
  classifyCampaignState,
} from './campaignState';

const DAY_MS = 24 * 60 * 60 * 1000;

type CampaignCoverageRow = CampaignStateInput & {
  businessId?: unknown;
  programId?: unknown;
  type?: unknown;
  rules?: unknown;
  channels?: unknown;
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function positiveDays(value: unknown) {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 365
    ? value
    : null;
}

function hasDeliveryChannel(campaign: CampaignCoverageRow) {
  return (
    Array.isArray(campaign.channels) &&
    campaign.channels.some(
      (channel) => channel === 'in_app' || channel === 'push'
    )
  );
}

export function getActiveWinbackDays(
  campaign: CampaignCoverageRow,
  now: number
) {
  const rule = record(campaign.rules);
  if (
    campaign.type !== 'winback' ||
    classifyCampaignState(campaign, { now }).state !== 'recurring' ||
    !hasDeliveryChannel(campaign) ||
    rule?.audience !== 'inactive_days'
  )
    return null;
  return positiveDays(rule.daysInactive);
}

// Configuration coverage is not a delivery receipt and never changes the
// measured inactivity count. Match the management campaign's day and program
// scope, using the same membership activity fallback plus the last real visit.
export function getConfiguredWinbackCoverage(args: {
  businessId: string;
  now: number;
  campaigns: CampaignCoverageRow[];
  activeProgramIds: ReadonlySet<string>;
  activeMemberships: ReadonlyArray<{
    userId: unknown;
    programId: unknown;
    lastStampAt?: number;
    updatedAt?: number;
    createdAt?: number;
  }>;
  atRiskLastVisitByCustomer: ReadonlyMap<string, number>;
}) {
  let globalDays = Infinity;
  const byProgram = new Map<string, number>();
  for (const campaign of args.campaigns) {
    if (String(campaign.businessId) !== args.businessId) continue;
    const days = getActiveWinbackDays(campaign, args.now);
    if (days === null) continue;
    if (campaign.programId == null) {
      globalDays = Math.min(globalDays, days);
    } else {
      const programId = String(campaign.programId);
      if (!args.activeProgramIds.has(programId)) continue;
      byProgram.set(
        programId,
        Math.min(byProgram.get(programId) ?? Infinity, days)
      );
    }
  }
  const configured = Number.isFinite(globalDays) || byProgram.size > 0;
  const covered = new Set<string>();
  if (configured) {
    for (const membership of args.activeMemberships) {
      const programId = String(membership.programId);
      if (!args.activeProgramIds.has(programId)) continue;
      const userId = String(membership.userId);
      const lastVisit = args.atRiskLastVisitByCustomer.get(userId);
      const lastMembershipActivity =
        membership.lastStampAt ?? membership.updatedAt ?? membership.createdAt;
      if (
        lastVisit === undefined ||
        lastMembershipActivity === undefined ||
        !Number.isFinite(lastVisit) ||
        !Number.isFinite(lastMembershipActivity)
      )
        continue;
      const days = Math.min(globalDays, byProgram.get(programId) ?? Infinity);
      if (
        Number.isFinite(days) &&
        args.now - Math.max(lastVisit, lastMembershipActivity) >= days * DAY_MS
      ) {
        covered.add(userId);
      }
    }
  }
  return { configured, coveredCount: covered.size };
}

type CreationTarget = 'first' | 'winback' | 'welcome';

export function storedCampaignCreationTarget(
  stateKey: string
): CreationTarget | null {
  switch (stateKey) {
    case 'LOW_BEHAVIORAL_SIGNAL':
    case 'LOW_FEATURE_ADOPTION':
      return 'first';
    case 'ACTIVITY_DROP':
    case 'INACTIVE_CUSTOMERS_HIGH':
      return 'winback';
    case 'NO_WELCOME_CAMPAIGN':
    case 'MISSING_NEW_CUSTOMER_FOLLOWUP':
      return 'welcome';
    default:
      return null;
  }
}

type CampaignRunCoverageRow = {
  campaignId?: unknown;
  campaignType?: unknown;
  sentAt?: number;
};

// Revalidate the *creation action*, not the underlying business health signal.
// A draft is not a sent campaign, but creation is no longer the next step.
// A scoped definition must not cover an unrelated program.
export function isStoredCampaignCreationStillNeeded(args: {
  stateKey: string;
  campaigns: Array<CampaignCoverageRow & { _id?: unknown }>;
  runs?: CampaignRunCoverageRow[];
  activeProgramIds: string[];
  targetProgramId?: unknown;
  now: number;
  sourceComplete?: boolean;
}) {
  const target = storedCampaignCreationTarget(args.stateKey);
  if (!target) return true;
  if (args.sourceComplete === false || args.activeProgramIds.length === 0)
    return false;
  const targetProgramId =
    args.targetProgramId == null ? null : String(args.targetProgramId);
  if (
    targetProgramId !== null &&
    !args.activeProgramIds.includes(targetProgramId)
  )
    return false;
  const sentRuns = (args.runs ?? []).filter(
    (run) =>
      typeof run.sentAt === 'number' &&
      Number.isFinite(run.sentAt) &&
      run.sentAt <= args.now
  );
  const sentIds = new Set(sentRuns.map((run) => String(run.campaignId)));
  if (target === 'first' && sentRuns.length > 0) return false;
  if (
    target === 'welcome' &&
    sentRuns.some(
      (run) =>
        run.campaignType === 'welcome' &&
        (args.stateKey === 'NO_WELCOME_CAMPAIGN' ||
          Number(run.sentAt) >= args.now - 45 * DAY_MS)
    )
  )
    return false;

  const matching = args.campaigns.filter((campaign) => {
    const state = classifyCampaignState(campaign, {
      now: args.now,
      hasPersistedCompletionEvidence: sentIds.has(String(campaign._id)),
    }).state;
    if (state === 'archived' || state === 'inconsistent') return false;
    if (target === 'first') return true;
    if (state !== 'draft' && state !== 'recurring') return false;
    if (campaign.type !== target || !hasDeliveryChannel(campaign)) return false;
    const rule = record(campaign.rules);
    return target === 'winback'
      ? rule?.audience === 'inactive_days' &&
          positiveDays(rule.daysInactive) !== null
      : rule?.audience === 'new_customers' &&
          positiveDays(rule.joinedWithinDays) !== null;
  });
  if (target === 'first') return matching.length === 0;
  if (matching.some((campaign) => campaign.programId == null)) return false;
  const coveredPrograms = new Set(
    matching.map((campaign) => String(campaign.programId))
  );
  return targetProgramId !== null
    ? !coveredPrograms.has(targetProgramId)
    : !args.activeProgramIds.every((programId) =>
        coveredPrograms.has(programId)
      );
}
