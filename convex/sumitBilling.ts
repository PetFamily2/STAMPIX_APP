import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
  query,
} from './_generated/server';
import {
  isBusinessPermanentDeletionInProgress,
  requireActorHasBusinessCapability,
  requireCurrentUser,
} from './guards';
import {
  ensureBusinessBillingAccount,
  getBillingAccountForBusiness,
} from './lib/billing/accounts';
import { applyVerifiedBillingEvent } from './lib/billing/applyVerifiedBillingEvent';
import { hasOperationalAccessFromStatus } from './lib/billing/lifecycle';
import type {
  BillingPeriod,
  BusinessPlan,
} from './lib/billing/productionContract';
import {
  getCanonicalSubscriptionPrice,
  isBillingPeriod,
  isBusinessPlan,
  isLogicalSubscriptionProductId,
} from './lib/billing/productionContract';
import {
  assertSumitCheckoutCanHost,
  buildSumitCheckoutDraft,
  buildSumitHostedCheckoutUrl,
  SUMIT_CHECKOUT_TTL_MS,
  sumitAmountsMatch,
  toSumitHostedCheckoutClientResult,
} from './lib/billing/sumit/checkout';
import {
  buildSumitReturnUrls,
  resolveSumitConfig,
  type SumitConfig,
  sumitConfigErrorCode,
} from './lib/billing/sumit/config';
import {
  mapSumitCancellation,
  mapVerifiedSumitPaymentEvidence,
  mapVerifiedSumitRefund,
} from './lib/billing/sumit/mapToCanonical';
import { inspectSumitProductionReadiness } from './lib/billing/sumit/productionPreflight';
import {
  buildSumitCancelRecurringBody,
  classifySumitSweepResult,
  compareSumitRecurringSnapshot,
  completeSumitCheckoutPaymentEvidence,
  completeSumitReceiptFromDetail,
  fetchSumitDocumentMetadata,
  fetchSumitPayment,
  fetchSumitPayments,
  fetchSumitRecurringItems,
  parseSumitAck,
  type SumitTransport,
  sumitJsonRequest,
} from './lib/billing/sumit/providerClient';
import {
  BILLING_REMINDER_MAX_ATTEMPTS,
  BILLING_REMINDER_RETRY_MS,
  type BillingReminderStageDay,
  billingReminderDedupeKey,
  buildBillingReminderEmail,
  resolveBillingReminderStage,
} from './lib/billing/sumit/reminders';
import {
  type NormalizedSumitPayment,
  type NormalizedSumitRecurringItem,
  sumitCancellationEventId,
  sumitPaymentEventId,
  verifySumitCancellationEvidence,
  verifySumitPaymentEvidence,
  verifySumitRefundEvidence,
} from './lib/billing/sumit/verify';
import { assertBusinessActivationAccepted } from './lib/billing/webActivation';
import { generateOpaqueToken } from './lib/ids';

const AUTH_ERRORS = new Set([
  'NOT_AUTHENTICATED',
  'NOT_AUTHORIZED',
  'BUSINESS_NOT_FOUND',
  'BUSINESS_CLOSED',
  'BUSINESS_PERMANENT_DELETION_IN_PROGRESS',
]);

const MINUTE_MS = 60_000;
const SUMIT_CHECKOUT_RETRY_DELAYS = [1, 4, 10, 30, 75].map(
  (minutes) => minutes * MINUTE_MS
);
const SUMIT_CHECKOUT_LOOKUP_WINDOW = 24 * 60 * MINUTE_MS;

function rethrowAuth(error: unknown): void {
  if (error instanceof Error && AUTH_ERRORS.has(error.message)) {
    throw error;
  }
}

function sumitErrorCode(error: unknown): string {
  rethrowAuth(error);
  if (error instanceof Error && error.message.startsWith('SUMIT_')) {
    return error.message;
  }
  return 'SUMIT_PROVIDER_ERROR';
}

function asPlan(value: unknown): BusinessPlan | null {
  return isBusinessPlan(value) ? value : null;
}

function asPeriod(value: unknown): BillingPeriod | null {
  return isBillingPeriod(value) ? value : null;
}

function definedString(value: string | null | undefined): string | undefined {
  return value ? value : undefined;
}

function httpsOrUndefined(
  value: string | null | undefined
): string | undefined {
  if (!value) {
    return undefined;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function withoutUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined)
  ) as T;
}

function configuredProduct(config: SumitConfig, logicalProductId: unknown) {
  return isLogicalSubscriptionProductId(logicalProductId)
    ? config.products[logicalProductId]
    : undefined;
}

async function requireSumitOwner(
  ctx: QueryCtx | MutationCtx,
  businessId: Id<'businesses'>
) {
  const user = await requireCurrentUser(ctx);
  await requireActorHasBusinessCapability(
    ctx,
    businessId,
    'manage_subscription'
  );
  const business = await ctx.db.get(businessId);
  if (!business) {
    throw new Error('BUSINESS_NOT_FOUND');
  }
  if (String(business.ownerUserId) !== String(user._id)) {
    throw new Error('NOT_AUTHORIZED');
  }
  return { user, business };
}

async function getCheckoutIntent(ctx: any, checkoutId: string) {
  return await ctx.db
    .query('sumitCheckoutIntents')
    .withIndex('by_checkoutId', (q: any) => q.eq('checkoutId', checkoutId))
    .first();
}

async function findProviderEvent(ctx: any, externalEventId: string) {
  return await ctx.db
    .query('sumitProviderEvents')
    .withIndex('by_externalEventId', (q: any) =>
      q.eq('externalEventId', externalEventId)
    )
    .first();
}

export async function createSUMITCheckoutRecord(
  ctx: any,
  args: {
    actorUserId: Id<'users'>;
    businessId: Id<'businesses'>;
    plan: unknown;
    billingPeriod: unknown;
    browserAmount?: unknown;
    browserCurrency?: unknown;
    now?: number;
    checkoutId?: string;
  }
) {
  const business = await ctx.db.get(args.businessId);
  if (!business) {
    throw new Error('BUSINESS_NOT_FOUND');
  }
  if (business.ownerUserId !== args.actorUserId) {
    throw new Error('NOT_AUTHORIZED');
  }
  if (isBusinessPermanentDeletionInProgress(business)) {
    throw new Error('BUSINESS_PERMANENT_DELETION_IN_PROGRESS');
  }
  await assertBusinessActivationAccepted(ctx, args.actorUserId, business._id);
  const now = args.now ?? Date.now();
  const billingAccount = await getBillingAccountForBusiness(ctx, business._id);
  if (
    billingAccount &&
    hasOperationalAccessFromStatus({
      status: billingAccount.status ?? 'inactive',
      hasProviderEvidence: billingAccount.hasProviderEvidence === true,
      currentPeriodEndAt: billingAccount.currentPeriodEndAt ?? null,
      gracePeriodEndAt: billingAccount.gracePeriodEndAt ?? null,
      entitlementRevokedAt: billingAccount.entitlementRevokedAt ?? null,
      now,
    })
  ) {
    throw new Error('SUMIT_ACTIVE_SUBSCRIPTION_EXISTS');
  }
  assertTestAccount(billingAccount);
  const draft = buildSumitCheckoutDraft({
    checkoutId: args.checkoutId ?? `su_${generateOpaqueToken(24)}`,
    businessId: business._id,
    ownerUserId: business.ownerUserId,
    actorUserId: args.actorUserId,
    businessActive: business.isActive === true,
    plan: args.plan,
    billingPeriod: args.billingPeriod,
    browserAmount: args.browserAmount,
    browserCurrency: args.browserCurrency,
    now,
  });
  const existing = await getCheckoutIntent(ctx, draft.checkoutId);
  if (existing) {
    throw new Error('SUMIT_CHECKOUT_ID_CONFLICT');
  }
  // Read and insert in the same mutation so competing tabs cannot both win.
  const recent = await ctx.db
    .query('sumitCheckoutIntents')
    .withIndex('by_businessId_createdAt', (q: any) =>
      q
        .eq('businessId', business._id)
        .gt('createdAt', now - SUMIT_CHECKOUT_TTL_MS)
    )
    .collect();
  if (
    recent.some(
      (row: any) =>
        row.expiresAt > now &&
        (row.status === 'pending' || row.status === 'hosted_checkout_created')
    )
  ) {
    throw new Error('SUMIT_CHECKOUT_PAYMENT_PENDING');
  }
  await ensureBusinessBillingAccount(ctx, {
    businessId: business._id,
    ownerUserId: business.ownerUserId,
    now,
  });
  const id = await ctx.db.insert('sumitCheckoutIntents', {
    checkoutId: draft.checkoutId,
    businessId: business._id,
    ownerUserId: business.ownerUserId,
    plan: draft.plan,
    billingPeriod: draft.billingPeriod,
    logicalProductId: draft.logicalProductId,
    amount: draft.amount,
    currency: draft.currency,
    status: draft.status,
    createdAt: draft.createdAt,
    expiresAt: draft.expiresAt,
    updatedAt: draft.updatedAt,
  });
  return { ...draft, _id: id };
}

