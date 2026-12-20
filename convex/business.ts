import { v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  internalMutation,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from './_generated/server';
import { ONBOARDING_RESEARCH_RETENTION_MS } from './dataRetention';
import { assertEntitlement } from './entitlements';
import {
  getBusinessStaffStatus,
  isBusinessPermanentDeletionInProgress,
  requireActiveBusiness,
  requireActorCanInviteRole,
  requireActorCanManageTargetStaff,
  requireActorCanManageTeamForBusiness,
  requireActorHasBusinessCapability,
  requireActorIsActiveStaffForBusiness,
  requireActorIsBusinessOwnerOrManager,
  requireActorIsStaffForBusiness,
  requireCurrentUser,
} from './guards';
import { ensureBusinessBillingAccount } from './lib/billing/accounts';
import { MVP_FEATURE_FLAGS } from './lib/billing/productionContract';
import { getDiscoveryH3Cell, getDiscoveryH3Cells } from './lib/discoveryGeo';
import { assertExpectedUpdatedAt } from './lib/editConflicts';
import {
  generateInviteCode,
  generateJoinCode,
  generateOpaqueToken,
  generatePublicId,
} from './lib/ids';
import { assertRegistrationOpen } from './lib/registration';
import { markSmartManagerDirty } from './lib/smartManagerDirty';
import { sendPushNotificationToUser } from './pushNotifications';
import {
  assertScanTokenSignature,
  getScanTokenIdentity,
  isScanTokenExpired,
  parseScanToken,
} from './scanTokens';

type BusinessAddressInput = {
  formattedAddress: string;
  placeId: string;
  lat: number;
  lng: number;
  city: string;
  street: string;
  streetNumber: string;
};

export interface BusinessCreationInput {
  ownerUserId: Id<'users'>;
  externalId: string;
  name: string;
  logoUrl?: string;
  colors?: unknown;
  address: BusinessAddressInput;
  now?: number;
  allowAdditional?: boolean;
}

export type BusinessCustomerSegmentationConfig = {
  riskDaysWithoutVisit: number;
  frequentVisitsLast30Days: number;
  dropPercentThreshold: number;
  updatedAt: number;
};

export const DEFAULT_CUSTOMER_SEGMENTATION_CONFIG = {
  riskDaysWithoutVisit: 10,
  frequentVisitsLast30Days: 6,
  dropPercentThreshold: 40,
} as const;

const BUSINESS_NAME_MAX_LENGTH = 80;
const BUSINESS_SHORT_DESCRIPTION_MAX_LENGTH = 220;
const BUSINESS_PHONE_MAX_LENGTH = 24;
const BUSINESS_SERVICE_TYPE_MAX_COUNT = 6;
const BUSINESS_SERVICE_TAG_MAX_COUNT = 8;
const BUSINESS_SERVICE_TAG_MIN_LENGTH = 2;
const BUSINESS_SERVICE_TAG_MAX_LENGTH = 24;
export const BUSINESS_CLOSURE_NOTIFICATION_BATCH_SIZE = 50;
const internalBusinessApi = (internal as any).business;

const BUSINESS_SERVICE_TYPE_LITERALS = [
  'food_drink',
  'beauty',
  'health_wellness',
  'fitness',
  'retail',
  'professional_services',
  'education',
  'hospitality',
  'other',
] as const;

type BusinessServiceType = (typeof BUSINESS_SERVICE_TYPE_LITERALS)[number];

const BUSINESS_SERVICE_TYPE_SET = new Set<string>(
  BUSINESS_SERVICE_TYPE_LITERALS
);

const BUSINESS_SERVICE_TYPE_UNION = v.union(
  v.literal('food_drink'),
  v.literal('beauty'),
  v.literal('health_wellness'),
  v.literal('fitness'),
  v.literal('retail'),
  v.literal('professional_services'),
  v.literal('education'),
  v.literal('hospitality'),
  v.literal('other')
);

const BUSINESS_DISCOVERY_SOURCE_LITERALS = [
  'referral',
  'search',
  'social',
  'tiktok',
  'app_store',
  'in_app',
  'other',
] as const;

const BUSINESS_REASON_LITERALS = [
  'repeat',
  'replace_paper',
  'insights',
  'basket',
  'offers',
  'other',
] as const;

const BUSINESS_USAGE_AREA_LITERALS = [
  'nearby',
  'citywide',
  'online',
  'multiple',
] as const;

const BUSINESS_OWNER_AGE_RANGE_LITERALS = [
  '18-24',
  '25-34',
  '35-44',
  '45-54',
  '55+',
  'not_specified',
] as const;

const BUSINESS_EXAMPLE_LITERALS = [
  'hair_salon',
  'cafe_restaurant',
  'greengrocer_retail_produce',
  'tire_shop_puncture',
  'clinic',
  'fitness_studio',
  'repair_maintenance',
  'other',
] as const;

type BusinessDiscoverySource =
  (typeof BUSINESS_DISCOVERY_SOURCE_LITERALS)[number];
type BusinessReason = (typeof BUSINESS_REASON_LITERALS)[number];
type BusinessUsageArea = (typeof BUSINESS_USAGE_AREA_LITERALS)[number];
type BusinessOwnerAgeRange = (typeof BUSINESS_OWNER_AGE_RANGE_LITERALS)[number];
type BusinessExample = (typeof BUSINESS_EXAMPLE_LITERALS)[number];
type BusinessModel = 'service' | 'product' | 'mixed';
type CadenceBand =
  | 'daily'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'quarterly'
  | 'irregular';

const BUSINESS_DISCOVERY_SOURCE_SET = new Set<string>(
  BUSINESS_DISCOVERY_SOURCE_LITERALS
);
const BUSINESS_REASON_SET = new Set<string>(BUSINESS_REASON_LITERALS);
const BUSINESS_USAGE_AREA_SET = new Set<string>(BUSINESS_USAGE_AREA_LITERALS);
const BUSINESS_OWNER_AGE_RANGE_SET = new Set<string>(
  BUSINESS_OWNER_AGE_RANGE_LITERALS
);
const BUSINESS_EXAMPLE_SET = new Set<string>(BUSINESS_EXAMPLE_LITERALS);
const BUSINESS_MODEL_SET = new Set<string>(['service', 'product', 'mixed']);
const CADENCE_BAND_SET = new Set<string>([
  'daily',
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
  'irregular',
]);

const BUSINESS_EXAMPLE_PROFILE_MAP: Record<
  BusinessExample,
  {
    serviceType: BusinessServiceType;
    businessModel: BusinessModel;
    cadenceBand: CadenceBand;
    birthdayRelevant: boolean;
    joinAnniversaryRelevant: boolean;
    weakTimePromosRelevant: boolean;
  }
> = {
  hair_salon: {
    serviceType: 'beauty',
    businessModel: 'service',
    cadenceBand: 'monthly',
    birthdayRelevant: true,
    joinAnniversaryRelevant: true,
    weakTimePromosRelevant: true,
  },
  cafe_restaurant: {
    serviceType: 'food_drink',
    businessModel: 'mixed',
    cadenceBand: 'weekly',
    birthdayRelevant: true,
    joinAnniversaryRelevant: false,
    weakTimePromosRelevant: true,
  },
  greengrocer_retail_produce: {
    serviceType: 'retail',
    businessModel: 'product',
    cadenceBand: 'weekly',
    birthdayRelevant: false,
    joinAnniversaryRelevant: false,
    weakTimePromosRelevant: true,
  },
  tire_shop_puncture: {
    serviceType: 'professional_services',
    businessModel: 'service',
    cadenceBand: 'irregular',
    birthdayRelevant: false,
    joinAnniversaryRelevant: false,
    weakTimePromosRelevant: false,
  },
  clinic: {
    serviceType: 'health_wellness',
    businessModel: 'service',
    cadenceBand: 'quarterly',
    birthdayRelevant: false,
    joinAnniversaryRelevant: false,
    weakTimePromosRelevant: false,
  },
  fitness_studio: {
    serviceType: 'fitness',
    businessModel: 'service',
    cadenceBand: 'weekly',
    birthdayRelevant: true,
    joinAnniversaryRelevant: true,
    weakTimePromosRelevant: true,
  },
  repair_maintenance: {
    serviceType: 'professional_services',
    businessModel: 'service',
    cadenceBand: 'quarterly',
    birthdayRelevant: false,
    joinAnniversaryRelevant: false,
    weakTimePromosRelevant: false,
  },
  other: {
    serviceType: 'other',
    businessModel: 'mixed',
    cadenceBand: 'monthly',
    birthdayRelevant: false,
    joinAnniversaryRelevant: false,
    weakTimePromosRelevant: true,
  },
};

const BUSINESS_PROFILE_COMPLETION_FIELDS = [
  'name',
  'shortDescription',
  'businessPhone',
  'address',
  'serviceTypes',
  'serviceTags',
  'discoverySource',
  'reason',
  'usageAreas',
  'ownerAgeRange',
  'businessExample',
  'birthdayCampaignRelevant',
  'joinAnniversaryCampaignRelevant',
  'weakTimePromosRelevant',
] as const;

type BusinessProfileCompletionField =
  (typeof BUSINESS_PROFILE_COMPLETION_FIELDS)[number];

type BusinessOnboardingSnapshotView = {
  discoverySource?: BusinessDiscoverySource;
  reason?: BusinessReason;
  usageAreas?: BusinessUsageArea[];
  ownerAgeRange?: BusinessOwnerAgeRange;
  businessExample?: BusinessExample;
  cadenceBand?: CadenceBand;
  birthdayCampaignRelevant?: boolean;
  joinAnniversaryCampaignRelevant?: boolean;
  weakTimePromosRelevant?: boolean;
  collectedAt?: number;
};

export function normalizeCustomerSegmentationConfig(
  config: unknown,
  now: number
): BusinessCustomerSegmentationConfig {
  const source =
    config && typeof config === 'object'
      ? (config as Record<string, unknown>)
      : {};

  const riskDaysWithoutVisit = Number.isFinite(source.riskDaysWithoutVisit)
    ? Math.max(1, Math.min(90, Math.floor(Number(source.riskDaysWithoutVisit))))
    : DEFAULT_CUSTOMER_SEGMENTATION_CONFIG.riskDaysWithoutVisit;

  const frequentVisitsLast30Days = Number.isFinite(
    source.frequentVisitsLast30Days
  )
    ? Math.max(
        1,
        Math.min(60, Math.floor(Number(source.frequentVisitsLast30Days)))
      )
    : DEFAULT_CUSTOMER_SEGMENTATION_CONFIG.frequentVisitsLast30Days;

  const dropPercentThreshold = Number.isFinite(source.dropPercentThreshold)
    ? Math.max(1, Math.min(95, Math.floor(Number(source.dropPercentThreshold))))
    : DEFAULT_CUSTOMER_SEGMENTATION_CONFIG.dropPercentThreshold;

  const updatedAt = Number.isFinite(source.updatedAt)
    ? Math.max(0, Math.floor(Number(source.updatedAt)))
    : now;

  return {
    riskDaysWithoutVisit,
    frequentVisitsLast30Days,
    dropPercentThreshold,
    updatedAt,
  };
}

function normalizeBusinessAddressInput(input: BusinessAddressInput) {
  const formattedAddress = input.formattedAddress.trim();
  const placeId = input.placeId.trim();
  const city = input.city.trim();
  const street = input.street.trim();
  const streetNumber = input.streetNumber.trim();

  if (!formattedAddress) {
    throw new Error('FORMATTED_ADDRESS_REQUIRED');
  }
  if (!placeId) {
    throw new Error('PLACE_ID_REQUIRED');
  }
  if (
    !Number.isFinite(input.lat) ||
    !Number.isFinite(input.lng) ||
    input.lat < -90 ||
    input.lat > 90 ||
    input.lng < -180 ||
    input.lng > 180
  ) {
    throw new Error('LOCATION_REQUIRED');
  }
  if (!city) {
    throw new Error('CITY_REQUIRED');
  }
  if (!street) {
    throw new Error('STREET_REQUIRED');
  }
  if (!streetNumber) {
    throw new Error('STREET_NUMBER_REQUIRED');
  }

  return {
    formattedAddress,
    placeId,
    city,
    street,
    streetNumber,
    location: {
      lat: input.lat,
      lng: input.lng,
    },
  };
}

function toRadians(value: number) {
  return (value * Math.PI) / 180;
}

function haversineDistanceKm(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number
) {
  const earthRadiusKm = 6371;
  const deltaLat = toRadians(endLat - startLat);
  const deltaLng = toRadians(endLng - startLng);
  const originLat = toRadians(startLat);
  const destinationLat = toRadians(endLat);

  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(originLat) *
      Math.cos(destinationLat) *
      Math.sin(deltaLng / 2) *
      Math.sin(deltaLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return earthRadiusKm * c;
}

async function ensureBusinessStaffRecord(
  ctx: any,
  businessId: Id<'businesses'>,
  userId: Id<'users'>,
  staffRole: 'owner' | 'manager' | 'staff',
  now?: number
) {
  const timestamp = now ?? Date.now();
  const existingStaff = await ctx.db
    .query('businessStaff')
    .withIndex('by_businessId_userId', (q: any) =>
      q.eq('businessId', businessId).eq('userId', userId)
    )
    .first();

  if (existingStaff) {
    const patchData: Record<string, unknown> = { updatedAt: timestamp };
    if (existingStaff.staffRole !== staffRole) {
      patchData.staffRole = staffRole;
      patchData.roleChangedAt = timestamp;
      patchData.roleChangedByUserId = userId;
    }
    patchData.status = 'active';
    patchData.isActive = true;
    patchData.statusChangedAt = timestamp;
    patchData.statusChangedByUserId = userId;
    patchData.joinedAt = timestamp;
    patchData.removedAt = undefined;
    patchData.removedByUserId = undefined;
    await ctx.db.patch(existingStaff._id, patchData);
    return existingStaff._id;
  }

  const staffId = await ctx.db.insert('businessStaff', {
    businessId,
    userId,
    staffRole,
    status: 'active',
    isActive: true,
    joinedAt: timestamp,
    statusChangedAt: timestamp,
    statusChangedByUserId: userId,
    createdAt: timestamp,
    updatedAt: timestamp,
  });

  return staffId;
}

export async function ensureBusinessOwnerStaff(
  ctx: any,
  businessId: Id<'businesses'>,
  ownerUserId: Id<'users'>,
  now?: number
) {
  return ensureBusinessStaffRecord(ctx, businessId, ownerUserId, 'owner', now);
}

/**
 * Generate a unique businessPublicId with retry on collision.
 */
async function generateUniquePublicId(
  ctx: any,
  maxRetries = 5
): Promise<string> {
  for (let i = 0; i < maxRetries; i++) {
    const candidate = generatePublicId(12);
    const existing = await ctx.db
      .query('businesses')
      .withIndex('by_businessPublicId', (q: any) =>
        q.eq('businessPublicId', candidate)
      )
      .first();
    if (!existing) {
      return candidate;
    }
  }
  throw new Error('FAILED_TO_GENERATE_PUBLIC_ID');
}

/**
 * Generate a unique joinCode with retry on collision.
 */
async function generateUniqueJoinCode(
  ctx: any,
  maxRetries = 5
): Promise<string> {
  for (let i = 0; i < maxRetries; i++) {
    const candidate = generateJoinCode(8);
    const existing = await ctx.db
      .query('businesses')
      .withIndex('by_joinCode', (q: any) => q.eq('joinCode', candidate))
      .first();
    if (!existing) {
      return candidate;
    }
  }
  throw new Error('FAILED_TO_GENERATE_JOIN_CODE');
}

function buildDefaultBusinessRetentionProfile(now: number) {
  return {
    schemaVersion: 2,
    serviceType: 'other' as BusinessServiceType,
    businessModel: 'mixed' as BusinessModel,
    operatingScope: 'nearby' as const,
    preferredLanguage: 'he' as const,
    primaryGoal: 'repeat_visits' as const,
    repeatModel: {
      cadenceBand: 'monthly' as CadenceBand,
      expectedRepeatDays: 30,
      secondVisitNudgeDays: 7,
      nurtureDays: 14,
      winbackDays: 30,
    },
    rewardModel: {
      primaryProgramId: null,
      rewardType: 'unknown' as const,
      rewardName: null,
      rewardThreshold: null,
      closeToRewardRatio: 0.8,
      loyalVisitThreshold: 5,
      vipVisitThreshold: 10,
      loyalRedemptionThreshold: 1,
      vipRedemptionThreshold: 3,
    },
    birthdayPolicy: {
      enabled: false,
      relevance: 'conditional' as const,
    },
    joinAnniversaryPolicy: {
      enabled: false,
      relevance: 'conditional' as const,
    },
    timeBasedPromoPolicy: {
      enabled: true,
      relevance: 'high' as const,
    },
    learning: {
      status: 'defaults' as const,
      eligibleCustomers: 0,
      eligibleEvents: 0,
      observedRepeatP50Days: null,
      observedRepeatP75Days: null,
      learnedAt: null,
    },
    onboardingMeta: {
      collectedAt: now,
    },
    updatedAt: now,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function cadenceBandToExpectedRepeatDays(cadenceBand: CadenceBand): number {
  switch (cadenceBand) {
    case 'daily':
      return 2;
    case 'weekly':
      return 7;
    case 'biweekly':
      return 14;
    case 'monthly':
      return 30;
    case 'quarterly':
      return 90;
    case 'irregular':
      return 120;
    default:
      return 30;
  }
}

function computeRepeatModelByCadence(cadenceBand: CadenceBand) {
  const expectedRepeatDays = cadenceBandToExpectedRepeatDays(cadenceBand);
  const secondVisitNudgeDays = Math.max(
    2,
    Math.min(30, Math.round(expectedRepeatDays * 0.3))
  );
  const nurtureDays = Math.max(
    5,
    Math.min(120, Math.round(expectedRepeatDays * 0.7))
  );
  const winbackDays = Math.max(
    nurtureDays + 3,
    Math.min(240, Math.round(expectedRepeatDays * 1.5))
  );

  return {
    cadenceBand,
    expectedRepeatDays,
    secondVisitNudgeDays,
    nurtureDays,
    winbackDays,
  };
}

function normalizeBusinessRetentionProfile(profile: unknown, now: number) {
  const defaults = buildDefaultBusinessRetentionProfile(now);
  const source = asRecord(profile);
  const repeatModel = asRecord(source.repeatModel);
  const rewardModel = asRecord(source.rewardModel);
  const birthdayPolicy = asRecord(source.birthdayPolicy);
  const joinAnniversaryPolicy = asRecord(source.joinAnniversaryPolicy);
  const timeBasedPromoPolicy = asRecord(source.timeBasedPromoPolicy);
  const learning = asRecord(source.learning);
  const onboardingMeta = asRecord(source.onboardingMeta);
  const overrides = asRecord(source.overrides);

  return {
    ...defaults,
    ...source,
    repeatModel: {
      ...defaults.repeatModel,
      ...repeatModel,
    },
    rewardModel: {
      ...defaults.rewardModel,
      ...rewardModel,
    },
    birthdayPolicy: {
      ...defaults.birthdayPolicy,
      ...birthdayPolicy,
    },
    joinAnniversaryPolicy: {
      ...defaults.joinAnniversaryPolicy,
      ...joinAnniversaryPolicy,
    },
    timeBasedPromoPolicy: {
      ...defaults.timeBasedPromoPolicy,
      ...timeBasedPromoPolicy,
    },
    learning: {
      ...defaults.learning,
      ...learning,
    },
    onboardingMeta: {
      ...defaults.onboardingMeta,
      ...onboardingMeta,
    },
    overrides: Object.keys(overrides).length > 0 ? overrides : undefined,
    updatedAt: now,
  };
}

export async function countOwnedBusinesses(ctx: any, ownerUserId: Id<'users'>) {
  const rows = await ctx.db
    .query('businesses')
    .withIndex('by_ownerUserId', (q: any) => q.eq('ownerUserId', ownerUserId))
    .collect();
  return rows.filter((row: any) => row.isActive !== false).length;
}

export async function assertMvpAdditionalBusinessCreationAllowed(
  ctx: any,
  ownerUserId: Id<'users'>,
  options?: { allowAdditional?: boolean }
) {
  if (options?.allowAdditional === true) {
    return;
  }
  if (MVP_FEATURE_FLAGS.additionalBusinessCreationEnabled) {
    return;
  }
  const existingCount = await countOwnedBusinesses(ctx, ownerUserId);
  if (existingCount > 0) {
    throw new Error('ADDITIONAL_BUSINESS_CREATION_DISABLED');
  }
}

export async function createBusinessForOwner(
  ctx: any,
  input: BusinessCreationInput
) {
  assertRegistrationOpen();
  const now = input.now ?? Date.now();
  await assertMvpAdditionalBusinessCreationAllowed(ctx, input.ownerUserId, {
    allowAdditional: input.allowAdditional === true,
  });
  const normalizedAddress = normalizeBusinessAddressInput(input.address);

  const businessPublicId = await generateUniquePublicId(ctx);
  const joinCode = await generateUniqueJoinCode(ctx);

  const businessId = await ctx.db.insert('businesses', {
    ownerUserId: input.ownerUserId,
    externalId: input.externalId,
    businessPublicId,
    joinCode,
    name: input.name,
    logoUrl: input.logoUrl,
    colors: input.colors,
    // New owners prepare a draft, then pay before activating. Existing
    // accounts and historical trial periods are never rewritten here.
    subscriptionPlan: 'starter',
    subscriptionStatus: 'inactive',
    subscriptionStartAt: null,
    subscriptionEndAt: null,
    billingPeriod: null,
    customerSegmentationConfig: {
      ...DEFAULT_CUSTOMER_SEGMENTATION_CONFIG,
      updatedAt: now,
    },
    businessRetentionProfile: buildDefaultBusinessRetentionProfile(now),
    location: normalizedAddress.location,
    discoveryH3R5: getDiscoveryH3Cell(normalizedAddress.location) ?? undefined,
    placeId: normalizedAddress.placeId,
    formattedAddress: normalizedAddress.formattedAddress,
    city: normalizedAddress.city,
    street: normalizedAddress.street,
    streetNumber: normalizedAddress.streetNumber,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });

  await ensureBusinessOwnerStaff(ctx, businessId, input.ownerUserId, now);
  await ensureBusinessBillingAccount(ctx, {
    businessId,
    ownerUserId: input.ownerUserId,
    startGeneralFreeTrial: false,
    now,
  });
  await markSmartManagerDirty(ctx, {
    businessId,
    domains: [
      'business',
      'profile',
      'programs',
      'memberships',
      'events',
      'campaigns',
      'team',
      'entitlements',
    ],
    reasons: ['business_created'],
    now,
  });
  return { businessId, businessPublicId, joinCode };
}

type BusinessClosureNotificationAudience = 'customer' | 'staff';

function getBusinessClosureNotificationCopy(
  businessName: string,
  audience: BusinessClosureNotificationAudience
) {
  const title = `${businessName} אינו פעיל כרגע ב-StampAix`;
  if (audience === 'customer') {
    return {
      title,
      body: 'כרטיסיות העסק הוסתרו. הניקובים וההיסטוריה שלך נשמרו ויופיעו שוב אם העסק ישוחזר.',
    };
  }

  return {
    title,
    body: 'הגישה לניהול העסק הופסקה. נתוני העסק נשמרו ויהיו זמינים שוב אם בעל העסק ישחזר אותו.',
  };
}

function isCurrentBusinessClosureOccurrence(
  business: Doc<'businesses'> | null,
  closedAt: number
): business is Doc<'businesses'> {
  if (!business) {
    return false;
  }
  if (isBusinessPermanentDeletionInProgress(business)) {
    return false;
  }
  return Number(business.lastClosedAt ?? business.closedAt ?? 0) === closedAt;
}

async function deliverBusinessClosureNotification(
  ctx: any,
  args: {
    businessId: Id<'businesses'>;
    businessName: string;
    closedAt: number;
    toUserId: Id<'users'>;
    audience: BusinessClosureNotificationAudience;
  }
) {
  const dedupeKey = `business_closed:${String(args.businessId)}:${args.closedAt}:${args.audience}`;
  const existing = await ctx.db
    .query('messageLog')
    .withIndex('by_toUserId_dedupeKey', (q: any) =>
      q.eq('toUserId', args.toUserId).eq('dedupeKey', dedupeKey)
    )
    .first();
  if (existing) {
    return { delivered: false as const, messageId: existing._id };
  }

  const copy = getBusinessClosureNotificationCopy(
    args.businessName,
    args.audience
  );
  const createdAt = Date.now();
  const messageId = await ctx.db.insert('messageLog', {
    businessId: args.businessId,
    campaignId: undefined,
    campaignRunId: undefined,
    campaignFamily: undefined,
    opportunityType: undefined,
    toUserId: args.toUserId,
    channel: 'in_app',
    notificationType: 'business_closed',
    dedupeKey,
    status: 'sent',
    deliveryStatus: 'inbox',
    providerMessageId: undefined,
    inboxPayload: {
      title: copy.title,
      body: copy.body,
      destinationHref: null,
      payload: {
        businessId: String(args.businessId),
        audience: args.audience,
        closedAt: args.closedAt,
      },
      type: 'business_lifecycle',
      createdAt,
    },
    readAt: undefined,
    createdAt,
  });

  await ctx.scheduler.runAfter(
    0,
    internalBusinessApi.sendBusinessClosurePushInternal,
    { messageId }
  );

  return { delivered: true as const, messageId };
}

export const sendBusinessClosurePushInternal = internalMutation({
  args: {
    messageId: v.id('messageLog'),
  },
  handler: async (ctx, { messageId }) => {
    const message = await ctx.db.get(messageId);
    if (
      !message ||
      message.notificationType !== 'business_closed' ||
      message.deliveryStatus !== 'inbox'
    ) {
      return { status: 'already_processed' as const };
    }

    const inboxPayload =
      message.inboxPayload && typeof message.inboxPayload === 'object'
        ? (message.inboxPayload as Record<string, unknown>)
        : null;
    const title =
      inboxPayload && typeof inboxPayload.title === 'string'
        ? inboxPayload.title
        : null;
    const body =
      inboxPayload && typeof inboxPayload.body === 'string'
        ? inboxPayload.body
        : null;
    if (!title || !body) {
      throw new Error('BUSINESS_CLOSURE_NOTIFICATION_PAYLOAD_INVALID');
    }

    try {
      await sendPushNotificationToUser(ctx, {
        businessId: message.businessId,
        toUserId: message.toUserId,
        title,
        body,
        dedupeKey: message.dedupeKey ?? String(message._id),
      });
      await ctx.db.patch(messageId, {
        deliveryStatus: 'inbox_push_attempted',
      });
      return { status: 'attempted' as const };
    } catch {
      await ctx.db.patch(messageId, {
        deliveryStatus: 'inbox_push_failed',
      });
      return { status: 'failed' as const };
    }
  },
});

export const deliverBusinessClosureNotificationInternal = internalMutation({
  args: {
    businessId: v.id('businesses'),
    closedAt: v.number(),
    toUserId: v.id('users'),
    audience: v.union(v.literal('customer'), v.literal('staff')),
  },
  handler: async (ctx, args) => {
    const business = await ctx.db.get(args.businessId);
    if (!isCurrentBusinessClosureOccurrence(business, args.closedAt)) {
      return { status: 'stale_closure' as const };
    }

    const result = await deliverBusinessClosureNotification(ctx, {
      ...args,
      businessName: business.name,
    });
    return {
      status: result.delivered
        ? ('delivered' as const)
        : ('already_delivered' as const),
      messageId: result.messageId,
    };
  },
});

export const processBusinessClosureCustomerBatchInternal = internalMutation({
  args: {
    businessId: v.id('businesses'),
    closedAt: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { businessId, closedAt, cursor }) => {
    const business = await ctx.db.get(businessId);
    if (!isCurrentBusinessClosureOccurrence(business, closedAt)) {
      return {
        status: 'stale_closure' as const,
        scheduledRecipientCount: 0,
      };
    }

    const page = await ctx.db
      .query('memberships')
      .withIndex('by_businessId', (q: any) => q.eq('businessId', businessId))
      .filter((q: any) => q.eq(q.field('isActive'), true))
      .paginate({
        cursor,
        numItems: BUSINESS_CLOSURE_NOTIFICATION_BATCH_SIZE,
      });

    const uniqueCustomerIds = new Map<string, Id<'users'>>();
    for (const membership of page.page) {
      uniqueCustomerIds.set(String(membership.userId), membership.userId);
    }

    for (const customerUserId of uniqueCustomerIds.values()) {
      await ctx.scheduler.runAfter(
        0,
        internalBusinessApi.deliverBusinessClosureNotificationInternal,
        {
          businessId,
          closedAt,
          toUserId: customerUserId,
          audience: 'customer',
        }
      );
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(
        0,
        internalBusinessApi.processBusinessClosureCustomerBatchInternal,
        {
          businessId,
          closedAt,
          cursor: page.continueCursor,
        }
      );
    }

    return {
      status: 'processed' as const,
      scheduledRecipientCount: uniqueCustomerIds.size,
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    };
  },
});

export const processBusinessClosureStaffBatchInternal = internalMutation({
  args: {
    businessId: v.id('businesses'),
    closedAt: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { businessId, closedAt, cursor }) => {
    const business = await ctx.db.get(businessId);
    if (!isCurrentBusinessClosureOccurrence(business, closedAt)) {
      return {
        status: 'stale_closure' as const,
        scheduledRecipientCount: 0,
      };
    }

    const page = await ctx.db
      .query('businessStaff')
      .withIndex('by_businessId', (q: any) => q.eq('businessId', businessId))
      .paginate({
        cursor,
        numItems: BUSINESS_CLOSURE_NOTIFICATION_BATCH_SIZE,
      });

    const uniqueStaffUserIds = new Map<string, Id<'users'>>();
    for (const staffMembership of page.page) {
      const isEmployeeRole =
        staffMembership.staffRole === 'manager' ||
        staffMembership.staffRole === 'staff';
      if (
        !isEmployeeRole ||
        getBusinessStaffStatus(staffMembership) !== 'active' ||
        String(staffMembership.userId) === String(business.ownerUserId)
      ) {
        continue;
      }
      uniqueStaffUserIds.set(
        String(staffMembership.userId),
        staffMembership.userId
      );
    }

    for (const staffUserId of uniqueStaffUserIds.values()) {
      await ctx.scheduler.runAfter(
        0,
        internalBusinessApi.deliverBusinessClosureNotificationInternal,
        {
          businessId,
          closedAt,
          toUserId: staffUserId,
          audience: 'staff',
        }
      );
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(
        0,
        internalBusinessApi.processBusinessClosureStaffBatchInternal,
        {
          businessId,
          closedAt,
          cursor: page.continueCursor,
        }
      );
    }

    return {
      status: 'processed' as const,
      scheduledRecipientCount: uniqueStaffUserIds.size,
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    };
  },
});

export const closeBusinessAccount = mutation({
  args: {
    businessId: v.id('businesses'),
  },
  handler: async (ctx, { businessId }) => {
    const user = await requireCurrentUser(ctx);
    const business = await ctx.db.get(businessId);
    if (!business) {
      throw new Error('BUSINESS_NOT_FOUND');
    }

    const ownerMembership = await ctx.db
      .query('businessStaff')
      .withIndex('by_businessId_userId', (q: any) =>
        q.eq('businessId', businessId).eq('userId', user._id)
      )
      .first();
    if (
      String(business.ownerUserId) !== String(user._id) ||
      !ownerMembership ||
      ownerMembership.staffRole !== 'owner' ||
      getBusinessStaffStatus(ownerMembership) !== 'active'
    ) {
      throw new Error('NOT_AUTHORIZED');
    }
    if (business.isActive !== true) {
      throw new Error('BUSINESS_ALREADY_CLOSED');
    }

    const now = Date.now();
    await ctx.db.patch(businessId, {
      isActive: false,
      closedAt: now,
      lastClosedAt: now,
      closedByUserId: user._id,
      updatedAt: now,
    });

    if (String(user.activeBusinessId ?? '') === String(businessId)) {
      await ctx.db.patch(user._id, {
        activeBusinessId: undefined,
        activeMode: 'customer',
        updatedAt: now,
      });
    }

    await ctx.scheduler.runAfter(
      0,
      internalBusinessApi.processBusinessClosureCustomerBatchInternal,
      {
        businessId,
        closedAt: now,
        cursor: null,
      }
    );
    await ctx.scheduler.runAfter(
      0,
      internalBusinessApi.processBusinessClosureStaffBatchInternal,
      {
        businessId,
        closedAt: now,
        cursor: null,
      }
    );

    return {
      businessId,
      isActive: false as const,
      closedAt: now,
    };
  },
});

export const listMyClosedBusinesses = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const ownedBusinesses = await ctx.db
      .query('businesses')
      .withIndex('by_ownerUserId', (q: any) => q.eq('ownerUserId', user._id))
      .collect();

    return ownedBusinesses
      .filter(
        (business: Doc<'businesses'>) =>
          business.isActive === false &&
          !isBusinessPermanentDeletionInProgress(business)
      )
      .map((business: Doc<'businesses'>) => ({
        businessId: business._id,
        name: business.name,
        logoUrl: business.logoUrl ?? null,
        closedAt: business.closedAt ?? null,
        lastClosedAt: business.lastClosedAt ?? business.closedAt ?? null,
        createdAt: business.createdAt,
      }));
  },
});

export const restoreBusinessAccount = mutation({
  args: {
    businessId: v.id('businesses'),
  },
  handler: async (ctx, { businessId }) => {
    const user = await requireCurrentUser(ctx);
    const business = await ctx.db.get(businessId);
    if (!business) {
      throw new Error('BUSINESS_NOT_FOUND');
    }
    if (String(business.ownerUserId) !== String(user._id)) {
      throw new Error('NOT_AUTHORIZED');
    }
    if (isBusinessPermanentDeletionInProgress(business)) {
      throw new Error('BUSINESS_PERMANENT_DELETION_IN_PROGRESS');
    }
    if (business.isActive !== false) {
      throw new Error('BUSINESS_NOT_CLOSED');
    }

    const now = Date.now();
    await ctx.db.patch(businessId, {
      isActive: true,
      closedAt: undefined,
      closedByUserId: undefined,
      lastRestoredAt: now,
      updatedAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: [
        'business',
        'profile',
        'programs',
        'memberships',
        'events',
        'campaigns',
        'team',
        'entitlements',
      ],
      reasons: ['business_restored'],
      now,
    });

    return {
      businessId,
      isActive: true as const,
      lastClosedAt: business.lastClosedAt ?? business.closedAt ?? null,
      lastRestoredAt: now,
    };
  },
});

export const createBusiness = mutation({
  args: {
    name: v.string(),
    externalId: v.string(),
    logoUrl: v.optional(v.string()),
    colors: v.optional(v.any()),
    formattedAddress: v.string(),
    placeId: v.string(),
    lat: v.number(),
    lng: v.number(),
    city: v.string(),
    street: v.string(),
    streetNumber: v.string(),
    businessReferralCode: v.optional(v.string()),
  },
  handler: async (
    ctx,
    {
      name,
      externalId,
      logoUrl,
      colors,
      formattedAddress,
      placeId,
      lat,
      lng,
      city,
      street,
      streetNumber,
      businessReferralCode,
    }
  ) => {
    const user = await requireCurrentUser(ctx);
    const normalizedName = name.trim();
    const normalizedExternalId = externalId.trim();
    if (!normalizedName) {
      throw new Error('NAME_REQUIRED');
    }
    if (!normalizedExternalId) {
      throw new Error('EXTERNAL_ID_REQUIRED');
    }

    const existing = await ctx.db
      .query('businesses')
      .withIndex('by_externalId', (q: any) =>
        q.eq('externalId', normalizedExternalId)
      )
      .first();

    if (existing) {
      throw new Error('EXTERNAL_ID_TAKEN');
    }

    const { businessId } = await createBusinessForOwner(ctx, {
      ownerUserId: user._id,
      externalId: normalizedExternalId,
      name: normalizedName,
      logoUrl,
      colors,
      address: {
        formattedAddress,
        placeId,
        lat,
        lng,
        city,
        street,
        streetNumber,
      },
      now: Date.now(),
    });

    const normalizedReferralCode = businessReferralCode?.trim();
    if (normalizedReferralCode) {
      try {
        await ctx.runMutation(
          internal.referrals.linkBusinessReferralToNewBusiness,
          {
            newBusinessId: businessId,
            createdByUserId: user._id,
            referralCode: normalizedReferralCode,
          }
        );
      } catch {
        // Invalid B2B referral code must not block business creation flow.
      }
    }

    return { businessId };
  },
});

export const createOrResumeBusinessOnboarding = mutation({
  args: {
    existingBusinessId: v.optional(v.id('businesses')),
    name: v.string(),
    externalId: v.string(),
    logoUrl: v.optional(v.string()),
    colors: v.optional(v.any()),
    shortDescription: v.string(),
    businessPhone: v.string(),
    serviceTypes: v.array(BUSINESS_SERVICE_TYPE_UNION),
    serviceTags: v.array(v.string()),
    discoverySource: v.optional(v.string()),
    reason: v.optional(v.string()),
    usageAreas: v.optional(v.array(v.string())),
    ownerAgeRange: v.optional(v.string()),
    businessExample: v.optional(v.string()),
    cadenceBand: v.optional(v.string()),
    birthdayCampaignRelevant: v.optional(v.boolean()),
    joinAnniversaryCampaignRelevant: v.optional(v.boolean()),
    weakTimePromosRelevant: v.optional(v.boolean()),
    formattedAddress: v.string(),
    placeId: v.string(),
    lat: v.number(),
    lng: v.number(),
    city: v.string(),
    street: v.string(),
    streetNumber: v.string(),
    businessReferralCode: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const now = Date.now();
    const normalizedName = normalizeBusinessName(args.name);
    const normalizedExternalId = args.externalId.trim();
    if (!normalizedExternalId) {
      throw new Error('EXTERNAL_ID_REQUIRED');
    }
    const normalizedShortDescription = normalizeBusinessShortDescription(
      args.shortDescription
    );
    const normalizedBusinessPhone = normalizeBusinessPhone(args.businessPhone);
    const normalizedServiceTypes = normalizeServiceTypes(args.serviceTypes);
    const normalizedServiceTags = normalizeServiceTags(args.serviceTags);
    const normalizedAddress = normalizeBusinessAddressInput({
      formattedAddress: args.formattedAddress,
      placeId: args.placeId,
      lat: args.lat,
      lng: args.lng,
      city: args.city,
      street: args.street,
      streetNumber: args.streetNumber,
    });

    const normalizedDiscoverySource =
      normalizeOnboardingChoiceInput<BusinessDiscoverySource>(
        args.discoverySource,
        BUSINESS_DISCOVERY_SOURCE_SET,
        'BUSINESS_DISCOVERY_SOURCE_INVALID'
      );
    const normalizedReason = normalizeOnboardingChoiceInput<BusinessReason>(
      args.reason,
      BUSINESS_REASON_SET,
      'BUSINESS_REASON_INVALID'
    );
    const normalizedUsageAreas = normalizeOnboardingUsageAreasInput(
      args.usageAreas
    );
    const normalizedOwnerAgeRange =
      normalizeOnboardingChoiceInput<BusinessOwnerAgeRange>(
        args.ownerAgeRange,
        BUSINESS_OWNER_AGE_RANGE_SET,
        'BUSINESS_OWNER_AGE_RANGE_INVALID'
      );
    const normalizedBusinessExample =
      normalizeOnboardingChoiceInput<BusinessExample>(
        args.businessExample,
        BUSINESS_EXAMPLE_SET,
        'BUSINESS_EXAMPLE_INVALID'
      );
    const normalizedCadenceBand = normalizeOnboardingChoiceInput<CadenceBand>(
      args.cadenceBand,
      CADENCE_BAND_SET,
      'BUSINESS_CADENCE_INVALID'
    );
    const normalizedBirthdayCampaignRelevant = normalizeOnboardingBooleanInput(
      args.birthdayCampaignRelevant
    );
    const normalizedJoinAnniversaryCampaignRelevant =
      normalizeOnboardingBooleanInput(args.joinAnniversaryCampaignRelevant);
    const normalizedWeakTimePromosRelevant = normalizeOnboardingBooleanInput(
      args.weakTimePromosRelevant
    );

    const onboardingSnapshot = {
      ...(normalizedDiscoverySource
        ? { discoverySource: normalizedDiscoverySource }
        : {}),
      ...(normalizedReason ? { reason: normalizedReason } : {}),
      ...(normalizedUsageAreas ? { usageAreas: normalizedUsageAreas } : {}),
      ...(normalizedOwnerAgeRange
        ? { ownerAgeRange: normalizedOwnerAgeRange }
        : {}),
      ...(normalizedBusinessExample
        ? { businessExample: normalizedBusinessExample }
        : {}),
      ...(normalizedCadenceBand ? { cadenceBand: normalizedCadenceBand } : {}),
      ...(typeof normalizedBirthdayCampaignRelevant === 'boolean'
        ? { birthdayCampaignRelevant: normalizedBirthdayCampaignRelevant }
        : {}),
      ...(typeof normalizedJoinAnniversaryCampaignRelevant === 'boolean'
        ? {
            joinAnniversaryCampaignRelevant:
              normalizedJoinAnniversaryCampaignRelevant,
          }
        : {}),
      ...(typeof normalizedWeakTimePromosRelevant === 'boolean'
        ? { weakTimePromosRelevant: normalizedWeakTimePromosRelevant }
        : {}),
      collectedAt: now,
    };

    const existingByExternalId = await ctx.db
      .query('businesses')
      .withIndex('by_externalId', (q: any) =>
        q.eq('externalId', normalizedExternalId)
      )
      .first();
    const existingById = args.existingBusinessId
      ? await ctx.db.get(args.existingBusinessId)
      : null;
    const existing = existingByExternalId ?? existingById;

    if (existing) {
      if (String(existing.ownerUserId) !== String(user._id)) {
        throw new Error('EXTERNAL_ID_TAKEN');
      }
      if (existing.isActive !== true) {
        throw new Error('BUSINESS_CLOSED');
      }
      if (
        existingByExternalId &&
        existingById &&
        String(existingByExternalId._id) !== String(existingById._id)
      ) {
        throw new Error('EXTERNAL_ID_TAKEN');
      }

      await ensureBusinessOwnerStaff(ctx, existing._id, user._id, now);
      await ctx.db.patch(existing._id, {
        externalId: normalizedExternalId,
        name: normalizedName,
        logoUrl: args.logoUrl,
        colors: args.colors,
        shortDescription: normalizedShortDescription || undefined,
        businessPhone: normalizedBusinessPhone || undefined,
        serviceTypes:
          normalizedServiceTypes.length > 0
            ? normalizedServiceTypes
            : undefined,
        serviceTags:
          normalizedServiceTags.length > 0 ? normalizedServiceTags : undefined,
        onboardingSnapshot,
        onboardingResearchPurgeAfter: now + ONBOARDING_RESEARCH_RETENTION_MS,
        onboardingResearchMinimizedAt: undefined,
        location: normalizedAddress.location,
        discoveryH3R5:
          getDiscoveryH3Cell(normalizedAddress.location) ?? undefined,
        placeId: normalizedAddress.placeId,
        formattedAddress: normalizedAddress.formattedAddress,
        city: normalizedAddress.city,
        street: normalizedAddress.street,
        streetNumber: normalizedAddress.streetNumber,
        updatedAt: now,
      });

      await markSmartManagerDirty(ctx, {
        businessId: existing._id,
        domains: ['business', 'profile'],
        reasons: ['business_onboarding_saved'],
        now,
      });

      return { businessId: existing._id, reused: true };
    }

    const { businessId } = await createBusinessForOwner(ctx, {
      ownerUserId: user._id,
      externalId: normalizedExternalId,
      name: normalizedName,
      logoUrl: args.logoUrl,
      colors: args.colors,
      address: {
        formattedAddress: normalizedAddress.formattedAddress,
        placeId: normalizedAddress.placeId,
        lat: normalizedAddress.location.lat,
        lng: normalizedAddress.location.lng,
        city: normalizedAddress.city,
        street: normalizedAddress.street,
        streetNumber: normalizedAddress.streetNumber,
      },
      now,
    });

    await ctx.db.patch(businessId, {
      shortDescription: normalizedShortDescription || undefined,
      businessPhone: normalizedBusinessPhone || undefined,
      serviceTypes:
        normalizedServiceTypes.length > 0 ? normalizedServiceTypes : undefined,
      serviceTags:
        normalizedServiceTags.length > 0 ? normalizedServiceTags : undefined,
      onboardingSnapshot,
      onboardingResearchPurgeAfter: now + ONBOARDING_RESEARCH_RETENTION_MS,
      onboardingResearchMinimizedAt: undefined,
      updatedAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['business', 'profile'],
      reasons: ['business_onboarding_saved'],
      now,
    });

    const normalizedReferralCode = args.businessReferralCode?.trim();
    if (normalizedReferralCode) {
      try {
        await ctx.runMutation(
          internal.referrals.linkBusinessReferralToNewBusiness,
          {
            newBusinessId: businessId,
            createdByUserId: user._id,
            referralCode: normalizedReferralCode,
          }
        );
      } catch {
        // Invalid B2B referral code must not block business creation flow.
      }
    }

    return { businessId, reused: false };
  },
});

export const updateBusinessAddress = mutation({
  args: {
    businessId: v.id('businesses'),
    expectedUpdatedAt: v.optional(v.number()),
    formattedAddress: v.string(),
    placeId: v.string(),
    lat: v.number(),
    lng: v.number(),
    city: v.string(),
    street: v.string(),
    streetNumber: v.string(),
  },
  handler: async (
    ctx,
    {
      businessId,
      expectedUpdatedAt,
      formattedAddress,
      placeId,
      lat,
      lng,
      city,
      street,
      streetNumber,
    }
  ) => {
    await requireActorHasBusinessCapability(
      ctx,
      businessId,
      'edit_business_profile'
    );
    const business = await ctx.db.get(businessId);
    if (!business || business.isActive !== true) {
      throw new Error('BUSINESS_INACTIVE');
    }
    assertExpectedUpdatedAt({
      entity: 'business',
      entityId: String(businessId),
      expectedUpdatedAt,
      actualUpdatedAt: business.updatedAt,
    });
    const normalizedAddress = normalizeBusinessAddressInput({
      formattedAddress,
      placeId,
      lat,
      lng,
      city,
      street,
      streetNumber,
    });

    const updatedAt = Date.now();
    await ctx.db.patch(businessId, {
      location: normalizedAddress.location,
      discoveryH3R5:
        getDiscoveryH3Cell(normalizedAddress.location) ?? undefined,
      placeId: normalizedAddress.placeId,
      formattedAddress: normalizedAddress.formattedAddress,
      city: normalizedAddress.city,
      street: normalizedAddress.street,
      streetNumber: normalizedAddress.streetNumber,
      updatedAt,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['business', 'profile'],
      reasons: ['business_address_updated'],
      now: updatedAt,
    });

    return { businessId, updatedAt };
  },
});

function normalizeBusinessName(value: string) {
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    throw new Error('BUSINESS_NAME_REQUIRED');
  }
  if (normalized.length > BUSINESS_NAME_MAX_LENGTH) {
    throw new Error('BUSINESS_NAME_TOO_LONG');
  }
  return normalized;
}

