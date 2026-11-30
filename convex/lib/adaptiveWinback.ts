import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  buildCampaignInboxSnapshot,
  campaignStrategyFingerprint,
} from './campaignStrategyReview';

export const WINBACK_FOLLOW_UP_MS = 14 * 86_400_000;
const OFFER_VALID_MS = 14 * 86_400_000;

export function validateBonusBudget(input: {
  limit: number;
  unitCostAgorot: number;
  budgetAgorot: number;
}) {
  if (
    ![input.limit, input.unitCostAgorot, input.budgetAgorot].every(
      Number.isSafeInteger
    ) ||
    input.limit < 1 ||
    input.limit > 10_000 ||
    input.unitCostAgorot < 1 ||
    input.budgetAgorot < 1 ||
    input.budgetAgorot > 100_000_000 ||
    input.limit * input.unitCostAgorot > input.budgetAgorot
  ) {
    throw new Error('INVALID_CAMPAIGN_BONUS_BUDGET');
  }
}

export function bonusGrantKey(
  businessId: Id<'businesses'>,
  programId: Id<'loyaltyPrograms'>
) {
  return `adaptive-winback-stamp-v1:${businessId}:${programId}`;
}

type BonusGrant = {
  version: 1;
  expiresAt: number;
  redeemedEventId?: Id<'events'>;
  productName?: string;
  programId?: Id<'loyaltyPrograms'>;
  redeemedAt?: number;
  redeemedBy?: Id<'users'>;
};

export function readBonusGrant(log: Doc<'messageLog'>): BonusGrant | null {
  const grant = log.inboxPayload?.adaptiveWinbackBonus;
  return log.channel === 'in_app' &&
    log.status === 'sent' &&
    log.campaignId &&
    grant?.version === 1 &&
    Number.isFinite(grant.expiresAt)
    ? grant
    : null;
}

export async function findScannerBonus(
  ctx: Pick<MutationCtx, 'db'>,
  input: {
    businessId: Id<'businesses'>;
    programId: Id<'loyaltyPrograms'>;
    userId: Id<'users'>;
    now: number;
  }
) {
  const log = await latestProgramBonus(ctx, input);
  const grant = log && readBonusGrant(log);
  return log &&
    grant &&
    !grant.productName &&
    !grant.redeemedEventId &&
    grant.expiresAt > input.now
    ? { log, grant }
    : null;
}

export async function latestProgramBonus(
  ctx: Pick<QueryCtx, 'db'>,
  input: {
    businessId: Id<'businesses'>;
    programId: Id<'loyaltyPrograms'>;
    userId: Id<'users'>;
  }
) {
  const log = await ctx.db
    .query('messageLog')
    .withIndex('by_toUserId_dedupeKey', (q) =>
      q
        .eq('toUserId', input.userId)
        .eq('dedupeKey', bonusGrantKey(input.businessId, input.programId))
    )
    .order('desc')
    .first();
  return log?.businessId === input.businessId ? log : null;
}

export async function recordScannerBonus(
  ctx: Pick<MutationCtx, 'db'>,
  bonus: NonNullable<Awaited<ReturnType<typeof findScannerBonus>>>,
  eventId: Id<'events'>
) {
  await ctx.db.patch(bonus.log._id, {
    inboxPayload: {
      ...bonus.log.inboxPayload,
      adaptiveWinbackBonus: { ...bonus.grant, redeemedEventId: eventId },
    },
  });
}

export async function undoScannerBonus(
  ctx: Pick<MutationCtx, 'db'>,
  event: Doc<'events'>
) {
  if (event.type !== 'STAMP_ADDED' || !event.customerUserId || !event.programId)
    return;
  const rawId = event.metadata?.adaptiveWinbackBonusLogId;
  if (typeof rawId !== 'string') return;
  const id = ctx.db.normalizeId('messageLog', rawId);
  const log = id ? await ctx.db.get(id) : null;
  const grant = log && readBonusGrant(log);
  if (
    !log ||
    !grant ||
    log.businessId !== event.businessId ||
    log.toUserId !== event.customerUserId ||
    grant.redeemedEventId !== event._id ||
    log.dedupeKey !== bonusGrantKey(event.businessId, event.programId)
  )
    return;
  const { expiresAt, version } = grant;
  await ctx.db.patch(log._id, {
    inboxPayload: {
      ...log.inboxPayload,
      adaptiveWinbackBonus: { expiresAt, version },
    },
  });
}

export async function issueApprovedWinbackBonus(
  ctx: MutationCtx,
  campaign: Doc<'campaigns'>,
  userId: Id<'users'>,
  now: number,
  issued: number
) {
  const approval = campaign.adaptiveWinback;
  if (
    !approval?.enabled ||
    !campaign.programId ||
    issued >= approval.limit ||
    approval.fingerprint !== campaignStrategyFingerprint(campaign)
  )
    return null;
  const program = await ctx.db.get(campaign.programId);
  if (
    !program ||
    program.businessId !== campaign.businessId ||
    !program.isActive ||
    program.isArchived ||
    (program.status && program.status !== 'active')
  )
    return null;
  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_userId_programId', (q) =>
      q.eq('userId', userId).eq('programId', campaign.programId!)
    )
    .first();
  if (
    !membership?.isActive ||
    membership.businessId !== campaign.businessId ||
    (!approval.productName && membership.currentStamps + 2 > program.maxStamps)
  )
    return null;
  const existing = await latestProgramBonus(ctx, {
    businessId: campaign.businessId,
    programId: campaign.programId,
    userId,
  });
  const grant = existing && readBonusGrant(existing);
  if (grant && grant.expiresAt > now) return null;
  const expiresAt = now + OFFER_VALID_MS;
  const expiration = new Intl.DateTimeFormat('he-IL', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Jerusalem',
  }).format(expiresAt);
  const messageBody = approval.productName
    ? `מחכה לכם בעסק: ${approval.productName}. הציגו הודעה זו לצוות. ההטבה אישית וחד־פעמית עד ${expiration}.`
    : `בביקור הבא תקבלו חותמת נוספת בכרטיסייה של המועדון שנבחרה לקמפיין, כל עוד נותר מקום לשתי חותמות. ההטבה אישית וזמינה עד ${expiration}.`;
  const inbox = buildCampaignInboxSnapshot({ ...campaign, messageBody });
  return {
    dedupeKey: bonusGrantKey(campaign.businessId, campaign.programId),
    inboxPayload: {
      ...inbox,
      adaptiveWinbackBonus: {
        version: 1 as const,
        expiresAt,
        ...(approval.productName
          ? { productName: approval.productName, programId: campaign.programId }
          : {}),
      },
    },
  };
}