async function recordIgnoredSumitPayment(
  ctx: any,
  args: {
    externalEventId: string;
    intent: any;
    paymentId: string;
    customerId: string;
    recurringId?: string | null;
    documentId?: string | null;
    amount: number;
    currency: string;
    providerProductId: string;
    occurredAt: number;
    reason: string;
    now: number;
  }
) {
  await ctx.db.insert(
    'sumitProviderEvents',
    withoutUndefined({
      externalEventId: args.externalEventId,
      checkoutId: args.intent.checkoutId,
      businessId: args.intent.businessId,
      sumitPaymentId: args.paymentId,
      sumitCustomerId: args.customerId,
      sumitRecurringId: definedString(args.recurringId),
      sumitDocumentId: definedString(args.documentId),
      eventType: 'payment_ignored',
      status: 'ignored',
      ignoredReason: args.reason,
      amount: args.currency === 'ILS' ? args.amount : undefined,
      currency: args.currency === 'ILS' ? 'ILS' : undefined,
      providerProductId: args.providerProductId,
      providerEventAt: args.occurredAt,
      receivedAt: args.now,
      processedAt: args.now,
    })
  );
}

// Only TEST is supported until production payment evidence is approved.
// Never reclassify a different or unclassified SUMIT subscription on replay.
function assertTestAccount(account: any) {
  if (
    (account?.provider === 'sumit' && account.providerEnvironment !== 'test') ||
    account?.providerEnvironment === 'production'
  ) {
    throw new Error('SUMIT_ENVIRONMENT_MISMATCH');
  }
}


type SumitRecordInput = {
  checkoutId: string;
  paymentId: string;
  customerId: string;
  validPayment: boolean;
  amount: number;
  currency: string;
  occurredAt: number;
  recurringId?: string | null;
  providerProductId: string;
  providerEnvironment: 'test' | 'production';
  documentId?: string | null;
  documentNumber?: string | null;
  documentType?: string | null;
  documentUrl?: string | null;
  now?: number;
};

export async function applyVerifiedSUMITPaymentRecord(
  ctx: any,
  args: SumitRecordInput & { providerEnvironment: 'test' }
) {
  if (args.providerEnvironment !== 'test' || args.checkoutId.startsWith('su_live_')) {
    throw new Error('SUMIT_ENVIRONMENT_MISMATCH');
  }
  return persistSumitPayment(ctx, args);
}

// Unregistered: no client action, webhook or scheduler can invoke this path.
// Only a trusted server transport may supply normalized provider evidence.
export async function stageProductionSumitPayment(
  ctx: any,
  input: {
    env: Record<string, string | undefined>;
    checkoutId: string;
    payment: NormalizedSumitPayment;
    recurringItems: NormalizedSumitRecurringItem[];
    now: number;
  }
) {
  const { env, payment, checkoutId, now } = input;
  if (
    !inspectSumitProductionReadiness(env).settlementGatePassed ||
    !checkoutId.startsWith('su_live_')
  ) {
    throw new Error('SUMIT_PRODUCTION_NOT_ENABLED');
  }
  const intent = await getCheckoutIntent(ctx, checkoutId);
  if (
    !intent ||
    !isBusinessPlan(intent.plan) ||
    !isBillingPeriod(intent.billingPeriod) ||
    !isLogicalSubscriptionProductId(intent.logicalProductId) ||
    intent.logicalProductId !== `${intent.plan}_${intent.billingPeriod}` ||
    intent.currency !== 'ILS' ||
    intent.amount !== getCanonicalSubscriptionPrice(intent.plan, intent.billingPeriod).amount
  ) {
    throw new Error('SUMIT_INVALID_PRODUCTION_INTENT');
  }
  const business = await ctx.db.get(intent.businessId);
  if (
    !business?.isActive ||
    business.ownerUserId !== intent.ownerUserId ||
    isBusinessPermanentDeletionInProgress(business)
  ) throw new Error('SUMIT_OWNER_MISMATCH');
  const account = await getBillingAccountForBusiness(ctx, intent.businessId);
  const renewal = intent.status === 'verified';
  if (
    (account?.providerEnvironment != null && account.providerEnvironment !== 'production') ||
    (account?.provider === 'sumit' && account.providerEnvironment !== 'production') ||
    (renewal && (!intent.sumitCustomerId || !intent.sumitRecurringId ||
      account?.provider !== 'sumit' ||
      account.providerSubscriptionIdentifier !== intent.sumitRecurringId ||
      account.plan !== intent.plan || account.billingPeriod !== intent.billingPeriod)) ||
    (!renewal && (intent.status !== 'hosted_checkout_created' ||
      account?.hasProviderEvidence || payment.occurredAt > intent.expiresAt))
  ) throw new Error('SUMIT_ENVIRONMENT_MISMATCH');
  const product = configuredProduct(resolveSumitConfig(env), intent.logicalProductId);
  if (
    !product || !payment.validPayment || !payment.paymentId?.trim() ||
    !payment.customerId?.trim() || payment.recurringIds.length !== 1 ||
    payment.amount !== intent.amount || !Number.isSafeInteger(payment.occurredAt) ||
    payment.occurredAt < intent.createdAt || payment.occurredAt > now ||
    (!renewal && payment.externalIdentifier !== checkoutId) ||
    (payment.externalIdentifier && payment.externalIdentifier !== checkoutId)
  ) throw new Error('SUMIT_INVALID_PRODUCTION_PAYMENT');
  const verified = verifySumitPaymentEvidence({
    payment,
    intent,
    expectedProductId: product.productId,
    recurringItems: input.recurringItems,
  });
  if (!verified.ok) throw new Error(verified.code);
  const existing = await findProviderEvent(ctx, sumitPaymentEventId(payment.paymentId, true));
  if (existing) {
    if (existing.businessId !== intent.businessId || existing.checkoutId !== checkoutId ||
        existing.sumitCustomerId !== payment.customerId ||
        existing.sumitRecurringId !== verified.evidence.recurringId ||
        existing.amount !== payment.amount || existing.status !== 'processed') {
      throw new Error('SUMIT_PAYMENT_CONFLICT');
    }
    return { ok: true, duplicate: true, eventId: existing.externalEventId };
  }
  if (renewal && (!account?.currentPeriodEndAt ||
      payment.occurredAt < account.currentPeriodEndAt)) {
    throw new Error('SUMIT_PERIOD_ALREADY_PAID');
  }
  return persistSumitPayment(ctx, {
    checkoutId, now, providerEnvironment: 'production',
    paymentId: payment.paymentId, customerId: payment.customerId,
    validPayment: true, amount: payment.amount, currency: payment.currency,
    occurredAt: payment.occurredAt, recurringId: verified.evidence.recurringId,
    providerProductId: product.productId, documentId: payment.documentId,
  });
}