function normalizeBusinessShortDescription(value: string) {
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return '';
  }
  if (normalized.length > BUSINESS_SHORT_DESCRIPTION_MAX_LENGTH) {
    throw new Error('BUSINESS_SHORT_DESCRIPTION_TOO_LONG');
  }
  return normalized;
}

function normalizeBusinessPhone(value: string) {
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return '';
  }
  if (normalized.length > BUSINESS_PHONE_MAX_LENGTH) {
    throw new Error('BUSINESS_PHONE_TOO_LONG');
  }
  if (!/^[0-9+()\-\s]+$/.test(normalized)) {
    throw new Error('BUSINESS_PHONE_INVALID');
  }
  return normalized;
}

function normalizeServiceTypes(values: BusinessServiceType[]) {
  const unique: BusinessServiceType[] = [];

  for (const value of values) {
    if (!BUSINESS_SERVICE_TYPE_SET.has(value)) {
      throw new Error('BUSINESS_SERVICE_TYPE_INVALID');
    }
    if (!unique.includes(value)) {
      unique.push(value);
    }
  }

  if (unique.length > BUSINESS_SERVICE_TYPE_MAX_COUNT) {
    throw new Error('BUSINESS_SERVICE_TYPES_TOO_MANY');
  }

  return unique;
}

