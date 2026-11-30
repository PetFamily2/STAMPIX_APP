import { type CampaignStateInput, classifyCampaignState } from './campaignState';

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
  return Array.isArray(campaign.channels) &&
    campaign.channels.some((channel) => channel === 'in_app' || channel === 'push');
}

export function getActiveWinbackDays(campaign: CampaignCoverageRow, now: number) {
  const rule = record(campaign.rules);
  if (
    campaign.type !== 'winback' ||
    classifyCampaignState(campaign, { now }).state !== 'recurring' ||
    !hasDeliveryChannel(campaign) ||
    rule?.audience !== 'inactive_days'
  ) return null;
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
      byProgram.set(programId, Math.min(byProgram.get(programId) ?? Infinity, days));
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
      if (lastVisit === undefined || lastMembershipActivity === undefined ||
          !Number.isFinite(lastVisit) || !Number.isFinite(lastMembershipActivity)) continue;
      const days = Math.min(globalDays, byProgram.get(programId) ?? Infinity);
      if (Number.isFinite(days) &&
          args.now - Math.max(lastVisit, lastMembershipActivity) >= days * DAY_MS) {
        covered.add(userId);
      }
    }
  }
  return { configured, coveredCount: covered.size };
}