async function persistSumitPayment(ctx: any, args: SumitRecordInput) {
  const now = args.now ?? Date.now();
  const externalEventId = sumitPaymentEventId(
    args.paymentId,
    args.validPayment
  );
  const existing = await findProviderEvent(ctx, externalEventId);
  if (existing) {
    assertTestAccount(
      await getBillingAccountForBusiness(ctx, existing.businessId)
    );
    // Only complete missing receipt fields. Never replay the subscription event.
    if (
      args.validPayment &&
      args.documentId &&
      existing.eventType === 'payment_succeeded' &&
      existing.status === 'processed' &&
      existing.checkoutId === args.checkoutId &&
      existing.sumitPaymentId === args.paymentId &&
      existing.sumitCustomerId === args.customerId &&
      existing.amount === args.amount &&
      existing.currency === args.currency &&
      (!existing.sumitDocumentId || existing.sumitDocumentId === args.documentId) &&
      (!existing.documentNumber || !args.documentNumber ||
        existing.documentNumber === args.documentNumber)
    ) {
      const original = await getCheckoutIntent(ctx, args.checkoutId);
      if (
        original?.businessId === existing.businessId &&
        original?.sumitPaymentId === args.paymentId &&
        (!original.sumitDocumentId || original.sumitDocumentId === args.documentId)
      ) {
        const patch: Record<string, string> = {};
        if (!existing.sumitDocumentId) patch.sumitDocumentId = args.documentId;
        if (!existing.documentNumber && args.documentNumber)
          patch.documentNumber = args.documentNumber;
        if (!existing.documentType && args.documentType)
          patch.documentType = args.documentType;
        const url = httpsOrUndefined(args.documentUrl);
        if (!existing.documentUrl && url) patch.documentUrl = url;
        if (Object.keys(patch).length) await ctx.db.patch(existing._id, patch);
        if (!original.sumitDocumentId)
          await ctx.db.patch(original._id, { sumitDocumentId: args.documentId });
      }
    }
    return { ok: true, duplicate: true, eventId: externalEventId };
  }
  const intent = await getCheckoutIntent(ctx, args.checkoutId);
  if (!intent) {
    return { ok: false, code: 'SUMIT_UNKNOWN_CHECKOUT' };
  }
  const business = await ctx.db.get(intent.businessId);
  if (!business) {
    return { ok: false, code: 'SUMIT_UNKNOWN_CHECKOUT' };
  }
  if (String(business.ownerUserId) !== String(intent.ownerUserId)) {
    return { ok: false, code: 'SUMIT_OWNER_MISMATCH' };
  }
  if (
    !sumitAmountsMatch(args.amount, intent.amount) ||
    args.currency !== 'ILS'
  ) {
    return {
      ok: false,
      code:
        args.currency === 'ILS'
          ? 'SUMIT_AMOUNT_MISMATCH'
          : 'SUMIT_CURRENCY_MISMATCH',
    };
  }

  if (args.providerEnvironment === 'test') {
    assertTestAccount(await getBillingAccountForBusiness(ctx, intent.businessId));
  }
  await ensureBusinessBillingAccount(ctx, {
    businessId: intent.businessId,
    ownerUserId: intent.ownerUserId,
    now,
  });
  const billingAccount = await getBillingAccountForBusiness(
    ctx,
    intent.businessId
  );
  if (billingAccount?.lastProviderEventId === externalEventId) {
    return { ok: true, duplicate: true, eventId: externalEventId };
  }
  const providerEvents = await ctx.db
    .query('sumitProviderEvents')
    .withIndex('by_businessId', (q: any) =>
      q.eq('businessId', intent.businessId)
    )
    .collect();
  const priorSuccessfulPaymentCount = providerEvents.filter(
    (event: any) =>
      event.status === 'processed' && event.eventType === 'payment_succeeded'
  ).length;
  const mapped = mapVerifiedSumitPaymentEvidence({
    businessId: intent.businessId,
    plan: intent.plan,
    billingPeriod: intent.billingPeriod,
    expectedAmount: intent.amount,
    paymentId: args.paymentId,
    validPayment: args.validPayment,
    amount: args.amount,
    currency: args.currency,
    occurredAt: args.occurredAt,
    recurringId: args.recurringId ?? null,
    providerProductId: args.providerProductId,
    priorSuccessfulPaymentCount,
    currentProvider:
      typeof billingAccount?.provider === 'string'
        ? billingAccount.provider
        : null,
    currentPlan: asPlan(billingAccount?.plan),
    currentPeriod: asPeriod(billingAccount?.billingPeriod),
    currentStatus:
      typeof billingAccount?.status === 'string' ? billingAccount.status : null,
    currentRecurringId:
      typeof billingAccount?.providerSubscriptionIdentifier === 'string'
        ? billingAccount.providerSubscriptionIdentifier
        : null,
    existingPeriodStartAt:
      typeof billingAccount?.currentPeriodStartAt === 'number'
        ? billingAccount.currentPeriodStartAt
        : null,
    existingPeriodEndAt:
      typeof billingAccount?.currentPeriodEndAt === 'number'
        ? billingAccount.currentPeriodEndAt
        : null,
    now,
  });
  if (!mapped.ok) {
    await recordIgnoredSumitPayment(ctx, {
      externalEventId,
      intent,
      paymentId: args.paymentId,
      customerId: args.customerId,
      recurringId: args.recurringId,
      documentId: args.documentId,
      amount: args.amount,
      currency: args.currency,
      providerProductId: args.providerProductId,
      occurredAt: args.occurredAt,
      reason: mapped.code,
      now,
    });
    return mapped;
  }

  const applied = await applyVerifiedBillingEvent(ctx, mapped.event);
  await ctx.db.insert(
    'sumitProviderEvents',
    withoutUndefined({
      externalEventId,
      checkoutId: intent.checkoutId,
      businessId: intent.businessId,
      sumitPaymentId: args.paymentId,
      sumitCustomerId: args.customerId,
      sumitRecurringId: definedString(args.recurringId),
      sumitDocumentId: definedString(args.documentId),
      eventType: args.validPayment ? 'payment_succeeded' : 'payment_failed',
      status: applied.applied ? 'processed' : 'ignored',
      ignoredReason: applied.applied ? undefined : 'stale_event',
      amount: args.amount,
      currency: 'ILS',
      providerProductId: args.providerProductId,
      providerEventAt: args.occurredAt,
      canonicalPeriodStartAt: mapped.event.periodStartAt,
      canonicalPeriodEndAt: mapped.event.periodEndAt ?? undefined,
      documentNumber: definedString(args.documentNumber),
      documentType: definedString(args.documentType),
      documentUrl: httpsOrUndefined(args.documentUrl),
      receivedAt: now,
      processedAt: now,
    })
  );
  if (applied.applied && billingAccount) {
    await ctx.db.patch(billingAccount._id, {
      providerEnvironment: args.providerEnvironment,
    });
  }
  if (applied.applied) {
    await ctx.db.patch(
      intent._id,
      withoutUndefined({
        status: args.validPayment ? 'verified' : intent.status,
        sumitCustomerId: args.customerId,
        sumitRecurringId: definedString(args.recurringId),
        sumitPaymentId: intent.sumitPaymentId ?? args.paymentId,
        sumitDocumentId:
          intent.sumitDocumentId ?? definedString(args.documentId),
        updatedAt: now,
      })
    );
  }
  if (!applied.applied) {
    return {
      ok: true,
      duplicate: false,
      ignored: true,
      code: 'stale_event',
      eventId: externalEventId,
    };
  }
  return {
    ok: true,
    duplicate: false,
    eventId: externalEventId,
    eventKind: mapped.event.eventKind,
    businessId: intent.businessId,
    plan: mapped.event.plan,
    status: mapped.event.status,
    periodEndAt: mapped.event.periodEndAt,
  };
}