function sanitizeServiceTypes(values: string[] | undefined) {
  const unique: BusinessServiceType[] = [];
  if (!values) {
    return unique;
  }

  for (const value of values) {
    if (!BUSINESS_SERVICE_TYPE_SET.has(value)) {
      continue;
    }
    const typedValue = value as BusinessServiceType;
    if (!unique.includes(typedValue)) {
      unique.push(typedValue);
    }
    if (unique.length >= BUSINESS_SERVICE_TYPE_MAX_COUNT) {
      break;
    }
  }

  return unique;
}

function normalizeServiceTags(values: string[]) {
  const unique: string[] = [];
  for (const value of values) {
    const normalized = value.trim().replace(/\s+/g, ' ');
    if (!normalized) {
      continue;
    }
    if (normalized.length < BUSINESS_SERVICE_TAG_MIN_LENGTH) {
      throw new Error('BUSINESS_SERVICE_TAG_TOO_SHORT');
    }
    if (normalized.length > BUSINESS_SERVICE_TAG_MAX_LENGTH) {
      throw new Error('BUSINESS_SERVICE_TAG_TOO_LONG');
    }
    if (!unique.includes(normalized)) {
      unique.push(normalized);
    }
  }

  if (unique.length > BUSINESS_SERVICE_TAG_MAX_COUNT) {
    throw new Error('BUSINESS_SERVICE_TAGS_TOO_MANY');
  }

  return unique;
}