export async function applySUMITCancellationRecord(
  ctx: any,
  args: { businessId: Id<'businesses'>; now?: number }
) {
  const now = args.now ?? Date.now();
  const billingAccount = await getBillingAccountForBusiness(
    ctx,
    args.businessId
  );
  assertTestAccount(billingAccount);
  const plan = asPlan(billingAccount?.plan);
  const billingPeriod = asPeriod(billingAccount?.billingPeriod);
  const recurringId =
    typeof billingAccount?.providerSubscriptionIdentifier === 'string'
      ? billingAccount.providerSubscriptionIdentifier
      : null;
  const periodStartAt =
    typeof billingAccount?.currentPeriodStartAt === 'number'
      ? billingAccount.currentPeriodStartAt
      : null;
  const periodEndAt =
    typeof billingAccount?.currentPeriodEndAt === 'number'
      ? billingAccount.currentPeriodEndAt
      : null;
  const providerProductId =
    typeof billingAccount?.providerProductId === 'string' &&
    billingAccount.providerProductId.trim()
      ? billingAccount.providerProductId
      : null;
  if (
    !billingAccount ||
    billingAccount.provider !== 'sumit' ||
    !plan ||
    !billingPeriod ||
    !recurringId ||
    !providerProductId ||
    periodStartAt === null ||
    periodEndAt === null
  ) {
    return { ok: false, code: 'SUMIT_CANCELLATION_STATE_MISSING' };
  }
  const externalEventId = sumitCancellationEventId(recurringId);
  if (await findProviderEvent(ctx, externalEventId)) {
    return { ok: true, duplicate: true, eventId: externalEventId };
  }
  const event = mapSumitCancellation({
    businessId: args.businessId,
    plan,
    billingPeriod,
    recurringId,
    providerProductId,
    periodStartAt,
    periodEndAt,
    now,
  });
  const applied = await applyVerifiedBillingEvent(ctx, event);
  await ctx.db.insert(
    'sumitProviderEvents',
    withoutUndefined({
      externalEventId,
      businessId: args.businessId,
      sumitRecurringId: recurringId,
      eventType: 'recurring_canceled',
      status: applied.applied ? 'processed' : 'ignored',
      ignoredReason: applied.applied ? undefined : 'stale_event',
      providerProductId: event.providerProductId ?? undefined,
      providerEventAt: now,
      receivedAt: now,
      processedAt: now,
    })
  );
  return applied.applied
    ? {
        ok: true,
        duplicate: false,
        eventId: externalEventId,
        status: 'canceled' as const,
        periodEndAt,
      }
    : {
        ok: true,
        duplicate: false,
        ignored: true,
        code: 'stale_event',
        eventId: externalEventId,
      };
}

export async function applyVerifiedSUMITRefundRecord(
  ctx: any,
  args: {
    businessId: Id<'businesses'>;
    originalPaymentId: string;
    referencedPaymentId: string;
    refundId: string;
    successful: boolean;
    amount: number;
    currency: string;
    occurredAt: number;
    now?: number;
  }
) {
  const now = args.now ?? Date.now();
  const account = await getBillingAccountForBusiness(ctx, args.businessId);
  assertTestAccount(account);
  const payments = await ctx.db
    .query('sumitProviderEvents')
    .withIndex('by_sumitPaymentId', (q: any) =>
      q.eq('sumitPaymentId', args.originalPaymentId)
    )
    .collect();
  const charge = payments.find(
    (event: any) =>
      String(event.businessId) === String(args.businessId) &&
      event.status === 'processed' &&
      event.eventType === 'payment_succeeded'
  );
  if (!charge || typeof charge.amount !== 'number') {
    return { ok: false, code: 'SUMIT_REFUND_REFERENCE_MISMATCH' };
  }
  const verification = verifySumitRefundEvidence({
    refundId: args.refundId,
    originalPaymentId: args.originalPaymentId,
    referencedPaymentId: args.referencedPaymentId,
    successful: args.successful,
    amount: args.amount,
    expectedAmount: charge.amount,
    currency: args.currency,
  });
  if (!verification.ok) {
    return verification;
  }
  if (await findProviderEvent(ctx, verification.externalEventId)) {
    return {
      ok: true,
      duplicate: true,
      eventId: verification.externalEventId,
    };
  }
  const plan = asPlan(account?.plan);
  const billingPeriod = asPeriod(account?.billingPeriod);
  const recurringId =
    typeof account?.providerSubscriptionIdentifier === 'string'
      ? account.providerSubscriptionIdentifier
      : null;
  const periodStartAt =
    typeof account?.currentPeriodStartAt === 'number'
      ? account.currentPeriodStartAt
      : null;
  const periodEndAt =
    typeof account?.currentPeriodEndAt === 'number'
      ? account.currentPeriodEndAt
      : null;
  if (
    account?.provider !== 'sumit' ||
    !plan ||
    !billingPeriod ||
    !recurringId ||
    periodStartAt === null ||
    periodEndAt === null
  ) {
    return { ok: false, code: 'SUMIT_REFUND_STATE_MISSING' };
  }
  if (
    charge.sumitRecurringId !== recurringId ||
    charge.currency !== 'ILS' ||
    charge.canonicalPeriodStartAt !== periodStartAt ||
    charge.canonicalPeriodEndAt !== periodEndAt ||
    (typeof account.providerProductId === 'string' &&
      charge.providerProductId !== account.providerProductId)
  ) {
    return { ok: false, code: 'SUMIT_REFUND_PERIOD_MISMATCH' };
  }
  const event = mapVerifiedSumitRefund({
    externalEventId: verification.externalEventId,
    businessId: args.businessId,
    plan,
    billingPeriod,
    recurringId,
    providerProductId:
      typeof charge.providerProductId === 'string'
        ? charge.providerProductId
        : `${plan}_${billingPeriod}`,
    periodStartAt,
    occurredAt: args.occurredAt,
    now,
  });
  const applied = await applyVerifiedBillingEvent(ctx, event);
  await ctx.db.insert(
    'sumitProviderEvents',
    withoutUndefined({
      externalEventId: event.externalEventId,
      businessId: args.businessId,
      sumitPaymentId: args.originalPaymentId,
      sumitRecurringId: recurringId,
      eventType: 'refund',
      status: applied.applied ? 'processed' : 'ignored',
      ignoredReason: applied.applied ? undefined : 'stale_event',
      amount: args.amount,
      currency: 'ILS',
      providerProductId: event.providerProductId ?? undefined,
      providerEventAt: args.occurredAt,
      receivedAt: now,
      processedAt: now,
    })
  );
  return {
    ok: true,
    duplicate: false,
    ignored: !applied.applied,
    eventId: event.externalEventId,
  };
}

export const prepareSUMITCheckout = internalMutation({
  args: {
    businessId: v.id('businesses'),
    plan: v.union(v.literal('starter'), v.literal('pro'), v.literal('premium')),
    billingPeriod: v.union(v.literal('monthly'), v.literal('yearly')),
  },
  handler: async (ctx, args) => {
    const { user, business } = await requireSumitOwner(ctx, args.businessId);
    // Reject disabled or incomplete checkout before creating an intent or
    // billing account. Authentication and business authorization stay first.
    const config = resolveSumitConfig(process.env);
    if (!config.liveCheckoutEnabled) {
      throw new Error(sumitConfigErrorCode(config));
    }
    return await createSUMITCheckoutRecord(ctx, {
      actorUserId: user._id,
      businessId: business._id,
      plan: args.plan,
      billingPeriod: args.billingPeriod,
    });
  },
});

export const markSUMITCheckoutHosted = internalMutation({
  args: { checkoutId: v.string() },
  handler: async (ctx, args) => {
    const intent = await getCheckoutIntent(ctx, args.checkoutId);
    if (!intent) {
      throw new Error('SUMIT_UNKNOWN_CHECKOUT');
    }
    const now = Date.now();
    try {
      assertSumitCheckoutCanHost({ expiresAt: intent.expiresAt, now });
    } catch (error) {
      await ctx.db.patch(intent._id, { status: 'expired', updatedAt: now });
      throw error;
    }
    await ctx.db.patch(intent._id, {
      status: 'hosted_checkout_created',
      updatedAt: now,
    });
    if (intent.status === 'pending') {
      await ctx.scheduler.runAfter(
        SUMIT_CHECKOUT_RETRY_DELAYS[0],
        internal.sumitBilling.recoverPendingSUMITCheckout,
        { checkoutId: intent.checkoutId, attempt: 0 }
      );
    }
    return { ok: true as const };
  },
});

export const markSUMITCheckoutRejected = internalMutation({
  args: { checkoutId: v.string() },
  handler: async (ctx, args) => {
    const intent = await getCheckoutIntent(ctx, args.checkoutId);
    if (!intent || intent.status === 'verified') {
      return { ok: false as const };
    }
    await ctx.db.patch(intent._id, {
      status: 'rejected',
      updatedAt: Date.now(),
    });
    return { ok: true as const };
  },
});