function sanitizeServiceTags(values: string[] | undefined) {
  const unique: string[] = [];
  if (!values) {
    return unique;
  }

  for (const value of values) {
    const normalized = value.trim().replace(/\s+/g, ' ');
    if (!normalized) {
      continue;
    }
    if (
      normalized.length < BUSINESS_SERVICE_TAG_MIN_LENGTH ||
      normalized.length > BUSINESS_SERVICE_TAG_MAX_LENGTH
    ) {
      continue;
    }
    if (!unique.includes(normalized)) {
      unique.push(normalized);
    }
    if (unique.length >= BUSINESS_SERVICE_TAG_MAX_COUNT) {
      break;
    }
  }

  return unique;
}

function normalizeOptionalText(value: string | undefined) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().replace(/\s+/g, ' ');
}

function sanitizeOnboardingChoice<T extends string>(
  value: string | undefined,
  allowedSet: Set<string>
) {
  const normalized = normalizeOptionalText(value);
  if (!normalized) {
    return undefined;
  }
  if (!allowedSet.has(normalized)) {
    return undefined;
  }
  return normalized as T;
}

function sanitizeOnboardingUsageAreas(
  value: string[] | undefined
): BusinessUsageArea[] {
  const unique: BusinessUsageArea[] = [];
  if (!value) {
    return unique;
  }
  for (const area of value) {
    const normalized = normalizeOptionalText(area);
    if (!normalized) {
      continue;
    }
    if (!BUSINESS_USAGE_AREA_SET.has(normalized)) {
      continue;
    }
    const typedValue = normalized as BusinessUsageArea;
    if (!unique.includes(typedValue)) {
      unique.push(typedValue);
    }
  }
  return unique;
}

function normalizeOnboardingChoiceInput<T extends string>(
  value: string | undefined,
  allowedSet: Set<string>,
  errorCode: string
) {
  if (value === undefined) {
    return undefined;
  }
  const normalized = normalizeOptionalText(value);
  if (!normalized || !allowedSet.has(normalized)) {
    throw new Error(errorCode);
  }
  return normalized as T;
}

function normalizeOnboardingBooleanInput(value: boolean | undefined) {
  if (value === undefined) {
    return undefined;
  }
  return value === true;
}

function sanitizeOnboardingBoolean(value: unknown) {
  if (value === true || value === false) {
    return value;
  }
  return undefined;
}

function normalizeOnboardingUsageAreasInput(value: string[] | undefined) {
  if (value === undefined) {
    return undefined;
  }
  const unique: BusinessUsageArea[] = [];
  for (const area of value) {
    const normalized = normalizeOptionalText(area);
    if (!normalized || !BUSINESS_USAGE_AREA_SET.has(normalized)) {
      throw new Error('BUSINESS_USAGE_AREA_INVALID');
    }
    const typedValue = normalized as BusinessUsageArea;
    if (!unique.includes(typedValue)) {
      unique.push(typedValue);
    }
  }
  if (unique.length === 0) {
    throw new Error('BUSINESS_USAGE_AREAS_REQUIRED');
  }
  return unique;
}

function sanitizeBusinessOnboardingSnapshot(snapshot: unknown) {
  if (!snapshot || typeof snapshot !== 'object') {
    return null;
  }

  const source = snapshot as Record<string, unknown>;
  const discoverySource = sanitizeOnboardingChoice<BusinessDiscoverySource>(
    typeof source.discoverySource === 'string'
      ? source.discoverySource
      : undefined,
    BUSINESS_DISCOVERY_SOURCE_SET
  );
  const reason = sanitizeOnboardingChoice<BusinessReason>(
    typeof source.reason === 'string' ? source.reason : undefined,
    BUSINESS_REASON_SET
  );
  const usageAreas = sanitizeOnboardingUsageAreas(
    Array.isArray(source.usageAreas)
      ? source.usageAreas.filter(
          (entry): entry is string => typeof entry === 'string'
        )
      : undefined
  );
  const ownerAgeRange = sanitizeOnboardingChoice<BusinessOwnerAgeRange>(
    typeof source.ownerAgeRange === 'string' ? source.ownerAgeRange : undefined,
    BUSINESS_OWNER_AGE_RANGE_SET
  );
  const businessExample = sanitizeOnboardingChoice<BusinessExample>(
    typeof source.businessExample === 'string'
      ? source.businessExample
      : undefined,
    BUSINESS_EXAMPLE_SET
  );
  const cadenceBand = sanitizeOnboardingChoice<CadenceBand>(
    typeof source.cadenceBand === 'string' ? source.cadenceBand : undefined,
    CADENCE_BAND_SET
  );
  const birthdayCampaignRelevant = sanitizeOnboardingBoolean(
    source.birthdayCampaignRelevant
  );
  const joinAnniversaryCampaignRelevant = sanitizeOnboardingBoolean(
    source.joinAnniversaryCampaignRelevant
  );
  const weakTimePromosRelevant = sanitizeOnboardingBoolean(
    source.weakTimePromosRelevant
  );
  const collectedAt = Number.isFinite(source.collectedAt)
    ? Math.max(0, Math.floor(Number(source.collectedAt)))
    : undefined;

  const normalizedSnapshot: BusinessOnboardingSnapshotView = {};
  if (discoverySource) {
    normalizedSnapshot.discoverySource = discoverySource;
  }
  if (reason) {
    normalizedSnapshot.reason = reason;
  }
  if (usageAreas.length > 0) {
    normalizedSnapshot.usageAreas = usageAreas;
  }
  if (ownerAgeRange) {
    normalizedSnapshot.ownerAgeRange = ownerAgeRange;
  }
  if (businessExample) {
    normalizedSnapshot.businessExample = businessExample;
  }
  if (cadenceBand) {
    normalizedSnapshot.cadenceBand = cadenceBand;
  }
  if (birthdayCampaignRelevant !== undefined) {
    normalizedSnapshot.birthdayCampaignRelevant = birthdayCampaignRelevant;
  }
  if (joinAnniversaryCampaignRelevant !== undefined) {
    normalizedSnapshot.joinAnniversaryCampaignRelevant =
      joinAnniversaryCampaignRelevant;
  }
  if (weakTimePromosRelevant !== undefined) {
    normalizedSnapshot.weakTimePromosRelevant = weakTimePromosRelevant;
  }
  if (collectedAt !== undefined) {
    normalizedSnapshot.collectedAt = collectedAt;
  }

  return Object.keys(normalizedSnapshot).length > 0 ? normalizedSnapshot : null;
}

function hasBusinessAddress(business: {
  formattedAddress?: string;
  placeId?: string;
  location?: { lat?: number; lng?: number } | null;
}) {
  return (
    normalizeOptionalText(business.formattedAddress).length > 0 &&
    normalizeOptionalText(business.placeId).length > 0 &&
    Number.isFinite(business.location?.lat) &&
    Number.isFinite(business.location?.lng)
  );
}

export function computeBusinessProfileCompletion(business: {
  name: string;
  shortDescription?: string;
  businessPhone?: string;
  formattedAddress?: string;
  placeId?: string;
  location?: { lat?: number; lng?: number } | null;
  serviceTypes?: string[];
  serviceTags?: string[];
  onboardingSnapshot?: unknown;
  onboardingResearchMinimizedAt?: number;
}) {
  const missingFields: BusinessProfileCompletionField[] = [];
  const researchWasMinimized = Number.isFinite(
    business.onboardingResearchMinimizedAt
  );
  const onboardingSnapshot =
    sanitizeBusinessOnboardingSnapshot(business.onboardingSnapshot) ?? null;
  if (!normalizeOptionalText(business.name)) {
    missingFields.push('name');
  }
  if (!normalizeOptionalText(business.shortDescription)) {
    missingFields.push('shortDescription');
  }
  if (!normalizeOptionalText(business.businessPhone)) {
    missingFields.push('businessPhone');
  }
  if (!hasBusinessAddress(business)) {
    missingFields.push('address');
  }
  if (sanitizeServiceTypes(business.serviceTypes).length === 0) {
    missingFields.push('serviceTypes');
  }
  if (sanitizeServiceTags(business.serviceTags).length === 0) {
    missingFields.push('serviceTags');
  }
  if (!researchWasMinimized && !onboardingSnapshot?.discoverySource) {
    missingFields.push('discoverySource');
  }
  if (!onboardingSnapshot?.reason) {
    missingFields.push('reason');
  }
  if ((onboardingSnapshot?.usageAreas?.length ?? 0) === 0) {
    missingFields.push('usageAreas');
  }
  if (!researchWasMinimized && !onboardingSnapshot?.businessExample) {
    missingFields.push('businessExample');
  }
  if (typeof onboardingSnapshot?.birthdayCampaignRelevant !== 'boolean') {
    missingFields.push('birthdayCampaignRelevant');
  }
  if (
    typeof onboardingSnapshot?.joinAnniversaryCampaignRelevant !== 'boolean'
  ) {
    missingFields.push('joinAnniversaryCampaignRelevant');
  }
  if (typeof onboardingSnapshot?.weakTimePromosRelevant !== 'boolean') {
    missingFields.push('weakTimePromosRelevant');
  }

  return {
    isComplete: missingFields.length === 0,
    missingFields,
  };
}

export const getBusinessSettings = query({
  args: {
    businessId: v.optional(v.id('businesses')),
  },
  handler: async (ctx, { businessId }) => {
    if (!businessId) {
      return null;
    }

    await requireActorIsStaffForBusiness(ctx, businessId);
    const business = await ctx.db.get(businessId);
    if (!business || business.isActive !== true) {
      throw new Error('BUSINESS_INACTIVE');
    }

    const onboardingSnapshot = sanitizeBusinessOnboardingSnapshot(
      business.onboardingSnapshot
    );
    const profileCompletion = computeBusinessProfileCompletion(business);

    return {
      businessId: business._id,
      name: business.name,
      shortDescription: business.shortDescription ?? '',
      businessPhone: business.businessPhone ?? '',
      serviceTypes: sanitizeServiceTypes(business.serviceTypes),
      serviceTags: sanitizeServiceTags(business.serviceTags),
      onboardingSnapshot,
      formattedAddress: business.formattedAddress ?? '',
      placeId: business.placeId ?? '',
      location: business.location ?? null,
      city: business.city ?? '',
      street: business.street ?? '',
      streetNumber: business.streetNumber ?? '',
      logoUrl: business.logoUrl ?? null,
      colors: business.colors ?? null,
      profileCompletion,
      updatedAt: business.updatedAt,
    };
  },
});

export const assertBusinessOnboardingReady = mutation({
  args: {
    businessId: v.id('businesses'),
  },
  handler: async (ctx, { businessId }) => {
    await requireActorHasBusinessCapability(
      ctx,
      businessId,
      'edit_business_profile'
    );
    const business = await ctx.db.get(businessId);
    if (!business || business.isActive !== true) {
      throw new Error('BUSINESS_INACTIVE');
    }

    const profileCompletion = computeBusinessProfileCompletion(business);
    if (!profileCompletion.isComplete) {
      throw new Error(
        `BUSINESS_PROFILE_INCOMPLETE:${profileCompletion.missingFields.join(',')}`
      );
    }

    return {
      businessId,
      profileCompletion,
    };
  },
});

export const updateBusinessProfile = mutation({
  args: {
    businessId: v.id('businesses'),
    expectedUpdatedAt: v.optional(v.number()),
    name: v.string(),
    shortDescription: v.string(),
    businessPhone: v.string(),
    serviceTypes: v.array(BUSINESS_SERVICE_TYPE_UNION),
    serviceTags: v.array(v.string()),
  },
  handler: async (
    ctx,
    {
      businessId,
      expectedUpdatedAt,
      name,
      shortDescription,
      businessPhone,
      serviceTypes,
      serviceTags,
    }
  ) => {
    await requireActorHasBusinessCapability(
      ctx,
      businessId,
      'edit_business_profile'
    );
    const business = await ctx.db.get(businessId);
    if (!business || business.isActive !== true) {
      throw new Error('BUSINESS_INACTIVE');
    }
    assertExpectedUpdatedAt({
      entity: 'business',
      entityId: String(businessId),
      expectedUpdatedAt,
      actualUpdatedAt: business.updatedAt,
    });

    const normalizedName = normalizeBusinessName(name);
    const normalizedShortDescription =
      normalizeBusinessShortDescription(shortDescription);
    const normalizedBusinessPhone = normalizeBusinessPhone(businessPhone);
    const normalizedServiceTypes = normalizeServiceTypes(serviceTypes);
    const normalizedServiceTags = normalizeServiceTags(serviceTags);
    const updatedAt = Date.now();

    await ctx.db.patch(businessId, {
      name: normalizedName,
      shortDescription: normalizedShortDescription || undefined,
      businessPhone: normalizedBusinessPhone || undefined,
      serviceTypes:
        normalizedServiceTypes.length > 0 ? normalizedServiceTypes : undefined,
      serviceTags:
        normalizedServiceTags.length > 0 ? normalizedServiceTags : undefined,
      updatedAt,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['business', 'profile'],
      reasons: ['business_profile_updated'],
      now: updatedAt,
    });

    return {
      businessId,
      name: normalizedName,
      shortDescription: normalizedShortDescription,
      businessPhone: normalizedBusinessPhone,
      serviceTypes: normalizedServiceTypes,
      serviceTags: normalizedServiceTags,
      updatedAt,
    };
  },
});

function normalizeLogoContentType(contentType: string | null | undefined) {
  const base = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'image/jpg' || base === 'image/pjpeg') {
    return 'image/jpeg';
  }
  if (base === 'image/jpeg' || base === 'image/png' || base === 'image/webp') {
    return base;
  }
  return null;
}

export const generateBusinessLogoUploadUrl = mutation({
  args: {
    businessId: v.id('businesses'),
  },
  handler: async (ctx, { businessId }) => {
    await requireActorHasBusinessCapability(
      ctx,
      businessId,
      'edit_business_profile'
    );
    const business = await ctx.db.get(businessId);
    if (!business || business.isActive !== true) {
      throw new Error('BUSINESS_INACTIVE');
    }
    const uploadUrl = await ctx.storage.generateUploadUrl();
    return { uploadUrl };
  },
});

export const setBusinessLogo = mutation({
  args: {
    businessId: v.id('businesses'),
    expectedUpdatedAt: v.optional(v.number()),
    storageId: v.optional(v.id('_storage')),
    remove: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    { businessId, expectedUpdatedAt, storageId, remove }
  ) => {
    await requireActorHasBusinessCapability(
      ctx,
      businessId,
      'edit_business_profile'
    );
    const business = await ctx.db.get(businessId);
    if (!business || business.isActive !== true) {
      throw new Error('BUSINESS_INACTIVE');
    }
    assertExpectedUpdatedAt({
      entity: 'business',
      entityId: String(businessId),
      expectedUpdatedAt,
      actualUpdatedAt: business.updatedAt,
    });

    const updatedAt = Date.now();
    let logoUrl: string | undefined;
    if (remove === true) {
      logoUrl = undefined;
    } else {
      if (!storageId) {
        throw new Error('LOGO_FILE_MISSING');
      }
      const metadata = await ctx.storage.getMetadata(storageId);
      if (!metadata) {
        throw new Error('LOGO_FILE_MISSING');
      }
      if (!normalizeLogoContentType(metadata.contentType)) {
        throw new Error('LOGO_FILE_TYPE');
      }
      if (metadata.size > 2 * 1024 * 1024) {
        throw new Error('LOGO_FILE_TOO_LARGE');
      }
      const resolvedUrl = await ctx.storage.getUrl(storageId);
      if (!resolvedUrl) {
        throw new Error('LOGO_FILE_MISSING');
      }
      logoUrl = resolvedUrl;
    }

    await ctx.db.patch(businessId, {
      logoUrl,
      updatedAt,
    });
    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['business', 'profile'],
      reasons: ['business_logo_updated'],
      now: updatedAt,
    });

    return {
      businessId,
      logoUrl: logoUrl ?? null,
      updatedAt,
    };
  },
});