export const getSUMITVerificationContext = internalQuery({
  args: { checkoutId: v.string() },
  handler: async (ctx, args) => {
    const intent = await getCheckoutIntent(ctx, args.checkoutId);
    if (!intent) {
      throw new Error('SUMIT_UNKNOWN_CHECKOUT');
    }
    await requireSumitOwner(ctx, intent.businessId);
    return {
      checkoutId: intent.checkoutId,
      businessId: intent.businessId,
      amount: intent.amount,
      currency: intent.currency,
      plan: intent.plan,
      billingPeriod: intent.billingPeriod,
      logicalProductId: intent.logicalProductId,
      sumitCustomerId: intent.sumitCustomerId ?? null,
      sumitRecurringId: intent.sumitRecurringId ?? null,
      createdAt: intent.createdAt,
    };
  },
});

function toSUMITCheckoutContext(intent: any) {
  return {
    checkoutId: intent.checkoutId,
    plan: intent.plan,
    amount: intent.amount,
    billingPeriod: intent.billingPeriod,
    logicalProductId: intent.logicalProductId,
    sumitCustomerId: intent.sumitCustomerId ?? null,
    sumitRecurringId: intent.sumitRecurringId ?? null,
    createdAt: intent.createdAt,
  };
}

export async function resolveSUMITSubscriptionCheckout(
  ctx: any,
  args: {
    businessId: Id<'businesses'>;
    account: any | null;
  }
) {
  const providerSubscriptionId =
    typeof args.account?.providerSubscriptionIdentifier === 'string'
      ? args.account.providerSubscriptionIdentifier
      : null;
  if (providerSubscriptionId) {
    if (args.account?.provider !== 'sumit') {
      return null;
    }
    const indexed = await ctx.db
      .query('sumitCheckoutIntents')
      .withIndex('by_sumitRecurringId', (q: any) =>
        q.eq('sumitRecurringId', providerSubscriptionId)
      )
      .take(3);
    const matchingBusiness = indexed.filter(
      (intent: any) => String(intent.businessId) === String(args.businessId)
    );
    return matchingBusiness.length === 1 ? matchingBusiness[0] : null;
  }

  const recent = await ctx.db
    .query('sumitCheckoutIntents')
    .withIndex('by_businessId_createdAt', (q: any) =>
      q.eq('businessId', args.businessId)
    )
    .order('desc')
    .take(20);
  return (
    recent.find(
      (intent: any) =>
        intent.status === 'pending' ||
        intent.status === 'hosted_checkout_created'
    ) ?? null
  );
}

async function buildSUMITSubscriptionContext(
  ctx: any,
  businessId: Id<'businesses'>
) {
  const account = await getBillingAccountForBusiness(ctx, businessId);
  assertTestAccount(account);
  const plan = asPlan(account?.plan);
  const billingPeriod = asPeriod(account?.billingPeriod);
  const intent = await resolveSUMITSubscriptionCheckout(ctx, {
    businessId,
    account,
  });
  return {
    provider: account?.provider ?? null,
    plan,
    billingPeriod,
    status: account?.status ?? null,
    recurringId: account?.providerSubscriptionIdentifier ?? null,
    currentPeriodStartAt:
      typeof account?.currentPeriodStartAt === 'number'
        ? account.currentPeriodStartAt
        : null,
    currentPeriodEndAt:
      typeof account?.currentPeriodEndAt === 'number'
        ? account.currentPeriodEndAt
        : null,
    lastProviderEventAt:
      typeof account?.lastProviderEventAt === 'number'
        ? account.lastProviderEventAt
        : null,
    checkout: intent ? toSUMITCheckoutContext(intent) : null,
  };
}

export const getSUMITSubscriptionContext = internalQuery({
  args: { businessId: v.id('businesses') },
  handler: async (ctx, args) => {
    await requireSumitOwner(ctx, args.businessId);
    return await buildSUMITSubscriptionContext(ctx, args.businessId);
  },
});

export const getAuthenticatedAdminUser = internalQuery({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    if (user.isAdmin !== true) {
      return null;
    }
    return { userId: user._id };
  },
});

// Read-only and fully redacted; intentionally not available to merchant staff.
export const getSUMITProductionReadiness = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    if (user.isAdmin !== true) {
      throw new Error('ADMIN_REQUIRED');
    }
    return inspectSumitProductionReadiness(process.env);
  },
});

export const getSUMITServerReconciliationContext = internalQuery({
  args: { businessId: v.id('businesses') },
  handler: async (ctx, args) => {
    const business = await ctx.db.get(args.businessId);
    if (!business) {
      throw new Error('BUSINESS_NOT_FOUND');
    }
    return await buildSUMITSubscriptionContext(ctx, args.businessId);
  },
});

export const applyVerifiedSUMITPayment = internalMutation({
  args: {
    checkoutId: v.string(),
    paymentId: v.string(),
    customerId: v.string(),
    validPayment: v.boolean(),
    amount: v.number(),
    currency: v.string(),
    occurredAt: v.number(),
    recurringId: v.optional(v.union(v.string(), v.null())),
    providerProductId: v.string(),
    providerEnvironment: v.literal('test'),
    documentId: v.optional(v.union(v.string(), v.null())),
    documentNumber: v.optional(v.union(v.string(), v.null())),
    documentType: v.optional(v.union(v.string(), v.null())),
    documentUrl: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    return await applyVerifiedSUMITPaymentRecord(ctx, args);
  },
});

export const applySUMITCancellation = internalMutation({
  args: { businessId: v.id('businesses') },
  handler: async (ctx, args) => {
    return await applySUMITCancellationRecord(ctx, args);
  },
});

export const applyVerifiedSUMITRefund = internalMutation({
  args: {
    businessId: v.id('businesses'),
    originalPaymentId: v.string(),
    referencedPaymentId: v.string(),
    refundId: v.string(),
    successful: v.boolean(),
    amount: v.number(),
    currency: v.string(),
    occurredAt: v.number(),
  },
  handler: async (ctx, args) => {
    return await applyVerifiedSUMITRefundRecord(ctx, args);
  },
});

export async function verifyAndApplyPayment(
  ctx: any,
  args: {
    config: SumitConfig;
    context: any;
    payment: NormalizedSumitPayment;
    recurringItems?: NormalizedSumitRecurringItem[];
    documentTransport?: SumitTransport;
  }
) {
  if (!args.config.liveApiEnabled || args.config.environment !== 'test') {
    return {
      ok: false as const,
      code: sumitConfigErrorCode(args.config),
      missing: args.config.missingApi,
    };
  }
  const product = configuredProduct(args.config, args.context.logicalProductId);
  if (!product) {
    return { ok: false as const, code: 'SUMIT_CONFIG_MISSING' };
  }
  const recurringItems =
    args.recurringItems ??
    (args.payment.validPayment
      ? await fetchSumitRecurringItems({
          config: args.config,
          customerId: args.payment.customerId,
        })
      : []);
  const verified = verifySumitPaymentEvidence({
    payment: args.payment,
    intent: args.context,
    expectedProductId: product.productId,
    recurringItems,
  });
  if (!verified.ok) {
    return verified;
  }
  let document = null;
  if (verified.evidence.documentId) {
    try {
      document = await fetchSumitDocumentMetadata({
        config: args.config,
        documentId: verified.evidence.documentId,
        transport: args.documentTransport,
      });
    } catch {
      document = null;
    }
  }
  return await ctx.runMutation(
    internal.sumitBilling.applyVerifiedSUMITPayment,
    {
      checkoutId: args.context.checkoutId,
      paymentId: verified.evidence.paymentId,
      customerId: verified.evidence.customerId,
      validPayment: verified.evidence.validPayment,
      amount: verified.evidence.amount,
      currency: verified.evidence.currency,
      occurredAt: verified.evidence.occurredAt,
      recurringId: verified.evidence.recurringId,
      providerProductId: verified.evidence.providerProductId,
      providerEnvironment: args.config.environment,
      documentId: document?.documentId ?? verified.evidence.documentId,
      documentNumber: document?.documentNumber ?? null,
      documentType: document?.documentType ?? null,
      documentUrl: document?.documentUrl ?? null,
    }
  );
}