export const saveBusinessOnboardingSnapshot = mutation({
  args: {
    businessId: v.id('businesses'),
    discoverySource: v.optional(v.string()),
    reason: v.optional(v.string()),
    usageAreas: v.optional(v.array(v.string())),
    ownerAgeRange: v.optional(v.string()),
    businessExample: v.optional(v.string()),
    cadenceBand: v.optional(v.string()),
    birthdayCampaignRelevant: v.optional(v.boolean()),
    joinAnniversaryCampaignRelevant: v.optional(v.boolean()),
    weakTimePromosRelevant: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    {
      businessId,
      discoverySource,
      reason,
      usageAreas,
      ownerAgeRange,
      businessExample,
      cadenceBand,
      birthdayCampaignRelevant,
      joinAnniversaryCampaignRelevant,
      weakTimePromosRelevant,
    }
  ) => {
    await requireActorHasBusinessCapability(
      ctx,
      businessId,
      'edit_business_profile'
    );
    const business = await ctx.db.get(businessId);
    if (!business || business.isActive !== true) {
      throw new Error('BUSINESS_INACTIVE');
    }

    const normalizedDiscoverySource =
      normalizeOnboardingChoiceInput<BusinessDiscoverySource>(
        discoverySource,
        BUSINESS_DISCOVERY_SOURCE_SET,
        'BUSINESS_DISCOVERY_SOURCE_INVALID'
      );
    const normalizedReason = normalizeOnboardingChoiceInput<BusinessReason>(
      reason,
      BUSINESS_REASON_SET,
      'BUSINESS_REASON_INVALID'
    );
    const normalizedUsageAreas = normalizeOnboardingUsageAreasInput(usageAreas);
    const normalizedOwnerAgeRange =
      normalizeOnboardingChoiceInput<BusinessOwnerAgeRange>(
        ownerAgeRange,
        BUSINESS_OWNER_AGE_RANGE_SET,
        'BUSINESS_OWNER_AGE_RANGE_INVALID'
      );
    const normalizedBusinessExample =
      normalizeOnboardingChoiceInput<BusinessExample>(
        businessExample,
        BUSINESS_EXAMPLE_SET,
        'BUSINESS_EXAMPLE_INVALID'
      );
    const normalizedCadenceBand = normalizeOnboardingChoiceInput<CadenceBand>(
      cadenceBand,
      CADENCE_BAND_SET,
      'BUSINESS_CADENCE_INVALID'
    );
    const normalizedBirthdayCampaignRelevant = normalizeOnboardingBooleanInput(
      birthdayCampaignRelevant
    );
    const normalizedJoinAnniversaryCampaignRelevant =
      normalizeOnboardingBooleanInput(joinAnniversaryCampaignRelevant);
    const normalizedWeakTimePromosRelevant = normalizeOnboardingBooleanInput(
      weakTimePromosRelevant
    );

    const existingSnapshot =
      sanitizeBusinessOnboardingSnapshot(business.onboardingSnapshot) ?? {};
    const now = Date.now();
    const effectiveBusinessExample =
      normalizedBusinessExample ?? existingSnapshot.businessExample;
    const exampleDefaults = effectiveBusinessExample
      ? BUSINESS_EXAMPLE_PROFILE_MAP[effectiveBusinessExample]
      : null;
    const effectiveBirthdayCampaignRelevant =
      normalizedBirthdayCampaignRelevant ??
      existingSnapshot.birthdayCampaignRelevant ??
      exampleDefaults?.birthdayRelevant;
    const effectiveJoinAnniversaryCampaignRelevant =
      normalizedJoinAnniversaryCampaignRelevant ??
      existingSnapshot.joinAnniversaryCampaignRelevant ??
      exampleDefaults?.joinAnniversaryRelevant;
    const effectiveWeakTimePromosRelevant =
      normalizedWeakTimePromosRelevant ??
      existingSnapshot.weakTimePromosRelevant ??
      exampleDefaults?.weakTimePromosRelevant;

    const nextSnapshot = {
      ...existingSnapshot,
      discoverySource:
        normalizedDiscoverySource ?? existingSnapshot.discoverySource,
      reason: normalizedReason ?? existingSnapshot.reason,
      usageAreas: normalizedUsageAreas ?? existingSnapshot.usageAreas,
      ownerAgeRange: normalizedOwnerAgeRange ?? existingSnapshot.ownerAgeRange,
      businessExample: effectiveBusinessExample,
      cadenceBand: normalizedCadenceBand ?? existingSnapshot.cadenceBand,
      birthdayCampaignRelevant: effectiveBirthdayCampaignRelevant,
      joinAnniversaryCampaignRelevant: effectiveJoinAnniversaryCampaignRelevant,
      weakTimePromosRelevant: effectiveWeakTimePromosRelevant,
      collectedAt: now,
    };

    const retentionProfile = normalizeBusinessRetentionProfile(
      business.businessRetentionProfile,
      now
    );
    const retentionRepeatModel = asRecord(retentionProfile.repeatModel);
    const retentionBirthdayPolicy = asRecord(retentionProfile.birthdayPolicy);
    const retentionJoinPolicy = asRecord(
      retentionProfile.joinAnniversaryPolicy
    );
    const retentionTimePolicy = asRecord(retentionProfile.timeBasedPromoPolicy);
    const retentionOnboardingMeta = asRecord(retentionProfile.onboardingMeta);
    const retentionProfileRecord = asRecord(retentionProfile);
    const nextCadenceBand =
      normalizedCadenceBand ??
      existingSnapshot.cadenceBand ??
      exampleDefaults?.cadenceBand ??
      (CADENCE_BAND_SET.has(String(retentionRepeatModel.cadenceBand))
        ? (retentionRepeatModel.cadenceBand as CadenceBand)
        : null);
    const nextRepeatByCadence = nextCadenceBand
      ? computeRepeatModelByCadence(nextCadenceBand)
      : null;

    const nextRetentionProfile = {
      ...retentionProfile,
      serviceType:
        exampleDefaults?.serviceType ??
        (BUSINESS_SERVICE_TYPE_SET.has(String(retentionProfile.serviceType))
          ? retentionProfile.serviceType
          : 'other'),
      businessModel:
        exampleDefaults?.businessModel ??
        (BUSINESS_MODEL_SET.has(String(retentionProfile.businessModel))
          ? retentionProfile.businessModel
          : 'mixed'),
      operatingScope:
        (normalizedUsageAreas?.[0] ??
          nextSnapshot.usageAreas?.[0] ??
          retentionProfileRecord.operatingScope) === 'citywide'
          ? 'citywide'
          : (normalizedUsageAreas?.[0] ??
                nextSnapshot.usageAreas?.[0] ??
                retentionProfileRecord.operatingScope) === 'online'
            ? 'online'
            : (normalizedUsageAreas?.[0] ??
                  nextSnapshot.usageAreas?.[0] ??
                  retentionProfileRecord.operatingScope) === 'multiple'
              ? 'multiple'
              : 'nearby',
      discoverySource:
        normalizedDiscoverySource ??
        existingSnapshot.discoverySource ??
        retentionProfileRecord.discoverySource,
      adoptionReason:
        normalizedReason ??
        existingSnapshot.reason ??
        retentionProfileRecord.adoptionReason,
      repeatModel: {
        ...retentionRepeatModel,
        ...(nextRepeatByCadence ?? {}),
      },
      birthdayPolicy: {
        ...retentionBirthdayPolicy,
        enabled:
          effectiveBirthdayCampaignRelevant ??
          retentionBirthdayPolicy.enabled === true,
        relevance:
          effectiveBirthdayCampaignRelevant === true
            ? 'high'
            : effectiveBirthdayCampaignRelevant === false
              ? 'off'
              : (retentionBirthdayPolicy.relevance ?? 'conditional'),
      },
      joinAnniversaryPolicy: {
        ...retentionJoinPolicy,
        enabled:
          effectiveJoinAnniversaryCampaignRelevant ??
          retentionJoinPolicy.enabled === true,
        relevance:
          effectiveJoinAnniversaryCampaignRelevant === true
            ? 'high'
            : effectiveJoinAnniversaryCampaignRelevant === false
              ? 'off'
              : (retentionJoinPolicy.relevance ?? 'conditional'),
      },
      timeBasedPromoPolicy: {
        ...retentionTimePolicy,
        enabled:
          effectiveWeakTimePromosRelevant ??
          retentionTimePolicy.enabled !== false,
        relevance:
          effectiveWeakTimePromosRelevant === true
            ? 'high'
            : effectiveWeakTimePromosRelevant === false
              ? 'off'
              : (retentionTimePolicy.relevance ?? 'conditional'),
      },
      onboardingMeta: {
        ...retentionOnboardingMeta,
        ownerAgeRange:
          normalizedOwnerAgeRange ??
          existingSnapshot.ownerAgeRange ??
          retentionOnboardingMeta.ownerAgeRange,
        businessExample:
          effectiveBusinessExample ?? retentionOnboardingMeta.businessExample,
        cadenceBand:
          normalizedCadenceBand ??
          existingSnapshot.cadenceBand ??
          retentionOnboardingMeta.cadenceBand,
        birthdayCampaignRelevant:
          effectiveBirthdayCampaignRelevant ??
          retentionOnboardingMeta.birthdayCampaignRelevant,
        joinAnniversaryCampaignRelevant:
          effectiveJoinAnniversaryCampaignRelevant ??
          retentionOnboardingMeta.joinAnniversaryCampaignRelevant,
        weakTimePromosRelevant:
          effectiveWeakTimePromosRelevant ??
          retentionOnboardingMeta.weakTimePromosRelevant,
        collectedAt: now,
      },
      updatedAt: now,
    };

    const businessPatchPayload: Record<string, unknown> = {
      onboardingSnapshot: nextSnapshot,
      businessRetentionProfile: nextRetentionProfile,
      onboardingResearchPurgeAfter: now + ONBOARDING_RESEARCH_RETENTION_MS,
      onboardingResearchMinimizedAt: undefined,
      updatedAt: now,
    };

    const existingServiceTypes = sanitizeServiceTypes(business.serviceTypes);
    if (
      existingServiceTypes.length === 0 &&
      exampleDefaults &&
      exampleDefaults.serviceType !== 'other'
    ) {
      businessPatchPayload.serviceTypes = [exampleDefaults.serviceType];
    }

    await ctx.db.patch(businessId, businessPatchPayload);

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['business', 'profile', 'events'],
      reasons: ['business_retention_profile_updated'],
      now,
    });

    return {
      businessId,
      onboardingSnapshot: nextSnapshot,
      businessRetentionProfile: nextRetentionProfile,
      updatedAt: now,
    };
  },
});

export const getCustomerSegmentationConfig = query({
  args: {
    businessId: v.optional(v.id('businesses')),
  },
  handler: async (ctx, { businessId }) => {
    if (!businessId) {
      return null;
    }

    await requireActorIsStaffForBusiness(ctx, businessId);
    const business = await ctx.db.get(businessId);
    if (!business || business.isActive !== true) {
      throw new Error('BUSINESS_INACTIVE');
    }

    return normalizeCustomerSegmentationConfig(
      business.customerSegmentationConfig,
      Date.now()
    );
  },
});

export const updateCustomerSegmentationConfig = mutation({
  args: {
    businessId: v.id('businesses'),
    riskDaysWithoutVisit: v.number(),
    frequentVisitsLast30Days: v.number(),
    dropPercentThreshold: v.number(),
  },
  handler: async (
    ctx,
    {
      businessId,
      riskDaysWithoutVisit,
      frequentVisitsLast30Days,
      dropPercentThreshold,
    }
  ) => {
    await requireActorHasBusinessCapability(
      ctx,
      businessId,
      'edit_business_profile'
    );
    const business = await ctx.db.get(businessId);
    if (!business || business.isActive !== true) {
      throw new Error('BUSINESS_INACTIVE');
    }

    const now = Date.now();
    const nextConfig = normalizeCustomerSegmentationConfig(
      {
        riskDaysWithoutVisit,
        frequentVisitsLast30Days,
        dropPercentThreshold,
        updatedAt: now,
      },
      now
    );

    await ctx.db.patch(businessId, {
      customerSegmentationConfig: nextConfig,
      updatedAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['profile', 'events'],
      reasons: ['customer_segmentation_config_updated'],
      now,
    });

    return {
      businessId,
      config: nextConfig,
    };
  },
});

function normalizeServiceTypeFilters(value: BusinessServiceType[] | undefined) {
  if (!value || value.length === 0) {
    return [];
  }

  return normalizeServiceTypes(value);
}

function getPrimaryServiceType(
  value: string[] | undefined
): BusinessServiceType | null {
  if (!value || value.length === 0) {
    return null;
  }

  for (const item of value) {
    if (BUSINESS_SERVICE_TYPE_SET.has(item)) {
      return item as BusinessServiceType;
    }
  }

  return null;
}

export const getBusinessesNearby = query({
  args: {
    userLat: v.number(),
    userLng: v.number(),
    radiusKm: v.number(),
    serviceTypeFilters: v.optional(v.array(BUSINESS_SERVICE_TYPE_UNION)),
    sortBy: v.optional(
      v.union(v.literal('distance'), v.literal('service_type'))
    ),
  },
  handler: async (
    ctx,
    { userLat, userLng, radiusKm, serviceTypeFilters, sortBy }
  ) => {
    await requireCurrentUser(ctx);

    if (
      !Number.isFinite(userLat) ||
      !Number.isFinite(userLng) ||
      !Number.isFinite(radiusKm)
    ) {
      throw new Error('INVALID_LOCATION_QUERY');
    }

    const normalizedRadiusKm = Math.max(0.1, Math.min(radiusKm, 50));
    const normalizedServiceTypeFilters =
      normalizeServiceTypeFilters(serviceTypeFilters);
    const cells = getDiscoveryH3Cells(
      { lat: userLat, lng: userLng },
      normalizedRadiusKm
    );
    const pages = await Promise.all(
      cells.map((cell) =>
        ctx.db
          .query('businesses')
          .withIndex('by_isActive_discoveryH3R5', (q: any) =>
            q.eq('isActive', true).eq('discoveryH3R5', cell)
          )
          .collect()
      )
    );
    // After backfill this index range is empty. Keep probing it so a late
    // legacy write stays discoverable, without scanning unlocated businesses.
    const legacyBusinesses = await ctx.db
      .query('businesses')
      .withIndex('by_discovery_missing_cell_location', (q) =>
        q
          .eq('isActive', true)
          .eq('discoveryH3R5', undefined)
          .gte('location.lat', -Infinity)
      )
      .collect();
    const businesses = [
      ...new Map(
        [...pages.flat(), ...legacyBusinesses].map((business) => [
          String(business._id),
          business,
        ])
      ).values(),
    ];

    const nearbyBusinesses = businesses
      .flatMap((business) => {
        const lat = business.location?.lat;
        const lng = business.location?.lng;
        if (
          typeof lat !== 'number' ||
          typeof lng !== 'number' ||
          business.name.trim().length === 0
        ) {
          return [];
        }

        const normalizedBusinessServiceTypes = sanitizeServiceTypes(
          business.serviceTypes
        );

        if (
          normalizedServiceTypeFilters.length > 0 &&
          !normalizedBusinessServiceTypes.some((serviceType) =>
            normalizedServiceTypeFilters.includes(serviceType)
          )
        ) {
          return [];
        }

        const distanceKm = haversineDistanceKm(userLat, userLng, lat, lng);
        if (distanceKm > normalizedRadiusKm) {
          return [];
        }

        return [
          {
            businessId: business._id,
            name: business.name,
            distanceKm,
            lat,
            lng,
            formattedAddress: business.formattedAddress ?? '',
            serviceTypes: normalizedBusinessServiceTypes,
            serviceTags: sanitizeServiceTags(business.serviceTags),
          },
        ];
      })
      .sort((first, second) => {
        if (sortBy === 'service_type') {
          const firstPrimaryType = getPrimaryServiceType(first.serviceTypes);
          const secondPrimaryType = getPrimaryServiceType(second.serviceTypes);
          const firstTypeIndex =
            firstPrimaryType === null
              ? Number.MAX_SAFE_INTEGER
              : BUSINESS_SERVICE_TYPE_LITERALS.indexOf(firstPrimaryType);
          const secondTypeIndex =
            secondPrimaryType === null
              ? Number.MAX_SAFE_INTEGER
              : BUSINESS_SERVICE_TYPE_LITERALS.indexOf(secondPrimaryType);

          if (firstTypeIndex !== secondTypeIndex) {
            return firstTypeIndex - secondTypeIndex;
          }

          if (first.distanceKm !== second.distanceKm) {
            return first.distanceKm - second.distanceKm;
          }

          return first.name.localeCompare(second.name, 'he');
        }

        return first.distanceKm - second.distanceKm;
      })
      .slice(0, 50);

    return nearbyBusinesses;
  },
});

type BusinessStaffView = {
  staffId: Id<'businessStaff'>;
  userId: Id<'users'>;
  staffRole: 'owner' | 'manager' | 'staff';
  status: 'active' | 'suspended' | 'removed';
  isActive: boolean;
  joinedAt: number;
  statusChangedAt: number | null;
  statusChangedByUserId: Id<'users'> | null;
  roleChangedAt: number | null;
  roleChangedByUserId: Id<'users'> | null;
  removedAt: number | null;
  removedByUserId: Id<'users'> | null;
  lastSeenAt: number | null;
  createdAt: number;
  updatedAt: number | null;
  displayName: string;
  phone: string | null;
  email: string | null;
  isSelf: boolean;
};

type StaffRole = 'owner' | 'manager' | 'staff';
type StaffStatus = 'active' | 'suspended' | 'removed';
type InviteTargetRole = 'manager' | 'staff';

const TEAM_INVITE_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const STAFF_ROLE_SORT_ORDER: Record<StaffRole, number> = {
  owner: 0,
  manager: 1,
  staff: 2,
};

type TeamPendingInviteView = {
  linkInvite?: boolean;
  linkRequestedUserId?: Id<'users'>;
  inviteId: Id<'staffInvites'>;
  businessId: Id<'businesses'>;
  invitedEmail: string;
  invitedUserId: Id<'users'> | null;
  invitedDisplayName: string | null;
  invitedPhone: string | null;
  invitedResolvedEmail: string | null;
  invitedByUserId: Id<'users'>;
  invitedByDisplayName: string;
  targetRole: InviteTargetRole;
  status: 'pending';
  inviteCode: string;
  expiresAt: number;
  createdAt: number;
};

type TeamClosedInviteView = {
  inviteId: Id<'staffInvites'>;
  businessId: Id<'businesses'>;
  invitedEmail: string;
  invitedUserId: Id<'users'> | null;
  invitedDisplayName: string | null;
  invitedPhone: string | null;
  invitedResolvedEmail: string | null;
  invitedByUserId: Id<'users'>;
  invitedByDisplayName: string;
  targetRole: InviteTargetRole;
  status: 'accepted' | 'cancelled' | 'expired';
  inviteCode: string;
  expiresAt: number;
  createdAt: number;
  acceptedAt: number | null;
  cancelledAt: number | null;
  resolvedAt: number;
};

type TeamSummary = {
  activeStaffCount: number;
  pendingInvitesCount: number;
  suspendedCount: number;
  managersCount: number;
  usedSeats: number;
  maxSeats: number;
};

type TeamHistoryEventView = {
  eventId: Id<'staffEvents'>;
  eventType: Doc<'staffEvents'>['eventType'];
  actorUserId: Id<'users'> | null;
  actorDisplayName: string | null;
  targetUserId: Id<'users'> | null;
  targetDisplayName: string | null;
  targetPhone: string | null;
  targetEmail: string | null;
  targetInviteId: Id<'staffInvites'> | null;
  inviteCode: string | null;
  inviteTargetRole: InviteTargetRole | null;
  fromRole: StaffRole | null;
  toRole: StaffRole | null;
  fromStatus: StaffStatus | null;
  toStatus: StaffStatus | null;
  reasonCode: string | null;
  createdAt: number;
};

type TeamSeatStaffRow = {
  staffRole: StaffRole;
  status?: StaffStatus;
};

type TeamSeatInviteRow = {
  status: 'pending' | 'accepted' | 'cancelled' | 'expired';
  expiresAt: number;
};

function resolveStaffStatus(staff: any): StaffStatus {
  return getBusinessStaffStatus(staff);
}

function resolveInviteTargetRole(invite: any): InviteTargetRole {
  return invite?.targetRole === 'manager' ? 'manager' : 'staff';
}

function resolveInviteStatusForView(
  invite: Doc<'staffInvites'>,
  now: number
): 'pending' | 'accepted' | 'cancelled' | 'expired' {
  if (invite.status === 'pending' && invite.expiresAt <= now) {
    return 'expired';
  }
  return invite.status;
}

function resolveUserDisplayName(
  user: Doc<'users'> | null,
  fallback = 'צוות'
): string {
  if (!user) {
    return fallback;
  }
  return user.fullName ?? user.email ?? user.externalId ?? fallback;
}

export function calculateTeamSeatsUsed(args: {
  staffRows: TeamSeatStaffRow[];
  invites: TeamSeatInviteRow[];
  now: number;
}) {
  const activeNonOwnerCount = args.staffRows.filter((staff) => {
    const status =
      staff.status === 'active' ||
      staff.status === 'suspended' ||
      staff.status === 'removed'
        ? staff.status
        : 'active';
    return status === 'active' && staff.staffRole !== 'owner';
  }).length;

  const pendingNonExpiredCount = args.invites.filter(
    (invite) => invite.status === 'pending' && invite.expiresAt > args.now
  ).length;

  return activeNonOwnerCount + pendingNonExpiredCount;
}

export function buildReinviteAfterRemovalPatch(args: {
  existingRole: StaffRole;
  acceptedRole: InviteTargetRole;
  actorUserId: Id<'users'>;
  now: number;
}) {
  const patchData: Record<string, unknown> = {
    status: 'active',
    isActive: true,
    joinedAt: args.now,
    statusChangedAt: args.now,
    statusChangedByUserId: args.actorUserId,
    removedAt: undefined,
    removedByUserId: undefined,
    updatedAt: args.now,
  };
  if (args.existingRole !== args.acceptedRole) {
    patchData.staffRole = args.acceptedRole;
    patchData.roleChangedAt = args.now;
    patchData.roleChangedByUserId = args.actorUserId;
  }
  return patchData;
}

async function requireTeamFeatureEnabled(
  ctx: any,
  businessId: Id<'businesses'>
) {
  await assertEntitlement(ctx, businessId, { featureKey: 'team' });
}

async function writeStaffEvent(
  ctx: any,
  args: {
    businessId: Id<'businesses'>;
    actorUserId?: Id<'users'>;
    targetUserId?: Id<'users'>;
    targetInviteId?: Id<'staffInvites'>;
    eventType:
      | 'invite_created'
      | 'invite_cancelled'
      | 'invite_accepted'
      | 'invite_expired'
      | 'role_changed'
      | 'suspended'
      | 'reactivated'
      | 'removed'
      | 'auto_disabled_by_plan'
      | 'auto_invites_cancelled_by_plan'
      | 'reinvited_after_removal';
    fromRole?: StaffRole;
    toRole?: StaffRole;
    fromStatus?: StaffStatus;
    toStatus?: StaffStatus;
    reasonCode?: string;
    createdAt?: number;
  }
) {
  await ctx.db.insert('staffEvents', {
    businessId: args.businessId,
    actorUserId: args.actorUserId,
    targetUserId: args.targetUserId,
    targetInviteId: args.targetInviteId,
    eventType: args.eventType,
    fromRole: args.fromRole,
    toRole: args.toRole,
    fromStatus: args.fromStatus,
    toStatus: args.toStatus,
    reasonCode: args.reasonCode,
    createdAt: args.createdAt ?? Date.now(),
  });
}

async function getSeatUsageForBusiness(
  ctx: any,
  businessId: Id<'businesses'>,
  now = Date.now()
) {
  const [staffRows, pendingInvites] = await Promise.all([
    ctx.db
      .query('businessStaff')
      .withIndex('by_businessId', (q: any) => q.eq('businessId', businessId))
      .collect(),
    ctx.db
      .query('staffInvites')
      .withIndex('by_businessId_status', (q: any) =>
        q.eq('businessId', businessId).eq('status', 'pending')
      )
      .collect(),
  ]);

  const usedSeats = calculateTeamSeatsUsed({
    staffRows: staffRows.map((staff: any) => ({
      staffRole: staff.staffRole,
      status: resolveStaffStatus(staff),
    })),
    invites: pendingInvites.map((invite: any) => ({
      status: invite.status,
      expiresAt: invite.expiresAt,
    })),
    now,
  });

  return {
    usedSeats,
  };
}

async function requireAvailableTeamSeat(
  ctx: any,
  businessId: Id<'businesses'>,
  now = Date.now()
) {
  const usage = await getSeatUsageForBusiness(ctx, businessId, now);
  const entitlements = await assertEntitlement(ctx, businessId, {
    limitKey: 'maxTeamSeats',
    currentValue: usage.usedSeats,
    reserveSlot: true,
  });
  return { usage, maxSeats: entitlements.limits.maxTeamSeats };
}

async function getStaffMembershipByIdOrThrow(
  ctx: any,
  businessId: Id<'businesses'>,
  staffId: Id<'businessStaff'>
) {
  const staff = await ctx.db.get(staffId);
  if (!staff || staff.businessId !== businessId) {
    throw new Error('STAFF_NOT_FOUND');
  }
  return staff;
}

async function expireInviteIfNeeded(ctx: any, invite: any, now: number) {
  if (invite.status !== 'pending' || invite.expiresAt > now) {
    return false;
  }
  await ctx.db.patch(invite._id, {
    status: 'expired',
  });
  await writeStaffEvent(ctx, {
    businessId: invite.businessId,
    targetInviteId: invite._id,
    eventType: 'invite_expired',
    createdAt: now,
  });
  return true;
}

/**
 * Generate a unique invite code with retry on collision.
 */
async function generateUniqueInviteCode(
  ctx: any,
  maxRetries = 5
): Promise<string> {
  for (let i = 0; i < maxRetries; i++) {
    const candidate = generateInviteCode(8);
    const existing = await ctx.db
      .query('staffInvites')
      .withIndex('by_inviteCode', (q: any) => q.eq('inviteCode', candidate))
      .first();
    if (!existing) {
      return candidate;
    }
  }
  throw new Error('FAILED_TO_GENERATE_INVITE_CODE');
}

export const listBusinessStaff = query({
  args: {
    businessId: v.optional(v.id('businesses')),
  },
  handler: async (ctx, { businessId }) => {
    if (!businessId) {
      return [];
    }

    const { actor } = await requireActorCanManageTeamForBusiness(
      ctx,
      businessId
    );
    await requireTeamFeatureEnabled(ctx, businessId);

    const staffRecords = await ctx.db
      .query('businessStaff')
      .withIndex('by_businessId', (q: any) => q.eq('businessId', businessId))
      .collect();

    const populated: Array<BusinessStaffView | null> = await Promise.all(
      staffRecords.map(async (record): Promise<BusinessStaffView | null> => {
        const user = await ctx.db.get(record.userId);
        if (!user) {
          return null;
        }
        const status = resolveStaffStatus(record);
        const displayName = resolveUserDisplayName(user, 'עובד');
        const joinedAt = record.joinedAt ?? record.createdAt;
        return {
          staffId: record._id,
          userId: record.userId,
          staffRole: record.staffRole,
          status,
          isActive: status === 'active',
          joinedAt,
          statusChangedAt: record.statusChangedAt ?? null,
          statusChangedByUserId: record.statusChangedByUserId ?? null,
          roleChangedAt: record.roleChangedAt ?? null,
          roleChangedByUserId: record.roleChangedByUserId ?? null,
          removedAt: record.removedAt ?? null,
          removedByUserId: record.removedByUserId ?? null,
          lastSeenAt: record.lastSeenAt ?? null,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt ?? null,
          displayName,
          phone: user.phone ?? null,
          email: user.email ?? null,
          isSelf: String(actor._id) === String(record.userId),
        };
      })
    );

    return populated
      .filter((entry): entry is BusinessStaffView => entry !== null)
      .sort((a, b) => {
        const roleDelta =
          STAFF_ROLE_SORT_ORDER[a.staffRole] -
          STAFF_ROLE_SORT_ORDER[b.staffRole];
        if (roleDelta !== 0) {
          return roleDelta;
        }
        return b.joinedAt - a.joinedAt;
      });
  },
});

export const listPendingStaffInvites = query({
  args: {
    businessId: v.optional(v.id('businesses')),
  },
  handler: async (ctx, { businessId }): Promise<TeamPendingInviteView[]> => {
    if (!businessId) {
      return [];
    }

    await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);
    const now = Date.now();

    const pendingInvites = await ctx.db
      .query('staffInvites')
      .withIndex('by_businessId_status', (q: any) =>
        q.eq('businessId', businessId).eq('status', 'pending')
      )
      .collect();

    const visibleInvites = pendingInvites.filter(
      (invite: any) => invite.expiresAt > now
    );

    const populated = await Promise.all(
      visibleInvites.map(
        async (invite: any): Promise<TeamPendingInviteView> => {
          const targetUserId =
            invite.linkRequestedUserId ?? invite.invitedUserId;
          const invitedUser = targetUserId
            ? ((await ctx.db.get(targetUserId)) as Doc<'users'> | null)
            : null;
          const inviter = (await ctx.db.get(
            invite.invitedByUserId
          )) as Doc<'users'> | null;
          return {
            inviteId: invite._id,
            businessId: invite.businessId,
            ...(invite.linkInvite ? { linkInvite: true } : {}),
            ...(invite.linkRequestedUserId
              ? { linkRequestedUserId: invite.linkRequestedUserId }
              : {}),
            invitedEmail: invite.linkInvite ? '' : invite.invitedEmail,
            invitedUserId: invite.invitedUserId ?? null,
            invitedDisplayName: invite.linkInvite
              ? invitedUser?.fullName?.trim() || 'חשבון עובד'
              : resolveUserDisplayName(invitedUser, 'משתמש'),
            invitedPhone: invitedUser?.phone ?? null,
            invitedResolvedEmail: invite.linkInvite
              ? null
              : (invitedUser?.email ?? invite.invitedEmail ?? null),
            invitedByUserId: invite.invitedByUserId,
            invitedByDisplayName: resolveUserDisplayName(inviter),
            targetRole: resolveInviteTargetRole(invite),
            status: 'pending',
            inviteCode: invite.inviteCode,
            expiresAt: invite.expiresAt,
            createdAt: invite.createdAt,
          };
        }
      )
    );

    return populated.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const getBusinessTeamSummary = query({
  args: {
    businessId: v.optional(v.id('businesses')),
  },
  handler: async (ctx, { businessId }): Promise<TeamSummary | null> => {
    if (!businessId) {
      return null;
    }

    await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);
    const now = Date.now();

    const [staffRows, invites, entitlements] = await Promise.all([
      ctx.db
        .query('businessStaff')
        .withIndex('by_businessId', (q: any) => q.eq('businessId', businessId))
        .collect(),
      ctx.db
        .query('staffInvites')
        .withIndex('by_businessId_status', (q: any) =>
          q.eq('businessId', businessId).eq('status', 'pending')
        )
        .collect(),
      assertEntitlement(ctx, businessId, { featureKey: 'team' }),
    ]);

    const visibleStaffRows = staffRows;
    const visiblePendingInvites = invites.filter(
      (invite: any) => invite.expiresAt > now
    );

    const activeStaffCount = visibleStaffRows.filter((staff: any) => {
      const status = resolveStaffStatus(staff);
      return status === 'active' && staff.staffRole !== 'owner';
    }).length;
    const suspendedCount = visibleStaffRows.filter((staff: any) => {
      const status = resolveStaffStatus(staff);
      return status === 'suspended' && staff.staffRole !== 'owner';
    }).length;
    const managersCount = visibleStaffRows.filter(
      (staff: any) =>
        staff.staffRole === 'manager' && resolveStaffStatus(staff) === 'active'
    ).length;

    const seatUsage = await getSeatUsageForBusiness(ctx, businessId, now);

    return {
      activeStaffCount,
      pendingInvitesCount: visiblePendingInvites.length,
      suspendedCount,
      managersCount,
      usedSeats: seatUsage.usedSeats,
      maxSeats: entitlements.limits.maxTeamSeats,
    };
  },
});

export async function readLatestStaffEvents(
  ctx: QueryCtx,
  businessId: Id<'businesses'>,
  limit: number
) {
  const newest = await ctx.db
    .query('staffEvents')
    .withIndex('by_businessId_createdAt', (q) => q.eq('businessId', businessId))
    .order('desc')
    .take(limit);
  const boundary = newest.at(-1)?.createdAt;
  if (boundary === undefined) return newest;
  // The original stable sort selected the earliest insertion when timestamps tied.
  // Recover that ordering even if a tie is larger than the entire requested page.
  const earlier = newest.filter((event) => event.createdAt > boundary);
  const ties = await ctx.db
    .query('staffEvents')
    .withIndex('by_businessId_createdAt', (q) =>
      q.eq('businessId', businessId).eq('createdAt', boundary)
    )
    .order('asc')
    .take(limit - earlier.length);
  return [...earlier, ...ties].sort(
    (a, b) => b.createdAt - a.createdAt || a._creationTime - b._creationTime
  );
}

export const listBusinessStaffHistory = query({
  args: {
    businessId: v.optional(v.id('businesses')),
    limit: v.optional(v.number()),
  },
  handler: async (
    ctx,
    { businessId, limit }
  ): Promise<TeamHistoryEventView[]> => {
    if (!businessId) {
      return [];
    }

    await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);

    const normalizedLimit = Math.max(1, Math.min(100, Math.floor(limit ?? 50)));

    const sortedEvents = await readLatestStaffEvents(
      ctx,
      businessId,
      normalizedLimit
    );

    const inviteIds = Array.from(
      new Set(
        sortedEvents
          .map((event: any) => event.targetInviteId)
          .filter((value: any): value is Id<'staffInvites'> => Boolean(value))
      )
    );
    const invites = await Promise.all(
      inviteIds.map(async (inviteId) => {
        return {
          inviteId,
          invite: (await ctx.db.get(inviteId)) as Doc<'staffInvites'> | null,
        };
      })
    );
    const inviteById = new Map<string, Doc<'staffInvites'>>();
    for (const row of invites) {
      if (row.invite) {
        inviteById.set(String(row.inviteId), row.invite);
      }
    }

    const userIds = new Set<string>();
    for (const event of sortedEvents) {
      const actorIdValue = event.actorUserId;
      if (actorIdValue) {
        userIds.add(String(actorIdValue));
      }
      if (event.targetUserId) {
        userIds.add(String(event.targetUserId));
      }
      const invite = event.targetInviteId
        ? (inviteById.get(String(event.targetInviteId)) ?? null)
        : null;
      if (invite?.invitedByUserId) {
        userIds.add(String(invite.invitedByUserId));
      }
      if (invite?.invitedUserId) {
        userIds.add(String(invite.invitedUserId));
      }
    }

    const userRows = await Promise.all(
      Array.from(userIds).map(async (idValue) => {
        const userId = idValue as Id<'users'>;
        return {
          userId,
          user: (await ctx.db.get(userId)) as Doc<'users'> | null,
        };
      })
    );
    const userById = new Map<string, Doc<'users'>>();
    for (const row of userRows) {
      if (row.user) {
        userById.set(String(row.userId), row.user);
      }
    }

    const result: TeamHistoryEventView[] = [];

    for (const event of sortedEvents) {
      const invite = event.targetInviteId
        ? (inviteById.get(String(event.targetInviteId)) ?? null)
        : null;
      const inviteTargetRole = invite ? resolveInviteTargetRole(invite) : null;

      const actorIdValue = event.actorUserId;
      const actorUser = actorIdValue
        ? (userById.get(String(actorIdValue)) ?? null)
        : null;
      const targetUser = event.targetUserId
        ? (userById.get(String(event.targetUserId)) ?? null)
        : null;
      const invitedUser = invite?.invitedUserId
        ? (userById.get(String(invite.invitedUserId)) ?? null)
        : null;

      const targetDisplayName = targetUser
        ? resolveUserDisplayName(targetUser, 'משתמש')
        : invitedUser
          ? resolveUserDisplayName(invitedUser, 'משתמש')
          : invite?.invitedEmail?.trim() || null;

      result.push({
        eventId: event._id,
        eventType: event.eventType,
        actorUserId: event.actorUserId ?? null,
        actorDisplayName: actorUser
          ? resolveUserDisplayName(actorUser, 'מערכת')
          : null,
        targetUserId: event.targetUserId ?? null,
        targetDisplayName,
        targetPhone: targetUser?.phone ?? invitedUser?.phone ?? null,
        targetEmail:
          targetUser?.email ??
          invitedUser?.email ??
          invite?.invitedEmail ??
          null,
        targetInviteId: event.targetInviteId ?? null,
        inviteCode: invite?.inviteCode ?? null,
        inviteTargetRole,
        fromRole: (event.fromRole as StaffRole | undefined) ?? null,
        toRole: (event.toRole as StaffRole | undefined) ?? null,
        fromStatus: (event.fromStatus as StaffStatus | undefined) ?? null,
        toStatus: (event.toStatus as StaffStatus | undefined) ?? null,
        reasonCode: event.reasonCode ?? null,
        createdAt: event.createdAt,
      });

      if (result.length >= normalizedLimit) {
        break;
      }
    }

    return result;
  },
});