export const createSUMITCheckout = action({
  args: {
    businessId: v.id('businesses'),
    plan: v.union(v.literal('starter'), v.literal('pro'), v.literal('premium')),
    billingPeriod: v.union(v.literal('monthly'), v.literal('yearly')),
  },
  handler: async (ctx, args): Promise<any> => {
    let prepared: Awaited<ReturnType<typeof createSUMITCheckoutRecord>>;
    try {
      prepared = await ctx.runMutation(
        internal.sumitBilling.prepareSUMITCheckout,
        args
      );
    } catch (error) {
      rethrowAuth(error);
      return {
        ok: false as const,
        hosted: false as const,
        code: sumitErrorCode(error),
      };
    }
    const clientBase = {
      checkoutId: prepared.checkoutId,
      expiresAt: prepared.expiresAt,
      amount: prepared.amount,
      currency: prepared.currency,
      plan: prepared.plan,
      billingPeriod: prepared.billingPeriod,
    };
    try {
      const config = resolveSumitConfig(process.env);
      const product = configuredProduct(config, prepared.logicalProductId);
      if (!config.liveCheckoutEnabled || !config.webOrigin || !product) {
        return toSumitHostedCheckoutClientResult({
          ...clientBase,
          ok: false,
          hosted: false,
          code: sumitConfigErrorCode(config),
          missing: config.missingCheckout,
        });
      }
      const paymentPageLink = buildSumitHostedCheckoutUrl({
        hostedUrl: product.hostedUrl,
        checkoutId: prepared.checkoutId,
        amount: prepared.amount,
      });
      // These URLs describe the required external hosted-page configuration.
      // Returning them does not configure SUMIT or append a redirect contract
      // to an already configured hosted payment page.
      const returnUrls = buildSumitReturnUrls(config.webOrigin);
      await ctx.runMutation(internal.sumitBilling.markSUMITCheckoutHosted, {
        checkoutId: prepared.checkoutId,
      });
      return toSumitHostedCheckoutClientResult({
        ...clientBase,
        ok: true,
        hosted: true,
        paymentPageLink,
        successUrl: returnUrls.success,
        cancelUrl: returnUrls.cancel,
      });
    } catch (error) {
      rethrowAuth(error);
      const code = sumitErrorCode(error);
      if (code !== 'SUMIT_CHECKOUT_EXPIRED') {
        await ctx.runMutation(internal.sumitBilling.markSUMITCheckoutRejected, {
          checkoutId: prepared.checkoutId,
        });
      }
      return toSumitHostedCheckoutClientResult({
        ...clientBase,
        ok: false,
        hosted: false,
        code,
      });
    }
  },
});

export const getPendingSUMITCheckoutForRecovery = internalQuery({
  args: { checkoutId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      checkoutId: v.string(),
      plan: v.union(
        v.literal('starter'),
        v.literal('pro'),
        v.literal('premium')
      ),
      amount: v.number(),
      billingPeriod: v.union(v.literal('monthly'), v.literal('yearly')),
      logicalProductId: v.string(),
      sumitCustomerId: v.union(v.string(), v.null()),
      sumitRecurringId: v.union(v.string(), v.null()),
      createdAt: v.number(),
    })
  ),
  handler: async (ctx, { checkoutId }) => {
    const intent = await getCheckoutIntent(ctx, checkoutId);
    if (!intent || intent.status !== 'hosted_checkout_created') {
      return null;
    }
    const business = await ctx.db.get(intent.businessId as Id<'businesses'>);
    if (
      !business?.isActive ||
      business.ownerUserId !== intent.ownerUserId ||
      isBusinessPermanentDeletionInProgress(business)
    ) {
      return null;
    }
    assertTestAccount(
      await getBillingAccountForBusiness(ctx, intent.businessId)
    );
    return toSUMITCheckoutContext(intent);
  },
});

async function findInitialSUMITPayment(
  config: SumitConfig,
  context: { checkoutId: string; createdAt: number }
) {
  const payments = await fetchSumitPayments({
    config,
    dateFrom: context.createdAt - MINUTE_MS,
    dateTo: Math.min(
      Date.now() + MINUTE_MS,
      context.createdAt + SUMIT_CHECKOUT_LOOKUP_WINDOW
    ),
    maxPages: 5,
  });
  const matches = payments.filter(
    (payment) =>
      payment.validPayment && payment.externalIdentifier === context.checkoutId
  );
  if (matches.length > 1) {
    throw new Error('SUMIT_MULTIPLE_MATCHING_PAYMENTS');
  }
  return matches[0] ?? null;
}

export const recoverPendingSUMITCheckout = internalAction({
  args: { checkoutId: v.string(), attempt: v.number() },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const context = await ctx.runQuery(
      internal.sumitBilling.getPendingSUMITCheckoutForRecovery,
      { checkoutId: args.checkoutId }
    );
    if (!context) {
      return null;
    }
    try {
      const config = resolveSumitConfig(process.env);
      if (!config.liveApiEnabled) {
        return null;
      }
      const payment = await findInitialSUMITPayment(config, context);
      if (payment) {
        const result = await verifyAndApplyPayment(ctx, {
          config,
          context,
          payment,
        });
        if (result.ok) {
          return null;
        }
        console.warn('SUMIT checkout recovery:', result.code);
      }
    } catch (error) {
      console.warn('SUMIT checkout recovery:', sumitErrorCode(error));
    }
    const nextAttempt = args.attempt + 1;
    const delay = SUMIT_CHECKOUT_RETRY_DELAYS[nextAttempt];
    if (delay !== undefined) {
      await ctx.scheduler.runAfter(
        delay,
        internal.sumitBilling.recoverPendingSUMITCheckout,
        {
          checkoutId: args.checkoutId,
          attempt: nextAttempt,
        }
      );
    }
    return null;
  },
});

export const verifySUMITCheckoutPayment = action({
  args: { checkoutId: v.string(), paymentId: v.optional(v.string()) },
  handler: async (ctx, args): Promise<any> => {
    const context = await ctx.runQuery(
      internal.sumitBilling.getSUMITVerificationContext,
      {
        checkoutId: args.checkoutId,
      }
    );
    try {
      const config = resolveSumitConfig(process.env);
      if (!config.liveApiEnabled) {
        return {
          ok: false as const,
          code: sumitConfigErrorCode(config),
          missing: config.missingApi,
        };
      }
      const payment = args.paymentId
        ? await completeSumitCheckoutPaymentEvidence({
            config,
            payment: await fetchSumitPayment({
              config,
              paymentId: args.paymentId,
            }),
          })
        : await findInitialSUMITPayment(config, context);
      if (!payment) {
        return { ok: false as const, code: 'SUMIT_CHECKOUT_PAYMENT_PENDING' };
      }
      const result = await verifyAndApplyPayment(ctx, {
        config,
        context,
        payment,
      });
      if (!result.ok) {
        console.warn('SUMIT checkout verification:', result.code);
        return result;
      }
      const subscription = await ctx.runQuery(
        internal.sumitBilling.getSUMITSubscriptionContext,
        { businessId: context.businessId }
      );
      return {
        ...result,
        subscriptionStatus: subscription.status,
        currentPeriodEndAt: subscription.currentPeriodEndAt,
      };
    } catch (error) {
      rethrowAuth(error);
      const code = sumitErrorCode(error);
      console.warn('SUMIT checkout verification:', code);
      return { ok: false as const, code };
    }
  },
});

export const cancelSUMITRecurring = action({
  args: { businessId: v.id('businesses') },
  handler: async (ctx, args): Promise<any> => {
    // Product policy: owners cancel only via customer service. This action is
    // reserved for authorized system admins handling support requests.
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error('UNAUTHENTICATED');
    }
    const adminUser = await ctx.runQuery(
      internal.sumitBilling.getAuthenticatedAdminUser,
      {}
    );
    if (!adminUser) {
      return { ok: false as const, code: 'SUMIT_CANCEL_REQUIRES_SUPPORT' };
    }
    const context = await ctx.runQuery(
      internal.sumitBilling.getSUMITServerReconciliationContext,
      args
    );
    if (
      context.provider !== 'sumit' ||
      !context.recurringId ||
      !context.checkout?.sumitCustomerId
    ) {
      return { ok: false as const, code: 'SUMIT_CANCELLATION_STATE_MISSING' };
    }
    try {
      const config = resolveSumitConfig(process.env);
      if (!config.liveApiEnabled) {
        return {
          ok: false as const,
          code: sumitConfigErrorCode(config),
          missing: config.missingApi,
        };
      }
      const response = await sumitJsonRequest({
        config,
        path: 'billing/recurring/cancel/',
        body: buildSumitCancelRecurringBody({
          customerId: context.checkout.sumitCustomerId,
          recurringId: context.recurringId,
        }),
      });
      const ack = parseSumitAck(response);
      if (!ack.ok) {
        return ack;
      }
      const recurringItems = await fetchSumitRecurringItems({
        config,
        customerId: context.checkout.sumitCustomerId,
      });
      if (
        !verifySumitCancellationEvidence({
          recurringId: context.recurringId,
          recurringItems,
        })
      ) {
        return {
          ok: false as const,
          code: 'SUMIT_CANCELLATION_UNCONFIRMED',
        };
      }
      return await ctx.runMutation(
        internal.sumitBilling.applySUMITCancellation,
        args
      );
    } catch (error) {
      rethrowAuth(error);
      return { ok: false as const, code: sumitErrorCode(error) };
    }
  },
});