export const listClosedStaffInvites = query({
  args: {
    businessId: v.optional(v.id('businesses')),
    limit: v.optional(v.number()),
  },
  handler: async (
    ctx,
    { businessId, limit }
  ): Promise<TeamClosedInviteView[]> => {
    if (!businessId) {
      return [];
    }

    await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);
    const now = Date.now();
    const normalizedLimit = Math.max(1, Math.min(100, Math.floor(limit ?? 50)));

    const invites = await ctx.db
      .query('staffInvites')
      .withIndex('by_businessId', (q: any) => q.eq('businessId', businessId))
      .collect();

    const closedInvites = invites
      .map((invite) => ({
        invite,
        status: resolveInviteStatusForView(invite, now),
      }))
      .filter(
        (
          row
        ): row is {
          invite: Doc<'staffInvites'>;
          status: 'accepted' | 'cancelled' | 'expired';
        } => row.status !== 'pending'
      )
      .sort((left, right) => right.invite.createdAt - left.invite.createdAt)
      .slice(0, normalizedLimit);

    const populated = await Promise.all(
      closedInvites.map(async ({ invite, status }) => {
        const invitedUser = invite.invitedUserId
          ? ((await ctx.db.get(invite.invitedUserId)) as Doc<'users'> | null)
          : null;
        const inviter = (await ctx.db.get(
          invite.invitedByUserId
        )) as Doc<'users'> | null;
        const resolvedAt =
          status === 'accepted'
            ? (invite.acceptedAt ?? invite.createdAt)
            : status === 'cancelled'
              ? (invite.cancelledAt ?? invite.createdAt)
              : invite.expiresAt;

        return {
          inviteId: invite._id,
          businessId: invite.businessId,
          invitedEmail: invite.invitedEmail,
          invitedUserId: invite.invitedUserId ?? null,
          invitedDisplayName: resolveUserDisplayName(invitedUser, 'משתמש'),
          invitedPhone: invitedUser?.phone ?? null,
          invitedResolvedEmail:
            invitedUser?.email ?? invite.invitedEmail ?? null,
          invitedByUserId: invite.invitedByUserId,
          invitedByDisplayName: resolveUserDisplayName(inviter),
          targetRole: resolveInviteTargetRole(invite),
          status,
          inviteCode: invite.inviteCode,
          expiresAt: invite.expiresAt,
          createdAt: invite.createdAt,
          acceptedAt: invite.acceptedAt ?? null,
          cancelledAt: invite.cancelledAt ?? null,
          resolvedAt,
        };
      })
    );

    return populated;
  },
});

export const getMyBusinessMemberships = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireCurrentUser(ctx);
    const memberships = await ctx.db
      .query('businessStaff')
      .withIndex('by_userId', (q: any) => q.eq('userId', actor._id))
      .collect();

    const rows = await Promise.all(
      memberships.map(async (membership: any) => {
        const business = (await ctx.db.get(
          membership.businessId
        )) as Doc<'businesses'> | null;
        if (!business || business.isActive !== true) {
          return null;
        }
        const status = resolveStaffStatus(membership);
        return {
          staffId: membership._id,
          businessId: membership.businessId,
          businessName: business.name,
          staffRole: membership.staffRole as StaffRole,
          status,
          isActive: status === 'active',
          joinedAt: membership.joinedAt ?? membership.createdAt,
          updatedAt: membership.updatedAt ?? null,
        };
      })
    );

    return rows
      .filter((row): row is NonNullable<typeof row> => row !== null)
      .sort((a, b) => b.joinedAt - a.joinedAt);
  },
});

export const getMyStaffProfileForBusiness = query({
  args: {
    businessId: v.optional(v.id('businesses')),
  },
  handler: async (ctx, { businessId }) => {
    if (!businessId) {
      return null;
    }

    const { actor, membership, staffRole, capabilities } =
      await requireActorIsActiveStaffForBusiness(ctx, businessId);
    const business = await ctx.db.get(businessId);
    if (!business || business.isActive !== true) {
      throw new Error('BUSINESS_INACTIVE');
    }

    const permissions = (
      Object.keys(capabilities) as Array<keyof typeof capabilities>
    ).filter((permission) => capabilities[permission] === true);

    return {
      userId: actor._id,
      businessId,
      businessName: business.name,
      staffRole,
      status: resolveStaffStatus(membership),
      permissions,
      capabilities,
      joinedAt: membership.joinedAt ?? membership.createdAt,
      canManageTeam: capabilities.manage_team === true,
    };
  },
});

export const inviteBusinessStaff = mutation({
  args: {
    businessId: v.id('businesses'),
    email: v.string(),
    role: v.union(v.literal('manager'), v.literal('staff')),
  },
  handler: async (ctx, { businessId, email, role }) => {
    const { actor, staffRole: actorRole } =
      await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);
    requireActorCanInviteRole(actorRole, role);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new Error('EMAIL_REQUIRED');
    }
    if (normalizedEmail === actor.email?.toLowerCase()) {
      throw new Error('CANNOT_INVITE_SELF');
    }

    const now = Date.now();
    const existingPendingInvites = await ctx.db
      .query('staffInvites')
      .withIndex('by_businessId_invitedEmail_status', (q: any) =>
        q
          .eq('businessId', businessId)
          .eq('invitedEmail', normalizedEmail)
          .eq('status', 'pending')
      )
      .collect();

    let expiredPriorInvite = false;
    for (const invite of existingPendingInvites) {
      const didExpire = await expireInviteIfNeeded(ctx, invite, now);
      if (!didExpire) {
        throw new Error('INVITE_ALREADY_PENDING');
      }
      expiredPriorInvite = true;
    }

    const targetUser = await ctx.db
      .query('users')
      .withIndex('by_email', (q: any) => q.eq('email', normalizedEmail))
      .first();

    if (targetUser) {
      const existingMembership = await ctx.db
        .query('businessStaff')
        .withIndex('by_businessId_userId', (q: any) =>
          q.eq('businessId', businessId).eq('userId', targetUser._id)
        )
        .first();

      if (existingMembership) {
        if (existingMembership.staffRole === 'owner') {
          throw new Error('OWNER_CANNOT_BE_INVITED');
        }
        const membershipStatus = resolveStaffStatus(existingMembership);
        if (membershipStatus === 'active') {
          throw new Error('ALREADY_STAFF');
        }
        if (membershipStatus === 'suspended') {
          throw new Error('SUSPENDED_MEMBER_CANNOT_REINVITE');
        }
      }
    }

    await requireAvailableTeamSeat(ctx, businessId, now);

    const inviteCode = await generateUniqueInviteCode(ctx);
    const inviteId = await ctx.db.insert('staffInvites', {
      businessId,
      invitedEmail: normalizedEmail,
      invitedUserId: targetUser?._id,
      invitedByUserId: actor._id,
      targetRole: role,
      inviteCode,
      status: 'pending',
      expiresAt: now + TEAM_INVITE_EXPIRY_MS,
      createdAt: now,
    });

    await writeStaffEvent(ctx, {
      businessId,
      actorUserId: actor._id,
      targetInviteId: inviteId,
      eventType: 'invite_created',
      toRole: role,
      createdAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['team'],
      reasons: [
        'team_invite_created',
        ...(expiredPriorInvite ? ['team_invite_expired'] : []),
      ],
      now,
    });

    return {
      inviteCode,
      inviteId,
      alreadyPending: false,
      deliveryChannel: targetUser
        ? ('in_app' as const)
        : ('invite_code' as const),
      invitedUserExists: Boolean(targetUser),
    };
  },
});

export const inviteBusinessStaffByScanToken = mutation({
  args: {
    businessId: v.id('businesses'),
    scanToken: v.string(),
    role: v.union(v.literal('manager'), v.literal('staff')),
  },
  handler: async (ctx, { businessId, scanToken, role }) => {
    const { actor, staffRole: actorRole } =
      await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);
    requireActorCanInviteRole(actorRole, role);

    const normalizedToken = scanToken.trim();
    if (!normalizedToken) {
      throw new Error('INVALID_SCAN_TOKEN');
    }

    let tokenPayload: ReturnType<typeof parseScanToken>;
    try {
      tokenPayload = parseScanToken(normalizedToken);
      await assertScanTokenSignature(tokenPayload);
    } catch {
      throw new Error('INVALID_SCAN_TOKEN');
    }

    if (isScanTokenExpired(tokenPayload)) {
      throw new Error('SCAN_TOKEN_EXPIRED');
    }

    const tokenIdentity = getScanTokenIdentity(tokenPayload);
    const targetUser = (await ctx.db.get(
      tokenIdentity.customerId as Id<'users'>
    )) as Doc<'users'> | null;

    if (!targetUser) {
      throw new Error('TARGET_USER_NOT_FOUND');
    }
    if (String(targetUser._id) === String(actor._id)) {
      throw new Error('CANNOT_INVITE_SELF');
    }

    const normalizedEmail = targetUser.email?.trim().toLowerCase() ?? '';
    const invitedUserName =
      targetUser.fullName?.trim() ||
      [targetUser.firstName?.trim(), targetUser.lastName?.trim()]
        .filter((part): part is string => Boolean(part))
        .join(' ')
        .trim() ||
      normalizedEmail ||
      targetUser.externalId?.trim() ||
      'עובד';
    const invitedUserPhone = targetUser.phone?.trim() || null;
    const now = Date.now();

    const pendingByUser = await ctx.db
      .query('staffInvites')
      .withIndex('by_invitedUserId', (q: any) =>
        q.eq('invitedUserId', targetUser._id)
      )
      .filter((q: any) => q.eq(q.field('businessId'), businessId))
      .filter((q: any) => q.eq(q.field('status'), 'pending'))
      .collect();

    const pendingByEmail = normalizedEmail
      ? await ctx.db
          .query('staffInvites')
          .withIndex('by_businessId_invitedEmail_status', (q: any) =>
            q
              .eq('businessId', businessId)
              .eq('invitedEmail', normalizedEmail)
              .eq('status', 'pending')
          )
          .collect()
      : [];

    const uniquePendingInvites = new Map<string, any>();
    for (const invite of pendingByUser) {
      uniquePendingInvites.set(String(invite._id), invite);
    }
    for (const invite of pendingByEmail) {
      uniquePendingInvites.set(String(invite._id), invite);
    }

    let expiredPriorInvite = false;
    for (const invite of uniquePendingInvites.values()) {
      const didExpire = await expireInviteIfNeeded(ctx, invite, now);
      if (!didExpire) {
        throw new Error('INVITE_ALREADY_PENDING');
      }
      expiredPriorInvite = true;
    }

    const existingMembership = await ctx.db
      .query('businessStaff')
      .withIndex('by_businessId_userId', (q: any) =>
        q.eq('businessId', businessId).eq('userId', targetUser._id)
      )
      .first();

    if (existingMembership) {
      if (existingMembership.staffRole === 'owner') {
        throw new Error('OWNER_CANNOT_BE_INVITED');
      }
      const membershipStatus = resolveStaffStatus(existingMembership);
      if (membershipStatus === 'active') {
        throw new Error('ALREADY_STAFF');
      }
      if (membershipStatus === 'suspended') {
        throw new Error('SUSPENDED_MEMBER_CANNOT_REINVITE');
      }
    }

    await requireAvailableTeamSeat(ctx, businessId, now);

    const inviteCode = await generateUniqueInviteCode(ctx);
    const inviteId = await ctx.db.insert('staffInvites', {
      businessId,
      invitedEmail: normalizedEmail,
      invitedUserId: targetUser._id,
      invitedByUserId: actor._id,
      targetRole: role,
      inviteCode,
      status: 'pending',
      expiresAt: now + TEAM_INVITE_EXPIRY_MS,
      createdAt: now,
    });

    await writeStaffEvent(ctx, {
      businessId,
      actorUserId: actor._id,
      targetInviteId: inviteId,
      eventType: 'invite_created',
      toRole: role,
      createdAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['team'],
      reasons: [
        'team_invite_created',
        ...(expiredPriorInvite ? ['team_invite_expired'] : []),
      ],
      now,
    });

    return {
      inviteCode,
      inviteId,
      alreadyPending: false,
      deliveryChannel: 'in_app' as const,
      invitedUserExists: true,
      invitedUser: {
        name: invitedUserName,
        phone: invitedUserPhone,
        email: normalizedEmail || null,
      },
    };
  },
});

export const cancelStaffInvite = mutation({
  args: {
    businessId: v.id('businesses'),
    inviteId: v.id('staffInvites'),
  },
  handler: async (ctx, { businessId, inviteId }) => {
    const { actor, staffRole: actorRole } =
      await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);
    const now = Date.now();

    const invite = await ctx.db.get(inviteId);
    if (!invite || invite.businessId !== businessId) {
      throw new Error('INVITE_NOT_FOUND');
    }

    if (invite.status !== 'pending') {
      throw new Error('INVITE_NOT_PENDING');
    }
    if (invite.expiresAt <= now) {
      await expireInviteIfNeeded(ctx, invite, now);
      throw new Error('INVITE_EXPIRED');
    }
    if (
      actorRole === 'manager' &&
      resolveInviteTargetRole(invite) !== 'staff'
    ) {
      throw new Error('NOT_AUTHORIZED');
    }

    await ctx.db.patch(inviteId, {
      status: 'cancelled',
      cancelledAt: now,
      cancelledByUserId: actor._id,
    });

    await writeStaffEvent(ctx, {
      businessId,
      actorUserId: actor._id,
      targetInviteId: inviteId,
      eventType: 'invite_cancelled',
      createdAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['team'],
      reasons: ['team_invite_cancelled'],
      now,
    });

    return { inviteId, status: 'cancelled' as const };
  },
});