export const createSUMITPaymentMethodUpdate = action({
  args: { businessId: v.id('businesses') },
  handler: async (ctx, args) => {
    await ctx.runQuery(internal.sumitBilling.getSUMITSubscriptionContext, args);
    return {
      ok: false as const,
      code: 'SUMIT_CARD_UPDATE_VERIFY_REQUIRED',
    };
  },
});

export const refundSUMITPayment = action({
  args: { businessId: v.id('businesses'), paymentId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error('UNAUTHENTICATED');
    }
    const adminUser = await ctx.runQuery(
      internal.sumitBilling.getAuthenticatedAdminUser,
      {}
    );
    if (!adminUser) {
      return { ok: false as const, code: 'SUMIT_REFUND_REQUIRES_SUPPORT' };
    }
    await ctx.runQuery(
      internal.sumitBilling.getSUMITServerReconciliationContext,
      {
        businessId: args.businessId,
      }
    );
    return {
      ok: false as const,
      code: 'SUMIT_REFUND_VERIFY_REQUIRED',
    };
  },
});

export async function reconcileSUMITBillingServer(
  ctx: any,
  args: { context: any; config?: SumitConfig }
): Promise<any> {
  const { context } = args;
  if (!context.checkout) {
    return {
      ok: false as const,
      code: 'SUMIT_RECONCILIATION_CONTEXT_MISSING',
      applied: [],
      discrepancies: ['missing_checkout_intent'],
      observations: [],
      latestPayment: null,
      recurringSnapshot: null,
    };
  }
  const checkout = context.checkout;
  try {
    const config = args.config ?? resolveSumitConfig(process.env);
    const product = configuredProduct(config, checkout.logicalProductId);
    if (!config.liveApiEnabled || !product) {
      return {
        ok: false as const,
        code: sumitConfigErrorCode(config),
        missing: config.liveApiEnabled
          ? [`SUMIT_PRODUCTS_JSON:${checkout.logicalProductId}`]
          : config.missingApi,
        applied: [],
        discrepancies: [],
        observations: [],
        latestPayment: null,
        recurringSnapshot: null,
      };
    }
    const now = Date.now();
    const dateFrom =
      (context.lastProviderEventAt ?? checkout.createdAt) - 24 * 60 * 60 * 1000;
    const payments = await fetchSumitPayments({
      config,
      dateFrom,
      dateTo: now + 60 * 1000,
    });
    const recurringId = context.recurringId ?? checkout.sumitRecurringId;
    const candidates = payments
      .filter(
        (payment) =>
          payment.externalIdentifier === checkout.checkoutId ||
          (recurringId !== null && payment.recurringIds.includes(recurringId))
      )
      .sort((left, right) => left.occurredAt - right.occurredAt);
    const customerId =
      checkout.sumitCustomerId ?? candidates.at(-1)?.customerId ?? null;
    const recurringItems = customerId
      ? await fetchSumitRecurringItems({ config, customerId })
      : [];
    const applied = [];
    // Bound extra provider reads to one per reconciliation.
    const latestValid = candidates.filter((p) => p.validPayment).at(-1);
    const receipt = latestValid
      ? await completeSumitReceiptFromDetail({ config, payment: latestValid })
      : null;
    for (const payment of candidates) {
      applied.push(
        await verifyAndApplyPayment(ctx, {
          config,
          context: checkout,
          payment: receipt && payment === latestValid ? receipt.payment : payment,
          recurringItems,
        })
      );
    }
    const comparison = compareSumitRecurringSnapshot({
      provider: context.provider,
      recurringId,
      plan: context.plan ?? checkout.plan,
      billingPeriod: context.billingPeriod ?? checkout.billingPeriod,
      expectedProductId: product.productId,
      items: recurringItems,
    });
    const latest = candidates.at(-1) ?? null;
    return {
      ok: true as const,
      applied,
      receiptLookup: receipt?.result ?? null,
      discrepancies: comparison.discrepancies,
      observations: comparison.observations,
      latestPayment: latest
        ? {
            paymentId: latest.paymentId,
            validPayment: latest.validPayment,
            occurredAt: latest.occurredAt,
            amount: latest.amount,
            currency: latest.currency,
          }
        : null,
      recurringSnapshot: comparison.snapshot,
    };
  } catch (error) {
    rethrowAuth(error);
    return {
      ok: false as const,
      code: sumitErrorCode(error),
      applied: [],
      discrepancies: [],
      observations: [],
      latestPayment: null,
      recurringSnapshot: null,
    };
  }
}

export const reconcileSUMITBilling = action({
  args: { businessId: v.id('businesses') },
  handler: async (ctx, args): Promise<any> => {
    const context = await ctx.runQuery(
      internal.sumitBilling.getSUMITSubscriptionContext,
      args
    );
    return await reconcileSUMITBillingServer(ctx, { context });
  },
});

export const reconcileSUMITBillingInternal = internalAction({
  args: { businessId: v.id('businesses') },
  handler: async (ctx, args): Promise<any> => {
    const context = await ctx.runQuery(
      internal.sumitBilling.getSUMITServerReconciliationContext,
      args
    );
    return await reconcileSUMITBillingServer(ctx, { context });
  },
});

const SUMIT_RECONCILIATION_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;
const SUMIT_RECONCILIATION_DEFAULT_LIMIT = 25;
const SUMIT_RECONCILIATION_MAX_LIMIT = 50;

export const listSUMITReconciliationCandidates = internalQuery({
  args: { limit: v.optional(v.number()), now: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const now = args.now ?? Date.now();
    const limit = Math.max(
      1,
      Math.min(
        Math.floor(args.limit ?? SUMIT_RECONCILIATION_DEFAULT_LIMIT),
        SUMIT_RECONCILIATION_MAX_LIMIT
      )
    );
    const rows = await ctx.db
      .query('businessBillingAccounts')
      .withIndex('by_provider_lastReconciledAt', (q: any) =>
        q.eq('provider', 'sumit')
      )
      .order('asc')
      .take(limit);

    return rows
      .filter(
        (row: any) =>
          typeof row.lastReconciledAt !== 'number' ||
          row.lastReconciledAt <= now - SUMIT_RECONCILIATION_MIN_INTERVAL_MS
      )
      .map((row: any) => ({
        businessId: row.businessId,
        lastReconciledAt: row.lastReconciledAt ?? null,
      }));
  },
});

export const recordSUMITReconciliationResult = internalMutation({
  args: {
    businessId: v.id('businesses'),
    ok: v.boolean(),
    code: v.optional(v.union(v.string(), v.null())),
    reconciledAt: v.number(),
  },
  handler: async (ctx, args) => {
    const account = await getBillingAccountForBusiness(ctx, args.businessId);
    if (!account || account.provider !== 'sumit') {
      return { updated: false as const };
    }
    await ctx.db.patch(account._id, {
      lastReconciledAt: args.reconciledAt,
      lastReconciliationOk: args.ok,
      lastReconciliationCode: args.code ?? undefined,
      updatedAt: Math.max(account.updatedAt, args.reconciledAt),
    });
    return { updated: true as const };
  },
});