// Shareable links reserve a seat, but do not grant access. The claimed account
// is kept separate from invitedUserId until an authorized manager approves.
export const createStaffLinkInvite = mutation({
  args: {
    businessId: v.id('businesses'),
    role: v.union(v.literal('manager'), v.literal('staff')),
  },
  handler: async (ctx, { businessId, role }) => {
    const { actor, staffRole } = await requireActorCanManageTeamForBusiness(
      ctx,
      businessId
    );
    await requireActiveBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);
    requireActorCanInviteRole(staffRole, role);
    const now = Date.now();
    await requireAvailableTeamSeat(ctx, businessId, now);
    const inviteCode = `wa_${generateOpaqueToken()}`;
    const existing = await ctx.db
      .query('staffInvites')
      .withIndex('by_inviteCode', (q) => q.eq('inviteCode', inviteCode))
      .first();
    if (existing) throw new Error('FAILED_TO_GENERATE_INVITE_CODE');
    const inviteId = await ctx.db.insert('staffInvites', {
      businessId,
      // A non-deliverable, nonempty address also fails closed on older servers.
      invitedEmail: 'staff-link@invalid.invalid',
      invitedByUserId: actor._id,
      targetRole: role,
      inviteCode,
      linkInvite: true,
      status: 'pending',
      expiresAt: now + 24 * 60 * 60 * 1000,
      createdAt: now,
    });
    await writeStaffEvent(ctx, {
      businessId,
      actorUserId: actor._id,
      targetInviteId: inviteId,
      eventType: 'invite_created',
      toRole: role,
      reasonCode: 'staff_link',
      createdAt: now,
    });
    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['team'],
      reasons: ['team_invite_created'],
      now,
    });
    return { inviteId, inviteCode };
  },
});

export const requestStaffLinkInvite = mutation({
  args: { inviteCode: v.string() },
  handler: async (ctx, { inviteCode }) => {
    const user = await requireCurrentUser(ctx);
    const now = Date.now();
    if (!/^wa_[A-Za-z0-9_-]{32}$/.test(inviteCode)) {
      throw new Error('INVITE_NOT_FOUND');
    }
    const invite = await ctx.db
      .query('staffInvites')
      .withIndex('by_inviteCode', (q) => q.eq('inviteCode', inviteCode))
      .first();
    if (!invite?.linkInvite) throw new Error('INVITE_NOT_FOUND');
    await requireActiveBusiness(ctx, invite.businessId);
    await requireTeamFeatureEnabled(ctx, invite.businessId);
    if (invite.status === 'accepted' && invite.invitedUserId === user._id) {
      const staff = await ctx.db
        .query('businessStaff')
        .withIndex('by_businessId_userId', (q) =>
          q.eq('businessId', invite.businessId).eq('userId', user._id)
        )
        .first();
      if (!staff || resolveStaffStatus(staff) !== 'active') {
        throw new Error('INVITE_NOT_PENDING');
      }
      await ctx.db.patch(user._id, {
        activeMode: 'business',
        activeBusinessId: invite.businessId,
        updatedAt: now,
      });
      return { status: 'approved' as const, staffRole: staff.staffRole };
    }
    if (invite.status !== 'pending' || invite.expiresAt <= now) {
      throw new Error('INVITE_NOT_PENDING');
    }
    if (invite.invitedByUserId === user._id)
      throw new Error('CANNOT_INVITE_SELF');
    if (invite.linkRequestedUserId && invite.linkRequestedUserId !== user._id) {
      throw new Error('INVITE_NOT_PENDING');
    }
    const staff = await ctx.db
      .query('businessStaff')
      .withIndex('by_businessId_userId', (q) =>
        q.eq('businessId', invite.businessId).eq('userId', user._id)
      )
      .first();
    if (
      staff &&
      (staff.staffRole === 'owner' || resolveStaffStatus(staff) !== 'removed')
    ) {
      throw new Error('ALREADY_STAFF');
    }
    if (invite.linkRequestedUserId !== user._id) {
      const pending = await ctx.db
        .query('staffInvites')
        .withIndex('by_businessId_status', (q) =>
          q.eq('businessId', invite.businessId).eq('status', 'pending')
        )
        .collect();
      if (
        pending.some(
          (row) =>
            row._id !== invite._id &&
            row.expiresAt > now &&
            (row.linkRequestedUserId === user._id ||
              row.invitedUserId === user._id ||
              (!!user.email && row.invitedEmail === user.email.toLowerCase()))
        )
      ) {
        throw new Error('INVITE_ALREADY_PENDING');
      }
      await ctx.db.patch(invite._id, { linkRequestedUserId: user._id });
    }
    return { status: 'requested' as const, staffRole: null };
  },
});

export const approveStaffLinkInvite = mutation({
  args: {
    businessId: v.id('businesses'),
    inviteId: v.id('staffInvites'),
    expectedUserId: v.id('users'),
  },
  handler: async (ctx, { businessId, inviteId, expectedUserId }) => {
    const { actor, staffRole } = await requireActorCanManageTeamForBusiness(
      ctx,
      businessId
    );
    await requireActiveBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);
    const now = Date.now();
    const invite = await ctx.db.get(inviteId);
    if (
      !invite ||
      invite.businessId !== businessId ||
      !invite.linkInvite ||
      invite.status !== 'pending' ||
      invite.expiresAt <= now ||
      invite.linkRequestedUserId !== expectedUserId
    ) {
      throw new Error('INVITE_NOT_PENDING');
    }
    requireActorCanInviteRole(staffRole, resolveInviteTargetRole(invite));
    if (actor._id === expectedUserId) throw new Error('CANNOT_INVITE_SELF');
    const user = await ctx.db.get(expectedUserId);
    if (!user) throw new Error('TARGET_USER_NOT_FOUND');
    // This pending invitation already reserves one seat. Re-check current
    // entitlement without reserving an additional one on conversion.
    const usage = await getSeatUsageForBusiness(ctx, businessId, now);
    await assertEntitlement(ctx, businessId, {
      limitKey: 'maxTeamSeats',
      currentValue: Math.max(0, usage.usedSeats - 1),
    });
    return completeStaffInvite(ctx, invite, user, actor._id, now, false);
  },
});

export const acceptStaffInvite = mutation({
  args: {
    inviteCode: v.string(),
  },
  handler: async (ctx, { inviteCode }) => {
    const user = await requireCurrentUser(ctx);
    const now = Date.now();

    const invite = await ctx.db
      .query('staffInvites')
      .withIndex('by_inviteCode', (q: any) =>
        q.eq('inviteCode', inviteCode.trim())
      )
      .first();

    if (!invite) {
      throw new Error('INVITE_NOT_FOUND');
    }
    if (invite.linkInvite || invite.inviteCode.startsWith('wa_')) {
      throw new Error('INVITE_LINK_APPROVAL_REQUIRED');
    }
    await requireActiveBusiness(ctx, invite.businessId);
    if (invite.status !== 'pending') {
      throw new Error('INVITE_NOT_PENDING');
    }
    if (invite.expiresAt <= now) {
      await expireInviteIfNeeded(ctx, invite, now);
      throw new Error('INVITE_EXPIRED');
    }

    if (
      invite.invitedUserId &&
      String(invite.invitedUserId) !== String(user._id)
    ) {
      throw new Error('EMAIL_MISMATCH');
    }
    if (
      !invite.invitedUserId &&
      invite.invitedEmail &&
      user.email?.toLowerCase() !== invite.invitedEmail.toLowerCase()
    ) {
      throw new Error('EMAIL_MISMATCH');
    }

    await requireTeamFeatureEnabled(ctx, invite.businessId);

    return completeStaffInvite(ctx, invite, user, user._id, now, true);
  },
});

async function completeStaffInvite(
  ctx: MutationCtx,
  invite: Doc<'staffInvites'>,
  user: Doc<'users'>,
  actorUserId: Id<'users'>,
  now: number,
  switchMode: boolean
) {
  const existingMembership = await ctx.db
    .query('businessStaff')
    .withIndex('by_businessId_userId', (q: any) =>
      q.eq('businessId', invite.businessId).eq('userId', user._id)
    )
    .first();

  let staffId: Id<'businessStaff'>;
  const acceptedRole: InviteTargetRole = resolveInviteTargetRole(invite);
  let reusedRemovedMembership = false;
  let previousRole: StaffRole | undefined;

  if (existingMembership) {
    const membershipStatus = resolveStaffStatus(existingMembership);
    previousRole = existingMembership.staffRole as StaffRole;
    if (membershipStatus === 'active') {
      throw new Error('ALREADY_STAFF');
    }
    if (membershipStatus === 'suspended') {
      throw new Error('SUSPENDED_MEMBER_CANNOT_ACCEPT_INVITE');
    }
    if (existingMembership.staffRole === 'owner') {
      throw new Error('OWNER_CANNOT_BE_INVITED');
    }

    const patchData = buildReinviteAfterRemovalPatch({
      existingRole: existingMembership.staffRole,
      acceptedRole,
      actorUserId,
      now,
    });

    await ctx.db.patch(existingMembership._id, patchData);
    staffId = existingMembership._id;
    reusedRemovedMembership = true;
  } else {
    staffId = await ctx.db.insert('businessStaff', {
      businessId: invite.businessId,
      userId: user._id,
      staffRole: acceptedRole,
      status: 'active',
      isActive: true,
      joinedAt: now,
      statusChangedAt: now,
      statusChangedByUserId: actorUserId,
      createdAt: now,
      updatedAt: now,
    });
  }

  await ctx.db.patch(invite._id, {
    status: 'accepted',
    invitedUserId: user._id,
    acceptedAt: now,
    acceptedByUserId: user._id,
  });

  await writeStaffEvent(ctx, {
    businessId: invite.businessId,
    actorUserId,
    targetUserId: user._id,
    targetInviteId: invite._id,
    eventType: 'invite_accepted',
    toRole: acceptedRole,
    toStatus: 'active',
    createdAt: now,
  });

  if (reusedRemovedMembership) {
    await writeStaffEvent(ctx, {
      businessId: invite.businessId,
      actorUserId,
      targetUserId: user._id,
      targetInviteId: invite._id,
      eventType: 'reinvited_after_removal',
      fromRole: previousRole,
      toRole: acceptedRole,
      fromStatus: 'removed',
      toStatus: 'active',
      createdAt: now,
    });
  }

  const currentUser = await ctx.db.get(user._id);
  if (switchMode && currentUser) {
    await ctx.db.patch(user._id, {
      activeMode: 'business',
      activeBusinessId: invite.businessId,
      updatedAt: now,
    });
  }

  await markSmartManagerDirty(ctx, {
    businessId: invite.businessId,
    domains: ['team'],
    reasons: ['team_invite_accepted'],
    now,
  });

  return {
    staffId,
    businessId: invite.businessId,
    staffRole: acceptedRole,
    reusedRemovedMembership,
  };
}

export const updateBusinessStaffRole = mutation({
  args: {
    businessId: v.id('businesses'),
    staffId: v.id('businessStaff'),
    role: v.union(v.literal('manager'), v.literal('staff')),
  },
  handler: async (ctx, { businessId, staffId, role }) => {
    const { actor, staffRole: actorRole } =
      await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);
    if (actorRole !== 'owner') {
      throw new Error('NOT_AUTHORIZED');
    }

    const target = await getStaffMembershipByIdOrThrow(
      ctx,
      businessId,
      staffId
    );
    requireActorCanManageTargetStaff({
      actorUserId: actor._id,
      actorRole,
      targetUserId: target.userId,
      targetRole: target.staffRole,
    });

    if (target.staffRole === role) {
      return { staffId: target._id, staffRole: target.staffRole };
    }

    const now = Date.now();
    await ctx.db.patch(target._id, {
      staffRole: role,
      roleChangedAt: now,
      roleChangedByUserId: actor._id,
      updatedAt: now,
    });

    await writeStaffEvent(ctx, {
      businessId,
      actorUserId: actor._id,
      targetUserId: target.userId,
      eventType: 'role_changed',
      fromRole: target.staffRole,
      toRole: role,
      createdAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['team'],
      reasons: ['team_role_changed'],
      now,
    });

    return { staffId: target._id, staffRole: role };
  },
});

export const suspendBusinessStaff = mutation({
  args: {
    businessId: v.id('businesses'),
    staffId: v.id('businessStaff'),
  },
  handler: async (ctx, { businessId, staffId }) => {
    const { actor, staffRole: actorRole } =
      await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);

    const target = await getStaffMembershipByIdOrThrow(
      ctx,
      businessId,
      staffId
    );
    requireActorCanManageTargetStaff({
      actorUserId: actor._id,
      actorRole,
      targetUserId: target.userId,
      targetRole: target.staffRole,
    });

    const currentStatus = resolveStaffStatus(target);
    if (currentStatus === 'removed') {
      throw new Error('REMOVED_CANNOT_BE_SUSPENDED');
    }
    if (currentStatus === 'suspended') {
      return { staffId: target._id, status: 'suspended' as const };
    }

    const now = Date.now();
    await ctx.db.patch(target._id, {
      status: 'suspended',
      isActive: false,
      statusChangedAt: now,
      statusChangedByUserId: actor._id,
      updatedAt: now,
    });

    await writeStaffEvent(ctx, {
      businessId,
      actorUserId: actor._id,
      targetUserId: target.userId,
      eventType: 'suspended',
      fromStatus: 'active',
      toStatus: 'suspended',
      createdAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['team'],
      reasons: ['team_member_suspended'],
      now,
    });

    return { staffId: target._id, status: 'suspended' as const };
  },
});

export const reactivateBusinessStaff = mutation({
  args: {
    businessId: v.id('businesses'),
    staffId: v.id('businessStaff'),
  },
  handler: async (ctx, { businessId, staffId }) => {
    const { actor, staffRole: actorRole } =
      await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);

    const target = await getStaffMembershipByIdOrThrow(
      ctx,
      businessId,
      staffId
    );
    requireActorCanManageTargetStaff({
      actorUserId: actor._id,
      actorRole,
      targetUserId: target.userId,
      targetRole: target.staffRole,
    });

    const currentStatus = resolveStaffStatus(target);
    if (currentStatus === 'removed') {
      throw new Error('REMOVED_REQUIRES_NEW_INVITE');
    }
    if (currentStatus === 'active') {
      return { staffId: target._id, status: 'active' as const };
    }

    await requireAvailableTeamSeat(ctx, businessId, Date.now());
    const now = Date.now();
    await ctx.db.patch(target._id, {
      status: 'active',
      isActive: true,
      statusChangedAt: now,
      statusChangedByUserId: actor._id,
      updatedAt: now,
    });

    await writeStaffEvent(ctx, {
      businessId,
      actorUserId: actor._id,
      targetUserId: target.userId,
      eventType: 'reactivated',
      fromStatus: 'suspended',
      toStatus: 'active',
      createdAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['team'],
      reasons: ['team_member_reactivated'],
      now,
    });

    return { staffId: target._id, status: 'active' as const };
  },
});

export const removeBusinessStaff = mutation({
  args: {
    businessId: v.id('businesses'),
    staffId: v.id('businessStaff'),
  },
  handler: async (ctx, { businessId, staffId }) => {
    const { actor, staffRole: actorRole } =
      await requireActorCanManageTeamForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);

    const target = await getStaffMembershipByIdOrThrow(
      ctx,
      businessId,
      staffId
    );
    requireActorCanManageTargetStaff({
      actorUserId: actor._id,
      actorRole,
      targetUserId: target.userId,
      targetRole: target.staffRole,
    });

    const previousStatus = resolveStaffStatus(target);
    if (previousStatus === 'removed') {
      return { staffId: target._id, status: 'removed' as const };
    }

    const now = Date.now();
    await ctx.db.patch(target._id, {
      status: 'removed',
      isActive: false,
      statusChangedAt: now,
      statusChangedByUserId: actor._id,
      removedAt: now,
      removedByUserId: actor._id,
      updatedAt: now,
    });

    await writeStaffEvent(ctx, {
      businessId,
      actorUserId: actor._id,
      targetUserId: target.userId,
      eventType: 'removed',
      fromStatus: previousStatus,
      toStatus: 'removed',
      createdAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['team'],
      reasons: ['team_member_removed'],
      now,
    });

    return { staffId: target._id, status: 'removed' as const };
  },
});

export const selfRemoveFromBusiness = mutation({
  args: {
    businessId: v.id('businesses'),
  },
  handler: async (ctx, { businessId }) => {
    const { actor, membership, staffRole } =
      await requireActorIsActiveStaffForBusiness(ctx, businessId);
    await requireTeamFeatureEnabled(ctx, businessId);

    if (staffRole === 'owner') {
      throw new Error('OWNER_CANNOT_SELF_REMOVE');
    }

    const previousStatus = resolveStaffStatus(membership);
    if (previousStatus === 'removed') {
      return { staffId: membership._id, status: 'removed' as const };
    }

    const now = Date.now();
    await ctx.db.patch(membership._id, {
      status: 'removed',
      isActive: false,
      statusChangedAt: now,
      statusChangedByUserId: actor._id,
      removedAt: now,
      removedByUserId: actor._id,
      updatedAt: now,
    });

    await writeStaffEvent(ctx, {
      businessId,
      actorUserId: actor._id,
      targetUserId: actor._id,
      eventType: 'removed',
      fromStatus: previousStatus,
      toStatus: 'removed',
      createdAt: now,
    });

    await markSmartManagerDirty(ctx, {
      businessId,
      domains: ['team'],
      reasons: ['team_member_self_removed'],
      now,
    });

    return { staffId: membership._id, status: 'removed' as const };
  },
});