export const reconcileSUMITBillingSweepInternal = internalAction({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args): Promise<any> => {
    const startedAt = Date.now();
    const candidates = await ctx.runQuery(
      internal.sumitBilling.listSUMITReconciliationCandidates,
      { limit: args.limit, now: startedAt }
    );
    const results = [];

    for (const candidate of candidates) {
      let ok = false;
      let code: string | null = null;
      try {
        const context = await ctx.runQuery(
          internal.sumitBilling.getSUMITServerReconciliationContext,
          { businessId: candidate.businessId }
        );
        const result = await reconcileSUMITBillingServer(ctx, { context });
        const outcome = classifySumitSweepResult(result);
        ok = outcome.ok;
        code = outcome.code;
        results.push({
          businessId: candidate.businessId,
          ok,
          code,
          discrepancies: Array.isArray(result.discrepancies)
            ? result.discrepancies.length
            : 0,
        });
      } catch (error) {
        code = sumitErrorCode(error);
        results.push({
          businessId: candidate.businessId,
          ok: false,
          code,
          discrepancies: 0,
        });
      }

      await ctx.runMutation(
        internal.sumitBilling.recordSUMITReconciliationResult,
        {
          businessId: candidate.businessId,
          ok,
          code,
          reconciledAt: Date.now(),
        }
      );
    }

    return {
      ok: true as const,
      scanned: candidates.length,
      succeeded: results.filter((result) => result.ok).length,
      failed: results.filter((result) => !result.ok).length,
      results,
    };
  },
});

const BILLING_REMINDER_STAGE_VALIDATOR = v.union(
  v.literal(0),
  v.literal(3),
  v.literal(6)
);

export const getSUMITBillingReminderPage = internalQuery({
  args: {
    paginationOpts: paginationOptsValidator,
    now: v.number(),
  },
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query('businessBillingAccounts')
      .withIndex('by_status_gracePeriodEndAt', (q) =>
        q.eq('status', 'past_due').gt('gracePeriodEndAt', args.now)
      )
      .paginate(args.paginationOpts);

    const mapped = [];
    for (const account of page.page) {
      if (
        account.provider !== 'sumit' ||
        account.hasProviderEvidence !== true ||
        typeof account.gracePeriodEndAt !== 'number'
      ) {
        continue;
      }
      const business = await ctx.db.get(account.businessId);
      const owner = await ctx.db.get(account.ownerUserId);
      const existing = await ctx.db
        .query('billingReminderEvents')
        .withIndex('by_businessId', (q) =>
          q.eq('businessId', account.businessId)
        )
        .collect();
      const sentStages = existing
        .filter(
          (event) =>
            event.gracePeriodEndAt === account.gracePeriodEndAt &&
            event.status === 'sent'
        )
        .map((event) => event.stageDay);

      mapped.push({
        businessId: account.businessId,
        ownerUserId: account.ownerUserId,
        ownerEmail: owner?.email ?? null,
        businessName: business?.name ?? 'העסק',
        gracePeriodEndAt: account.gracePeriodEndAt,
        sentStages,
      });
    }

    return { ...page, page: mapped };
  },
});

export const claimSUMITBillingReminder = internalMutation({
  args: {
    businessId: v.id('businesses'),
    ownerUserId: v.id('users'),
    gracePeriodEndAt: v.number(),
    stageDay: BILLING_REMINDER_STAGE_VALIDATOR,
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const dedupeKey = billingReminderDedupeKey({
      businessId: String(args.businessId),
      gracePeriodEndAt: args.gracePeriodEndAt,
      stageDay: args.stageDay,
    });
    const existing = await ctx.db
      .query('billingReminderEvents')
      .withIndex('by_dedupeKey', (q) => q.eq('dedupeKey', dedupeKey))
      .unique();

    if (existing) {
      if (existing.status === 'sent') {
        return { claimed: false as const, reason: 'already_sent' as const };
      }
      if (
        existing.status === 'pending' &&
        existing.updatedAt > now - 15 * 60 * 1000
      ) {
        return { claimed: false as const, reason: 'already_pending' as const };
      }
      if (
        existing.attemptCount >= BILLING_REMINDER_MAX_ATTEMPTS ||
        (typeof existing.nextAttemptAt === 'number' &&
          existing.nextAttemptAt > now)
      ) {
        return { claimed: false as const, reason: 'retry_not_due' as const };
      }
      await ctx.db.patch(existing._id, {
        status: 'pending',
        attemptCount: existing.attemptCount + 1,
        nextAttemptAt: undefined,
        errorCode: undefined,
        claimedAt: now,
        updatedAt: now,
      });
      return {
        claimed: true as const,
        reminderId: existing._id,
        attemptCount: existing.attemptCount + 1,
      };
    }

    const reminderId = await ctx.db.insert('billingReminderEvents', {
      dedupeKey,
      businessId: args.businessId,
      ownerUserId: args.ownerUserId,
      gracePeriodEndAt: args.gracePeriodEndAt,
      stageDay: args.stageDay,
      status: 'pending',
      attemptCount: 1,
      claimedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    return { claimed: true as const, reminderId, attemptCount: 1 };
  },
});

export const finishSUMITBillingReminder = internalMutation({
  args: {
    reminderId: v.id('billingReminderEvents'),
    sent: v.boolean(),
    errorCode: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const reminder = await ctx.db.get(args.reminderId);
    if (!reminder) {
      return { ok: false as const, code: 'REMINDER_NOT_FOUND' };
    }
    await ctx.db.patch(reminder._id, {
      status: args.sent ? 'sent' : 'failed',
      sentAt: args.sent ? now : undefined,
      errorCode: args.sent ? undefined : args.errorCode,
      nextAttemptAt:
        !args.sent && reminder.attemptCount < BILLING_REMINDER_MAX_ATTEMPTS
          ? now + BILLING_REMINDER_RETRY_MS
          : undefined,
      updatedAt: now,
    });
    return { ok: true as const };
  },
});

async function sendBillingReminderEmail(args: {
  to: string;
  businessName: string;
  stageDay: BillingReminderStageDay;
  gracePeriodEndAt: number;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) {
    return { ok: false as const, code: 'MISSING_EMAIL_CONFIG' };
  }
  const copy = buildBillingReminderEmail(args);
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [args.to],
        subject: copy.subject,
        html: copy.html,
      }),
    });
    return response.ok
      ? { ok: true as const }
      : {
          ok: false as const,
          code: `RESEND_${response.status}`,
        };
  } catch {
    return { ok: false as const, code: 'EMAIL_TRANSPORT_FAILED' };
  }
}

export const sendSUMITBillingReminderSweepInternal = internalAction({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, args): Promise<any> => {
    const now = Date.now();
    const page = await ctx.runQuery(
      internal.sumitBilling.getSUMITBillingReminderPage,
      {
        now,
        paginationOpts: { cursor: args.cursor, numItems: 25 },
      }
    );
    let sent = 0;
    let failed = 0;

    for (const candidate of page.page) {
      const stageDay = resolveBillingReminderStage({
        gracePeriodEndAt: candidate.gracePeriodEndAt,
        now,
        sentStages: candidate.sentStages,
      });
      if (stageDay === null) {
        continue;
      }

      const claim = await ctx.runMutation(
        internal.sumitBilling.claimSUMITBillingReminder,
        {
          businessId: candidate.businessId,
          ownerUserId: candidate.ownerUserId,
          gracePeriodEndAt: candidate.gracePeriodEndAt,
          stageDay,
        }
      );
      if (!claim.claimed) {
        continue;
      }

      if (!candidate.ownerEmail) {
        failed += 1;
        await ctx.runMutation(
          internal.sumitBilling.finishSUMITBillingReminder,
          {
            reminderId: claim.reminderId,
            sent: false,
            errorCode: 'OWNER_EMAIL_MISSING',
          }
        );
        continue;
      }

      const result = await sendBillingReminderEmail({
        to: candidate.ownerEmail,
        businessName: candidate.businessName,
        stageDay,
        gracePeriodEndAt: candidate.gracePeriodEndAt,
      });
      if (result.ok) {
        sent += 1;
      } else {
        failed += 1;
      }
      await ctx.runMutation(internal.sumitBilling.finishSUMITBillingReminder, {
        reminderId: claim.reminderId,
        sent: result.ok,
        errorCode: result.ok ? undefined : result.code,
      });
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(
        500,
        internal.sumitBilling.sendSUMITBillingReminderSweepInternal,
        { cursor: page.continueCursor }
      );
    }

    return {
      ok: true as const,
      sent,
      failed,
      scheduledNextPage: !page.isDone,
    };
  },
});
