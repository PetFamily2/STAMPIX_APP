import { authTables } from '@convex-dev/auth/server';
import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import {
  persistedSmartManagerCapabilityAvailabilityValidator,
  smartManagerAiFailureCodeValidator,
  smartManagerAuditEventDetailValidator,
  smartManagerAuthorityModeValidator,
  smartManagerComparisonSummaryValidator,
  smartManagerDecisionSummaryValidator,
  smartManagerDeliveryCountersValidator,
  smartManagerDeliveryFailureCodeValidator,
  smartManagerFactEnvelopeValidator,
  smartManagerPolicyConfigValidator,
  smartManagerPreparedActionCopyProvenanceValidator,
  smartManagerPreparedActionGenerationStateValidator,
  smartManagerPreparedActionStateValidator,
  smartManagerPreparedCampaignDraftValidator,
  smartManagerPreparedChannelStrategyValidator,
} from './lib/smartManagerValidators';
import {
  systemTaskStatus,
  systemTeamRole,
  systemTeamStatus,
} from './lib/systemTeamPolicy';

export default defineSchema({
  ...authTables,

  systemTeamMembers: defineTable({
    email: v.string(),
    userId: v.optional(v.id('users')),
    role: systemTeamRole,
    status: systemTeamStatus,
    createdByUserId: v.optional(v.id('users')),
    createdAt: v.number(),
    updatedAt: v.number(),
    expiresAt: v.optional(v.number()),
    purgeAfter: v.optional(v.number()),
  })
    .index('by_email', ['email'])
    .index('by_email_userId', ['email', 'userId'])
    .index('by_userId_status', ['userId', 'status'])
    .index('by_userId', ['userId'])
    .index('by_createdByUserId', ['createdByUserId'])
    .index('by_status_expiresAt', ['status', 'expiresAt'])
    .index('by_purgeAfter', ['purgeAfter']),

  systemTeamAssignments: defineTable({
    memberId: v.id('systemTeamMembers'),
    kind: v.union(v.literal('business'), v.literal('support')),
    businessId: v.optional(v.id('businesses')),
    supportRequestId: v.optional(v.id('supportRequests')),
    targetKey: v.string(),
    status: systemTaskStatus,
    note: v.string(),
    createdByUserId: v.optional(v.id('users')),
    createdAt: v.number(),
    updatedAt: v.number(),
    purgeAfter: v.optional(v.number()),
  })
    .index('by_memberId_status', ['memberId', 'status'])
    .index('by_memberId', ['memberId'])
    .index('by_memberId_targetKey', ['memberId', 'targetKey'])
    .index('by_createdByUserId', ['createdByUserId'])
    .index('by_businessId', ['businessId'])
    .index('by_supportRequestId', ['supportRequestId'])
    .index('by_purgeAfter', ['purgeAfter']),

  systemTeamAudit: defineTable({
    memberId: v.id('systemTeamMembers'),
    actorUserId: v.optional(v.id('users')),
    event: v.union(
      v.literal('invited'),
      v.literal('accepted'),
      v.literal('active'),
      v.literal('suspended'),
      v.literal('revoked'),
      v.literal('assigned'),
      v.literal('task_updated'),
      v.literal('support_closed')
    ),
    createdAt: v.number(),
    purgeAfter: v.number(),
  })
    .index('by_memberId', ['memberId'])
    .index('by_actorUserId', ['actorUserId'])
    .index('by_purgeAfter', ['purgeAfter']),

  authVerifiers: defineTable({
    sessionId: v.optional(v.id('authSessions')),
    signature: v.optional(v.string()),
  })
    .index('signature', ['signature'])
    .index('by_sessionId', ['sessionId']),

  // -------------------------
  // Core (MVP + future-ready)
  // -------------------------
  users: defineTable({
    externalId: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerified: v.optional(v.boolean()),
    phone: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    fullName: v.optional(v.string()),
    needsNameCapture: v.optional(v.boolean()), // deprecated: use customerOnboardedAt
    postAuthOnboardingRequired: v.optional(v.boolean()), // deprecated: use customerOnboardedAt
    customerOnboardedAt: v.optional(v.number()),
    businessOnboardedAt: v.optional(v.number()),
    activeMode: v.optional(
      v.union(v.literal('customer'), v.literal('business'))
    ),
    activeBusinessId: v.optional(v.id('businesses')),
    avatarUrl: v.optional(v.string()),
    marketingOptIn: v.optional(v.boolean()),
    marketingOptInAt: v.optional(v.number()),
    birthdayMonth: v.optional(v.number()),
    birthdayDay: v.optional(v.number()),
    anniversaryMonth: v.optional(v.number()),
    anniversaryDay: v.optional(v.number()),
    userType: v.optional(v.union(v.literal('free'), v.literal('paid'))),
    subscriptionPlan: v.optional(
      v.union(
        v.literal('starter'),
        v.literal('pro'),
        v.literal('premium'),
        v.literal('free'),
        v.literal('paid')
      )
    ),
    subscriptionStatus: v.optional(
      v.union(
        v.literal('active'),
        v.literal('inactive'),
        v.literal('cancelled')
      )
    ),
    subscriptionProductId: v.optional(v.string()),
    subscriptionUpdatedAt: v.optional(v.number()),
    role: v.optional(
      v.union(
        v.literal('customer'),
        v.literal('merchant'),
        v.literal('staff'),
        v.literal('admin')
      )
    ), // deprecated: business access via businessStaff
    preferredMode: v.optional(
      v.union(v.literal('customer'), v.literal('business'), v.literal('staff'))
    ), // deprecated: use activeMode
    isAdmin: v.optional(v.boolean()),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_externalId', ['externalId'])
    .index('by_email', ['email'])
    .index('by_isActive', ['isActive'])
    .index('by_userType', ['userType'])
    .index('by_activeBusinessId', ['activeBusinessId']),

  legalAcceptances: defineTable({
    userId: v.id('users'),
    documentKind: v.union(v.literal('terms'), v.literal('business_terms')),
    version: v.string(),
    canonicalUrl: v.string(),
    source: v.union(
      v.literal('signup_email'),
      v.literal('signup_google'),
      v.literal('signup_apple'),
      v.literal('existing_oauth_explicit'),
      v.literal('business_activation')
    ),
    businessId: v.optional(v.id('businesses')),
    acceptedAt: v.number(),
    createdAt: v.number(),
  })
    .index('by_userId', ['userId'])
    .index('by_businessId', ['businessId'])
    .index('by_user_document_version_business', [
      'userId',
      'documentKind',
      'version',
      'businessId',
    ]),

  marketingConsentEvents: defineTable({
    userId: v.id('users'),
    eventType: v.union(
      v.literal('granted'),
      v.literal('revoked'),
      v.literal('legacy_state_observed')
    ),
    effectiveOptIn: v.boolean(),
    version: v.string(),
    scope: v.literal('stampaix_and_joined_businesses'),
    channels: v.array(v.union(v.literal('in_app'), v.literal('push'))),
    source: v.union(
      v.literal('settings'),
      v.literal('account_details'),
      v.literal('legacy_backfill')
    ),
    grantedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    observedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_userId', ['userId'])
    .index('by_userId_createdAt', ['userId', 'createdAt'])
    .index('by_createdAt', ['createdAt']),

  businessOnboardingDrafts: defineTable({
    userId: v.id('users'),
    flow: v.union(v.literal('default'), v.literal('additional')),
    status: v.union(
      v.literal('in_progress'),
      v.literal('paused'),
      v.literal('completed')
    ),
    currentStep: v.string(),
    farthestStep: v.string(),
    farthestStepOrder: v.number(),
    businessId: v.optional(v.id('businesses')),
    programId: v.optional(v.id('loyaltyPrograms')),
    programImageStorageId: v.optional(v.id('_storage')),
    businessDraft: v.optional(v.any()),
    programDraft: v.optional(v.any()),
    businessOnboardingDraft: v.optional(v.any()),
    pausedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    rawPayloadPurgeAfter: v.optional(v.number()),
    minimizedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_userId', ['userId'])
    .index('by_userId_flow', ['userId', 'flow'])
    .index('by_userId_status', ['userId', 'status'])
    .index('by_businessId', ['businessId'])
    .index('by_programId', ['programId'])
    .index('by_programImageStorageId', ['programImageStorageId'])
    .index('by_rawPayloadPurgeAfter', ['rawPayloadPurgeAfter']),

  userIdentities: defineTable({
    userId: v.id('users'),
    provider: v.union(
      v.literal('google'),
      v.literal('apple'),
      v.literal('email')
    ),
    providerUserId: v.string(),
    email: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_provider_providerUserId', ['provider', 'providerUserId'])
    .index('by_userId', ['userId'])
    .index('by_email', ['email']),

  providerRevocationCredentials: defineTable({
    userId: v.id('users'),
    provider: v.union(v.literal('apple'), v.literal('google')),
    providerAccountId: v.string(),
    encryptedAccessToken: v.optional(v.string()),
    encryptedRefreshToken: v.optional(v.string()),
    accessTokenExpiresAt: v.optional(v.number()),
    credentialVersion: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_userId', ['userId'])
    .index('by_userId_provider', ['userId', 'provider'])
    .index('by_provider_providerAccountId', ['provider', 'providerAccountId']),

  providerRevocationJobs: defineTable({
    provider: v.union(v.literal('apple'), v.literal('google')),
    providerAccountId: v.optional(v.string()),
    providerAccountFingerprint: v.optional(v.string()),
    encryptedAccessToken: v.optional(v.string()),
    encryptedRefreshToken: v.optional(v.string()),
    accessTokenExpiresAt: v.optional(v.number()),
    credentialVersion: v.number(),
    status: v.union(
      v.literal('queued'),
      v.literal('running'),
      v.literal('completed'),
      v.literal('manual_required')
    ),
    attemptCount: v.number(),
    nextAttemptAt: v.optional(v.number()),
    terminalCode: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
    purgeAfter: v.optional(v.number()),
  })
    .index('by_provider_providerAccountFingerprint', [
      'provider',
      'providerAccountFingerprint',
    ])
    .index('by_status_nextAttemptAt', ['status', 'nextAttemptAt'])
    .index('by_status_updatedAt', ['status', 'updatedAt'])
    .index('by_purgeAfter', ['purgeAfter']),

  businesses: defineTable({
    ownerUserId: v.id('users'),
    externalId: v.string(),
    businessPublicId: v.optional(v.string()), // opaque nanoid(12) for QR links
    joinCode: v.optional(v.string()), // short alphanumeric code for manual entry
    name: v.string(),
    shortDescription: v.optional(v.string()),
    businessPhone: v.optional(v.string()),
    serviceTypes: v.optional(v.array(v.string())),
    serviceTags: v.optional(v.array(v.string())),
    onboardingSnapshot: v.optional(
      v.object({
        discoverySource: v.optional(v.string()),
        reason: v.optional(v.string()),
        usageAreas: v.optional(v.array(v.string())),
        ownerAgeRange: v.optional(v.string()),
        businessExample: v.optional(v.string()),
        cadenceBand: v.optional(v.string()),
        birthdayCampaignRelevant: v.optional(v.boolean()),
        joinAnniversaryCampaignRelevant: v.optional(v.boolean()),
        weakTimePromosRelevant: v.optional(v.boolean()),
        collectedAt: v.optional(v.number()),
      })
    ),
    aiProfile: v.optional(
      v.object({
        language: v.optional(v.union(v.literal('he'), v.literal('en'))),
        brandStyle: v.optional(
          v.union(
            v.literal('friendly'),
            v.literal('professional'),
            v.literal('premium'),
            v.literal('playful'),
            v.literal('minimal')
          )
        ),
        priceRange: v.optional(
          v.union(
            v.literal('low'),
            v.literal('mid'),
            v.literal('high'),
            v.literal('unknown')
          )
        ),
        businessModel: v.optional(
          v.union(
            v.literal('service'),
            v.literal('product'),
            v.literal('mixed')
          )
        ),
        customerCycleDays: v.optional(v.number()),
        businessTypeOverride: v.optional(v.string()),
        serviceNameOverride: v.optional(v.string()),
        rewardTypeOverride: v.optional(
          v.union(
            v.literal('free_item'),
            v.literal('free_service'),
            v.literal('discount'),
            v.literal('upgrade'),
            v.literal('bonus')
          )
        ),
        updatedAt: v.number(),
      })
    ),
    logoUrl: v.optional(v.string()),
    colors: v.optional(v.any()),
    subscriptionPlan: v.optional(
      v.union(v.literal('starter'), v.literal('pro'), v.literal('premium'))
    ),
    subscriptionStatus: v.optional(
      v.union(
        v.literal('active'),
        v.literal('trialing'),
        v.literal('past_due'),
        v.literal('canceled'),
        v.literal('inactive')
      )
    ),
    subscriptionStartAt: v.optional(v.union(v.number(), v.null())),
    subscriptionEndAt: v.optional(v.union(v.number(), v.null())),
    billingPeriod: v.optional(
      v.union(v.literal('monthly'), v.literal('yearly'), v.null())
    ),
    b2bCreditMonthsEarned: v.optional(v.number()),
    b2bCreditMonthsPending: v.optional(v.number()),
    customerSegmentationConfig: v.optional(
      v.object({
        riskDaysWithoutVisit: v.number(),
        frequentVisitsLast30Days: v.number(),
        dropPercentThreshold: v.number(),
        updatedAt: v.number(),
      })
    ),
    businessRetentionProfile: v.optional(
      v.object({
        schemaVersion: v.optional(v.number()),
        serviceType: v.optional(
          v.union(
            v.literal('food_drink'),
            v.literal('beauty'),
            v.literal('health_wellness'),
            v.literal('fitness'),
            v.literal('retail'),
            v.literal('professional_services'),
            v.literal('education'),
            v.literal('hospitality'),
            v.literal('other')
          )
        ),
        serviceTags: v.optional(v.array(v.string())),
        businessModel: v.optional(
          v.union(
            v.literal('service'),
            v.literal('product'),
            v.literal('mixed')
          )
        ),
        operatingScope: v.optional(
          v.union(
            v.literal('nearby'),
            v.literal('citywide'),
            v.literal('online'),
            v.literal('multiple')
          )
        ),
        preferredLanguage: v.optional(
          v.union(v.literal('he'), v.literal('en'))
        ),
        brandStyle: v.optional(
          v.union(
            v.literal('friendly'),
            v.literal('professional'),
            v.literal('premium'),
            v.literal('playful'),
            v.literal('minimal')
          )
        ),
        priceRange: v.optional(
          v.union(
            v.literal('low'),
            v.literal('mid'),
            v.literal('high'),
            v.literal('unknown')
          )
        ),
        primaryGoal: v.optional(
          v.union(
            v.literal('repeat_visits'),
            v.literal('fill_slow_hours'),
            v.literal('increase_redemptions'),
            v.literal('grow_members'),
            v.literal('promote_products'),
            v.literal('understand_customers')
          )
        ),
        adoptionReason: v.optional(v.string()),
        discoverySource: v.optional(v.string()),
        repeatModel: v.optional(
          v.object({
            cadenceBand: v.optional(
              v.union(
                v.literal('daily'),
                v.literal('weekly'),
                v.literal('biweekly'),
                v.literal('monthly'),
                v.literal('quarterly'),
                v.literal('irregular')
              )
            ),
            expectedRepeatDays: v.optional(v.number()),
            secondVisitNudgeDays: v.optional(v.number()),
            nurtureDays: v.optional(v.number()),
            winbackDays: v.optional(v.number()),
          })
        ),
        rewardModel: v.optional(
          v.object({
            primaryProgramId: v.optional(
              v.union(v.id('loyaltyPrograms'), v.null())
            ),
            rewardType: v.optional(
              v.union(
                v.literal('free_item'),
                v.literal('free_service'),
                v.literal('discount'),
                v.literal('upgrade'),
                v.literal('bonus'),
                v.literal('unknown')
              )
            ),
            rewardName: v.optional(v.union(v.string(), v.null())),
            rewardThreshold: v.optional(v.union(v.number(), v.null())),
            closeToRewardRatio: v.optional(v.number()),
            loyalVisitThreshold: v.optional(v.number()),
            vipVisitThreshold: v.optional(v.number()),
            loyalRedemptionThreshold: v.optional(v.number()),
            vipRedemptionThreshold: v.optional(v.number()),
          })
        ),
        birthdayPolicy: v.optional(
          v.object({
            enabled: v.optional(v.boolean()),
            relevance: v.optional(
              v.union(
                v.literal('high'),
                v.literal('conditional'),
                v.literal('off')
              )
            ),
          })
        ),
        joinAnniversaryPolicy: v.optional(
          v.object({
            enabled: v.optional(v.boolean()),
            relevance: v.optional(
              v.union(
                v.literal('high'),
                v.literal('conditional'),
                v.literal('off')
              )
            ),
          })
        ),
        timeBasedPromoPolicy: v.optional(
          v.object({
            enabled: v.optional(v.boolean()),
            relevance: v.optional(
              v.union(
                v.literal('high'),
                v.literal('conditional'),
                v.literal('off')
              )
            ),
          })
        ),
        learning: v.optional(
          v.object({
            status: v.optional(
              v.union(
                v.literal('defaults'),
                v.literal('learning'),
                v.literal('learned')
              )
            ),
            eligibleCustomers: v.optional(v.number()),
            eligibleEvents: v.optional(v.number()),
            observedRepeatP50Days: v.optional(v.union(v.number(), v.null())),
            observedRepeatP75Days: v.optional(v.union(v.number(), v.null())),
            learnedAt: v.optional(v.union(v.number(), v.null())),
          })
        ),
        overrides: v.optional(
          v.object({
            businessTypeOverride: v.optional(v.string()),
            expectedRepeatDays: v.optional(v.number()),
            nurtureDays: v.optional(v.number()),
            winbackDays: v.optional(v.number()),
            birthdayEnabled: v.optional(v.boolean()),
            joinAnniversaryEnabled: v.optional(v.boolean()),
            timeBasedPromoEnabled: v.optional(v.boolean()),
          })
        ),
        onboardingMeta: v.optional(
          v.object({
            ownerAgeRange: v.optional(v.string()),
            businessExample: v.optional(v.string()),
            cadenceBand: v.optional(v.string()),
            birthdayCampaignRelevant: v.optional(v.boolean()),
            joinAnniversaryCampaignRelevant: v.optional(v.boolean()),
            weakTimePromosRelevant: v.optional(v.boolean()),
            collectedAt: v.optional(v.number()),
          })
        ),
        updatedAt: v.optional(v.number()),
      })
    ),
    location: v.optional(
      v.object({
        lat: v.number(),
        lng: v.number(),
      })
    ),
    discoveryH3R5: v.optional(v.string()),
    placeId: v.optional(v.string()),
    formattedAddress: v.optional(v.string()),
    city: v.optional(v.string()),
    street: v.optional(v.string()),
    streetNumber: v.optional(v.string()),
    closedAt: v.optional(v.number()),
    closedByUserId: v.optional(v.id('users')),
    lastClosedAt: v.optional(v.number()),
    lastRestoredAt: v.optional(v.number()),
    permanentDeletionStatus: v.optional(
      v.union(
        v.literal('queued'),
        v.literal('running'),
        v.literal('failed'),
        v.literal('in_progress')
      )
    ),
    permanentDeletionJobId: v.optional(v.id('businessDeletionJobs')),
    permanentDeletionRequestedAt: v.optional(v.number()),
    onboardingResearchPurgeAfter: v.optional(v.number()),
    onboardingResearchMinimizedAt: v.optional(v.number()),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_ownerUserId', ['ownerUserId'])
    .index('by_externalId', ['externalId'])
    .index('by_businessPublicId', ['businessPublicId'])
    .index('by_joinCode', ['joinCode'])
    .index('by_isActive', ['isActive'])
    .index('by_isActive_discoveryH3R5', ['isActive', 'discoveryH3R5'])
    .index('by_discovery_missing_cell_location', [
      'isActive',
      'discoveryH3R5',
      'location.lat',
    ])
    .index('by_onboardingResearchPurgeAfter', ['onboardingResearchPurgeAfter'])
    .index('by_placeId', ['placeId'])
    .searchIndex('search_public_name', {
      searchField: 'name',
      filterFields: ['isActive'],
    }),

  businessDeletionJobs: defineTable({
    businessId: v.string(),
    requestedByUserId: v.id('users'),
    businessNameSnapshot: v.string(),
    status: v.union(
      v.literal('queued'),
      v.literal('running'),
      v.literal('failed'),
      v.literal('completed')
    ),
    phase: v.union(
      v.literal('queued'),
      v.literal('discover_recipients'),
      v.literal('schedule_notifications'),
      v.literal('clear_active_business_references'),
      v.literal('capture_assets'),
      v.literal('reconcile_cross_business_referrals'),
      v.literal('redact_retained_audits'),
      v.literal('delete_business_data'),
      v.literal('cleanup_assets'),
      v.literal('capture_customers'),
      v.literal('capture_staff'),
      v.literal('clear_active_user_refs'),
      v.literal('reconcile_b2b'),
      v.literal('redact_audit'),
      v.literal('purge_customer_referrals'),
      v.literal('purge_scans_events'),
      v.literal('purge_messages'),
      v.literal('purge_ai'),
      v.literal('purge_campaigns'),
      v.literal('purge_staff'),
      v.literal('purge_api'),
      v.literal('purge_onboarding'),
      v.literal('purge_memberships'),
      v.literal('purge_subscriptions'),
      v.literal('purge_programs'),
      v.literal('purge_assets'),
      v.literal('verify'),
      v.literal('finalize'),
      v.literal('completed')
    ),
    requestedAt: v.optional(v.number()),
    billingSnapshot: v.optional(v.any()),
    failureCode: v.optional(v.string()),
    failureDetail: v.optional(v.string()),
    cursor: v.optional(v.string()),
    progress: v.optional(v.any()),
    createdAt: v.number(),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index('by_businessId', ['businessId'])
    .index('by_requestedByUserId', ['requestedByUserId'])
    .index('by_requestedByUserId_status', ['requestedByUserId', 'status'])
    .index('by_status_updatedAt', ['status', 'updatedAt'])
    .index('by_status_completedAt', ['status', 'completedAt']),

  businessDeletionRecipients: defineTable({
    jobId: v.id('businessDeletionJobs'),
    userId: v.id('users'),
    audience: v.union(v.literal('customer'), v.literal('staff')),
    pushStatus: v.union(
      v.literal('pending'),
      v.literal('scheduled'),
      v.literal('attempted'),
      v.literal('unknown'),
      v.literal('sent'),
      v.literal('failed'),
      v.literal('skipped')
    ),
    scheduledAt: v.optional(v.number()),
    attemptedAt: v.optional(v.number()),
    deliveredAt: v.optional(v.number()),
    failureDetail: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_jobId', ['jobId'])
    .index('by_jobId_userId', ['jobId', 'userId'])
    .index('by_jobId_pushStatus', ['jobId', 'pushStatus'])
    .index('by_userId', ['userId']),

  businessDeletionAssets: defineTable({
    jobId: v.id('businessDeletionJobs'),
    storageId: v.id('_storage'),
    cleanupStatus: v.union(
      v.literal('pending'),
      v.literal('deleted'),
      v.literal('preserved_shared'),
      v.literal('failed')
    ),
    failureDetail: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_jobId', ['jobId'])
    .index('by_jobId_storageId', ['jobId', 'storageId'])
    .index('by_jobId_cleanupStatus', ['jobId', 'cleanupStatus']),

  businessStaff: defineTable({
    businessId: v.id('businesses'),
    userId: v.id('users'),
    staffRole: v.union(
      v.literal('owner'),
      v.literal('manager'),
      v.literal('staff')
    ),
    status: v.optional(
      v.union(v.literal('active'), v.literal('suspended'), v.literal('removed'))
    ),
    isActive: v.boolean(),
    joinedAt: v.optional(v.number()),
    statusChangedAt: v.optional(v.number()),
    statusChangedByUserId: v.optional(v.id('users')),
    roleChangedAt: v.optional(v.number()),
    roleChangedByUserId: v.optional(v.id('users')),
    removedAt: v.optional(v.number()),
    removedByUserId: v.optional(v.id('users')),
    lastSeenAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index('by_businessId', ['businessId'])
    .index('by_userId', ['userId'])
    .index('by_businessId_userId', ['businessId', 'userId'])
    .index('by_businessId_status', ['businessId', 'status']),

  recommendationInteractions: defineTable({
    businessId: v.id('businesses'),
    actorUserId: v.id('users'),
    stableId: v.union(
      v.literal('subscription.action_required'),
      v.literal('setup.address.resolve'),
      v.literal('setup.profile.complete'),
      v.literal('program.publish_first'),
      v.literal('program.publish_draft'),
      v.literal('campaign.create_first'),
      v.literal('campaign.publish_draft'),
      v.literal('campaign.resume_paused'),
      v.literal('campaign.next_scheduled'),
      v.literal('retention.reengage_inactive'),
      v.literal('growth.near_reward'),
      v.literal('team.pending_invitations'),
      v.literal('subscription.quota_near')
    ),
    evidenceFingerprint: v.string(),
    interactionState: v.union(
      v.literal('dismissed'),
      v.literal('snoozed'),
      v.literal('completed'),
      v.literal('invalidated')
    ),
    hiddenUntil: v.optional(v.number()),
    reasonCode: v.optional(
      v.union(
        v.literal('USER_DISMISSED'),
        v.literal('USER_SNOOZED'),
        v.literal('SERVER_COMPLETED'),
        v.literal('EVIDENCE_CHANGED'),
        v.literal('TARGET_MISSING'),
        v.literal('TARGET_INCONSISTENT'),
        v.literal('BUSINESS_MISMATCH'),
        v.literal('PERMISSION_CHANGED'),
        v.literal('NO_LONGER_APPLICABLE')
      )
    ),
    policyVersion: v.optional(v.string()),
    policyHash: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
    invalidatedAt: v.optional(v.number()),
  })
    .index('by_businessId', ['businessId'])
    .index('by_actor_business', ['actorUserId', 'businessId'])
    .index('by_actor_business_stableId', [
      'actorUserId',
      'businessId',
      'stableId',
    ])
    .index('by_actor_business_stableId_fingerprint', [
      'actorUserId',
      'businessId',
      'stableId',
      'evidenceFingerprint',
    ]),

  recommendationGuideSessions: defineTable({
    businessId: v.id('businesses'),
    actorUserId: v.id('users'),
    stableId: v.union(
      v.literal('subscription.action_required'),
      v.literal('setup.address.resolve'),
      v.literal('setup.profile.complete'),
      v.literal('program.publish_first'),
      v.literal('program.publish_draft'),
      v.literal('campaign.create_first'),
      v.literal('campaign.publish_draft'),
      v.literal('campaign.resume_paused'),
      v.literal('campaign.next_scheduled'),
      v.literal('retention.reengage_inactive'),
      v.literal('growth.near_reward'),
      v.literal('team.pending_invitations'),
      v.literal('subscription.quota_near')
    ),
    guideId: v.union(
      v.literal('subscription-recover'),
      v.literal('address-resolve'),
      v.literal('profile-complete'),
      v.literal('program-create'),
      v.literal('program-publish'),
      v.literal('campaign-create'),
      v.literal('campaign-publish'),
      v.literal('campaign-resume'),
      v.literal('campaign-schedule-review'),
      v.literal('inactive-review'),
      v.literal('near-reward'),
      v.literal('team-pending'),
      v.literal('quota-review')
    ),
    evidenceFingerprint: v.string(),
    entityId: v.optional(v.string()),
    entityKind: v.optional(
      v.union(v.literal('program'), v.literal('campaign'))
    ),
    issuedAt: v.number(),
    expiresAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_actor_business', ['actorUserId', 'businessId'])
    .index('by_actor_business_stableId', [
      'actorUserId',
      'businessId',
      'stableId',
    ])
    .index('by_expiresAt', ['expiresAt']),

  smartManagerMigrations: defineTable({
    migrationKey: v.literal('smart_manager_batch_1_v1'),
    migrationVersion: v.literal(1),
    status: v.union(
      v.literal('running'),
      v.literal('retryable'),
      v.literal('completed')
    ),
    phase: v.union(
      v.literal('policy'),
      v.literal('load_business_page'),
      v.literal('evaluation_state'),
      v.literal('fact_snapshot'),
      v.literal('shadow_comparison'),
      v.literal('decisions'),
      v.literal('initialize_business')
    ),
    businessCursor: v.union(v.string(), v.null()),
    pendingBusinessIds: v.array(v.id('businesses')),
    pendingBusinessIndex: v.number(),
    pendingPageCursor: v.union(v.string(), v.null()),
    pendingPageIsDone: v.boolean(),
    currentBusinessHadEvaluationState: v.boolean(),
    decisionAfterStableId: v.optional(v.string()),
    decisionStableId: v.optional(v.string()),
    pageSize: v.number(),
    checkpointVersion: v.number(),
    processedCount: v.number(),
    initializedCount: v.number(),
    reconciledCount: v.number(),
    leaseToken: v.optional(v.string()),
    leaseExpiresAt: v.optional(v.number()),
    failureCount: v.number(),
    lastFailureCode: v.optional(v.string()),
    lastFailureDetail: v.optional(v.string()),
    lastFailedAt: v.optional(v.number()),
    startedAt: v.number(),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
  }).index('by_migrationKey', ['migrationKey']),

  smartManagerPolicyVersions: defineTable({
    version: v.string(),
    schemaVersion: v.number(),
    policyHash: v.string(),
    config: smartManagerPolicyConfigValidator,
    effectiveFrom: v.number(),
    reason: v.string(),
    createdAt: v.number(),
  })
    .index('by_version', ['version'])
    .index('by_effectiveFrom', ['effectiveFrom'])
    .index('by_policyHash', ['policyHash']),

  smartManagerFactSnapshots: defineTable({
    businessId: v.id('businesses'),
    schemaVersion: v.number(),
    observedAt: v.number(),
    sourceGeneration: v.number(),
    sourceWatermark: v.string(),
    factHash: v.string(),
    capabilityAvailability:
      persistedSmartManagerCapabilityAvailabilityValidator,
    facts: smartManagerFactEnvelopeValidator,
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_sourceGeneration', ['businessId', 'sourceGeneration'])
    .index('by_updatedAt', ['updatedAt']),

  smartManagerEvaluationStates: defineTable({
    businessId: v.id('businesses'),
    dirtyAt: v.number(),
    dirtyDomains: v.array(
      v.union(
        v.literal('business'),
        v.literal('profile'),
        v.literal('programs'),
        v.literal('memberships'),
        v.literal('events'),
        v.literal('campaigns'),
        v.literal('team'),
        v.literal('entitlements')
      )
    ),
    dirtyReasons: v.array(v.string()),
    generation: v.number(),
    nextEvaluationAt: v.number(),
    evaluationScheduledAt: v.optional(v.number()),
    leaseToken: v.optional(v.string()),
    leaseGeneration: v.optional(v.number()),
    leaseExpiresAt: v.optional(v.number()),
    leasePolicyVersion: v.optional(v.string()),
    leasePolicyHash: v.optional(v.string()),
    attemptCount: v.number(),
    attemptGeneration: v.optional(v.number()),
    lastFactHash: v.optional(v.string()),
    lastSuccessfulGeneration: v.optional(v.number()),
    lastSuccessfulEvaluationAt: v.optional(v.number()),
    failureCode: v.optional(v.string()),
    failureDetail: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_nextEvaluationAt', ['nextEvaluationAt'])
    .index('by_leaseExpiresAt', ['leaseExpiresAt'])
    .index('by_updatedAt', ['updatedAt']),

  smartManagerDecisions: defineTable({
    businessId: v.id('businesses'),
    stableId: v.string(),
    category: v.union(
      v.literal('operational'),
      v.literal('setup'),
      v.literal('retention'),
      v.literal('growth'),
      v.literal('informational')
    ),
    priority: v.number(),
    evidenceFingerprint: v.string(),
    evidenceObservedAt: v.number(),
    factHash: v.string(),
    decisionHash: v.string(),
    policyVersion: v.string(),
    policyHash: v.string(),
    sourceGeneration: v.number(),
    state: v.union(v.literal('shadow_active'), v.literal('shadow_inactive')),
    decision: smartManagerDecisionSummaryValidator,
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_stableId', ['businessId', 'stableId'])
    .index('by_businessId_state', ['businessId', 'state'])
    .index('by_updatedAt', ['updatedAt']),

  smartManagerShadowComparisons: defineTable({
    businessId: v.id('businesses'),
    sourceGeneration: v.number(),
    factHash: v.string(),
    policyVersion: v.string(),
    policyHash: v.string(),
    comparisonHash: v.string(),
    status: v.union(
      v.literal('parity'),
      v.literal('mismatch'),
      v.literal('bounded_source_unavailable')
    ),
    canonicalSummary: smartManagerComparisonSummaryValidator,
    liveSummary: smartManagerComparisonSummaryValidator,
    differences: v.array(v.string()),
    comparedAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_status_updatedAt', ['status', 'updatedAt'])
    .index('by_updatedAt', ['updatedAt']),

  smartManagerAuditEvents: defineTable({
    businessId: v.id('businesses'),
    eventType: v.union(
      v.literal('evaluation_succeeded'),
      v.literal('evaluation_failed'),
      v.literal('parity_changed'),
      v.literal('migration_initialized'),
      v.literal('prepared_action_created'),
      v.literal('prepared_action_superseded'),
      v.literal('prepared_action_stale'),
      v.literal('ai_generation_requested'),
      v.literal('ai_cache_hit'),
      v.literal('ai_generation_succeeded'),
      v.literal('ai_generation_failed'),
      v.literal('ai_generation_stale_discarded'),
      v.literal('prepared_copy_selected'),
      v.literal('action_approved'),
      v.literal('materialization_started'),
      v.literal('materialization_finalized'),
      v.literal('materialization_failed'),
      v.literal('delivery_started'),
      v.literal('delivery_completed'),
      v.literal('delivery_completed_with_failures'),
      v.literal('delivery_failed'),
      v.literal('delivery_invalidated')
    ),
    sourceGeneration: v.number(),
    factHash: v.optional(v.string()),
    policyVersion: v.string(),
    policyHash: v.string(),
    actorUserId: v.optional(v.id('users')),
    preparedActionId: v.optional(v.id('smartManagerPreparedActions')),
    campaignRunId: v.optional(v.id('campaignRuns')),
    detail: v.optional(smartManagerAuditEventDetailValidator),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_eventType', ['businessId', 'eventType'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_actorUserId', ['actorUserId'])
    .index('by_expiresAt', ['expiresAt']),

  smartManagerPreparedActions: defineTable({
    businessId: v.id('businesses'),
    stableId: v.literal('retention.reengage_inactive'),
    actionKind: v.literal('winback_campaign'),
    schemaVersion: v.literal(1),
    actionContractVersion: v.literal('smart-manager-winback-action-v1'),
    preparationKey: v.string(),
    authorityMode: smartManagerAuthorityModeValidator,
    authorityBindingHash: v.string(),
    decisionId: v.id('smartManagerDecisions'),
    decisionHash: v.string(),
    evidenceFingerprint: v.string(),
    factHash: v.string(),
    sourceGeneration: v.number(),
    policyVersion: v.string(),
    policyHash: v.string(),
    comparisonHash: v.string(),
    audienceDefinitionVersion: v.literal('smart-manager-at-risk-v1'),
    segment: v.literal('at_risk'),
    audienceCount: v.number(),
    lifecycleSourceFingerprint: v.string(),
    observedAt: v.number(),
    recipientCeiling: v.number(),
    materializationState: v.union(
      v.literal('not_materialized'),
      v.literal('materializing'),
      v.literal('ready_for_delivery'),
      v.literal('invalidated'),
      v.literal('failed')
    ),
    channelStrategy: smartManagerPreparedChannelStrategyValidator,
    campaignDraft: smartManagerPreparedCampaignDraftValidator,
    selectedCopyId: v.optional(v.id('smartManagerPreparedActionCopies')),
    selectedCopyRevision: v.optional(v.number()),
    nextCopyRevision: v.number(),
    copyRevisionLimit: v.literal(10),
    generationState: smartManagerPreparedActionGenerationStateValidator,
    generationActorUserId: v.optional(v.id('users')),
    generationRequestKind: v.optional(
      v.union(v.literal('initial_prepare'), v.literal('explicit_regeneration'))
    ),
    generationRequestToken: v.optional(v.string()),
    generationRequestBindingHash: v.optional(v.string()),
    generationExpectedCopyId: v.optional(
      v.id('smartManagerPreparedActionCopies')
    ),
    generationExpectedCopyRevision: v.optional(v.number()),
    generationReservedCopyRevision: v.optional(v.number()),
    generationVersion: v.optional(v.string()),
    generationPromptVersion: v.optional(v.string()),
    generationPromptHash: v.optional(v.string()),
    generationInputHash: v.optional(v.string()),
    generationFailureCode: v.optional(smartManagerAiFailureCodeValidator),
    generationRequestedAt: v.optional(v.number()),
    generationCompletedAt: v.optional(v.number()),
    state: smartManagerPreparedActionStateValidator,
    staleReason: v.optional(v.string()),
    staleAt: v.optional(v.number()),
    supersededAt: v.optional(v.number()),
    preparedByUserId: v.optional(v.id('users')),
    approvedCampaignRunId: v.optional(v.id('campaignRuns')),
    approvalKey: v.optional(v.string()),
    approvedAt: v.optional(v.number()),
    expiresAt: v.number(),
    retentionExpiresAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId_preparationKey', ['businessId', 'preparationKey'])
    .index('by_businessId_stableId_state', ['businessId', 'stableId', 'state'])
    .index('by_preparedByUserId', ['preparedByUserId'])
    .index('by_generationActorUserId', ['generationActorUserId'])
    .index('by_approvedCampaignRunId', ['approvedCampaignRunId'])
    .index('by_retentionExpiresAt', ['retentionExpiresAt']),

  smartManagerPreparedActionCopies: defineTable({
    preparedActionId: v.id('smartManagerPreparedActions'),
    businessId: v.id('businesses'),
    revision: v.number(),
    title: v.string(),
    body: v.string(),
    contentHash: v.string(),
    provenance: smartManagerPreparedActionCopyProvenanceValidator,
    generationVersion: v.string(),
    promptVersion: v.optional(v.string()),
    promptHash: v.optional(v.string()),
    inputHash: v.optional(v.string()),
    providerModel: v.optional(v.string()),
    requestBindingHash: v.optional(v.string()),
    createdAt: v.number(),
    retentionExpiresAt: v.number(),
  })
    .index('by_preparedActionId_revision', ['preparedActionId', 'revision'])
    .index('by_businessId', ['businessId'])
    .index('by_retentionExpiresAt', ['retentionExpiresAt']),

  loyaltyPrograms: defineTable({
    businessId: v.id('businesses'),
    status: v.optional(
      v.union(v.literal('draft'), v.literal('active'), v.literal('archived'))
    ),
    publishedAt: v.optional(v.number()),
    title: v.string(),
    description: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    imageStorageId: v.optional(v.id('_storage')),
    rewardName: v.string(),
    maxStamps: v.number(),
    cardTerms: v.optional(v.string()),
    rewardConditions: v.optional(v.string()),
    stampIcon: v.string(),
    stampShape: v.optional(v.string()),
    cardThemeId: v.optional(v.string()),
    posSortOrder: v.optional(v.number()),
    allowPosEnroll: v.optional(v.boolean()),
    lastStructureChangedAt: v.optional(v.number()),
    structureSignature: v.optional(v.string()),
    isArchived: v.optional(v.boolean()),
    archivedAt: v.optional(v.number()),
    archivedByUserId: v.optional(v.id('users')),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_status', ['businessId', 'status'])
    .index('by_imageStorageId', ['imageStorageId'])
    .index('by_isActive', ['isActive']),

  memberships: defineTable({
    userId: v.id('users'),
    businessId: v.id('businesses'),
    programId: v.id('loyaltyPrograms'),
    currentStamps: v.number(),
    lastStampAt: v.optional(v.number()),
    joinSource: v.optional(v.string()), // src param from join QR link
    joinCampaign: v.optional(v.string()), // camp param from join QR link
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_userId', ['userId'])
    .index('by_programId', ['programId'])
    .index('by_programId_userId', ['programId', 'userId'])
    .index('by_businessId_userId', ['businessId', 'userId'])
    .index('by_businessId', ['businessId'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_userId_businessId', ['userId', 'businessId'])
    .index('by_userId_programId', ['userId', 'programId']),

  referralConfigs: defineTable({
    businessId: v.id('businesses'),
    isEnabled: v.boolean(),
    configVersion: v.number(),
    rewardType: v.union(v.literal('STAMP'), v.literal('BENEFIT')),
    rewardValue: v.number(),
    benefitTitle: v.optional(v.string()),
    benefitDescription: v.optional(v.string()),
    benefitExpirationDays: v.optional(
      v.union(v.literal(14), v.literal(30), v.literal(60), v.literal(90))
    ),
    rewardRecipients: v.union(
      v.literal('referrer'),
      v.literal('referred'),
      v.literal('both')
    ),
    monthlyLimit: v.union(
      v.literal('unlimited'),
      v.literal(5),
      v.literal(10),
      v.literal(20),
      v.literal(50)
    ),
    createdByUserId: v.id('users'),
    updatedByUserId: v.id('users'),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_businessId', ['businessId']),

  customerReferralLinks: defineTable({
    code: v.string(),
    businessId: v.id('businesses'),
    referrerUserId: v.optional(v.id('users')),
    originProgramId: v.id('loyaltyPrograms'),
    membershipId: v.optional(v.id('memberships')),
    shareSurface: v.union(v.literal('card_screen'), v.literal('business_page')),
    status: v.union(
      v.literal('active'),
      v.literal('expired'),
      v.literal('disabled')
    ),
    expiresAt: v.number(),
    openCount: v.number(),
    lastOpenedAt: v.optional(v.number()),
    lastOpenedByUserId: v.optional(v.id('users')),
    lastOpenCountedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_updatedAt', ['updatedAt'])
    .index('by_code', ['code'])
    .index('by_referrer_business_origin_status', [
      'referrerUserId',
      'businessId',
      'originProgramId',
      'status',
    ])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_businessId_originProgramId', ['businessId', 'originProgramId'])
    .index('by_membershipId', ['membershipId'])
    .index('by_status_expiresAt', ['status', 'expiresAt']),

  customerReferrals: defineTable({
    businessId: v.id('businesses'),
    referralLinkId: v.id('customerReferralLinks'),
    referrerUserId: v.optional(v.id('users')),
    referredUserId: v.optional(v.id('users')),
    originProgramId: v.id('loyaltyPrograms'),
    originMembershipId: v.optional(v.id('memberships')),
    joinedMembershipIds: v.array(v.id('memberships')),
    status: v.union(
      v.literal('pending'),
      v.literal('qualified'),
      v.literal('completed'),
      v.literal('skipped'),
      v.literal('invalid')
    ),
    skipReason: v.optional(v.string()),
    rewardGrantStatus: v.union(
      v.literal('not_started'),
      v.literal('granted'),
      v.literal('skipped_limit'),
      v.literal('skipped_no_recipient')
    ),
    qualificationEventId: v.optional(v.id('events')),
    qualifiedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    rewardDefinitionSnapshot: v.object({
      configVersion: v.number(),
      rewardType: v.union(v.literal('STAMP'), v.literal('BENEFIT')),
      rewardValue: v.number(),
      benefitTitle: v.optional(v.string()),
      benefitDescription: v.optional(v.string()),
      benefitExpirationDays: v.optional(
        v.union(v.literal(14), v.literal(30), v.literal(60), v.literal(90))
      ),
      rewardRecipients: v.union(
        v.literal('referrer'),
        v.literal('referred'),
        v.literal('both')
      ),
      monthlyLimit: v.union(
        v.literal('unlimited'),
        v.literal(5),
        v.literal(10),
        v.literal(20),
        v.literal(50)
      ),
      originProgramId: v.id('loyaltyPrograms'),
      originMembershipId: v.optional(v.id('memberships')),
      createdAt: v.number(),
    }),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_updatedAt', ['updatedAt'])
    .index('by_businessId_referredUserId', ['businessId', 'referredUserId'])
    .index('by_referredUserId', ['referredUserId'])
    .index('by_referrerUserId_businessId_createdAt', [
      'referrerUserId',
      'businessId',
      'createdAt',
    ])
    .index('by_businessId_status_createdAt', [
      'businessId',
      'status',
      'createdAt',
    ])
    .index('by_referralLinkId', ['referralLinkId'])
    .index('by_qualificationEventId', ['qualificationEventId'])
    .index('by_originProgramId', ['originProgramId']),

  referralRewards: defineTable({
    customerReferralId: v.id('customerReferrals'),
    businessId: v.id('businesses'),
    recipientUserId: v.id('users'),
    recipientRole: v.union(v.literal('referrer'), v.literal('referred')),
    configuredRewardType: v.union(v.literal('STAMP'), v.literal('BENEFIT')),
    actualRewardType: v.union(v.literal('STAMP'), v.literal('BENEFIT')),
    conversionReason: v.optional(v.string()),
    rewardValue: v.number(),
    benefitTitle: v.optional(v.string()),
    benefitDescription: v.optional(v.string()),
    targetProgramId: v.optional(v.id('loyaltyPrograms')),
    targetMembershipId: v.optional(v.id('memberships')),
    status: v.union(
      v.literal('granted'),
      v.literal('redeemed'),
      v.literal('expired'),
      v.literal('skipped'),
      v.literal('revoked')
    ),
    grantedEventId: v.optional(v.id('events')),
    redeemedEventId: v.optional(v.id('events')),
    qualificationEventId: v.id('events'),
    expiresAt: v.optional(v.number()),
    redeemedAt: v.optional(v.number()),
    redeemedByUserId: v.optional(v.id('users')),
    redemptionScanSessionId: v.optional(v.id('scanSessions')),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_updatedAt', ['updatedAt'])
    .index('by_customerReferralId_recipientUserId', [
      'customerReferralId',
      'recipientUserId',
    ])
    .index('by_businessId_status_createdAt', [
      'businessId',
      'status',
      'createdAt',
    ])
    .index('by_businessId_recipientUserId_status', [
      'businessId',
      'recipientUserId',
      'status',
    ])
    .index('by_recipientUserId_status_expiresAt', [
      'recipientUserId',
      'status',
      'expiresAt',
    ])
    .index('by_targetMembershipId_status_createdAt', [
      'targetMembershipId',
      'status',
      'createdAt',
    ])
    .index('by_qualificationEventId', ['qualificationEventId'])
    .index('by_status_expiresAt', ['status', 'expiresAt']),

  businessReferralLinks: defineTable({
    code: v.string(),
    referrerBusinessId: v.id('businesses'),
    createdByUserId: v.optional(v.id('users')),
    status: v.union(
      v.literal('active'),
      v.literal('expired'),
      v.literal('disabled')
    ),
    expiresAt: v.number(),
    openCount: v.number(),
    lastOpenedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_updatedAt', ['updatedAt'])
    .index('by_code', ['code'])
    .index('by_referrerBusinessId', ['referrerBusinessId'])
    .index('by_referrerBusinessId_status', ['referrerBusinessId', 'status'])
    .index('by_createdByUserId', ['createdByUserId'])
    .index('by_status_expiresAt', ['status', 'expiresAt']),

  businessReferrals: defineTable({
    businessReferralLinkId: v.id('businessReferralLinks'),
    referrerBusinessId: v.id('businesses'),
    referredBusinessId: v.optional(v.id('businesses')),
    referredBusinessDeletedAt: v.optional(v.number()),
    createdByUserId: v.optional(v.id('users')),
    status: v.union(
      v.literal('pending_subscription'),
      v.literal('waiting_30_days'),
      v.literal('credited'),
      v.literal('skipped')
    ),
    skipReason: v.optional(v.string()),
    paidSubscriptionDetectedAt: v.optional(v.number()),
    qualificationDueAt: v.optional(v.number()),
    subscriptionPlan: v.optional(
      v.union(v.literal('starter'), v.literal('pro'), v.literal('premium'))
    ),
    billingPeriod: v.optional(
      v.union(v.literal('monthly'), v.literal('yearly'))
    ),
    creditMonths: v.number(),
    creditAppliedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_updatedAt', ['updatedAt'])
    .index('by_referredBusinessId', ['referredBusinessId'])
    .index('by_referrerBusinessId_status_createdAt', [
      'referrerBusinessId',
      'status',
      'createdAt',
    ])
    .index('by_status_qualificationDueAt', ['status', 'qualificationDueAt'])
    .index('by_businessReferralLinkId', ['businessReferralLinkId'])
    .index('by_createdByUserId', ['createdByUserId']),

  referralAdminAuditLog: defineTable({
    actorAdminUserId: v.id('users'),
    action: v.union(
      v.literal('disable_customer_referral_link'),
      v.literal('disable_business_referral_link'),
      v.literal('revoke_referral_reward'),
      v.literal('mark_customer_referral_invalid')
    ),
    targetType: v.union(
      v.literal('customerReferralLink'),
      v.literal('businessReferralLink'),
      v.literal('referralReward'),
      v.literal('customerReferral')
    ),
    targetId: v.string(),
    businessId: v.optional(v.id('businesses')),
    customerReferralId: v.optional(v.id('customerReferrals')),
    referralRewardId: v.optional(v.id('referralRewards')),
    beforeSnapshot: v.optional(v.any()),
    afterSnapshot: v.optional(v.any()),
    reasonCode: v.string(),
    reasonNote: v.string(),
    redactedAt: v.optional(v.number()),
    purgeAfter: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_actorAdminUserId_createdAt', ['actorAdminUserId', 'createdAt'])
    .index('by_targetType_targetId', ['targetType', 'targetId'])
    .index('by_targetType_targetId_createdAt', [
      'targetType',
      'targetId',
      'createdAt',
    ])
    .index('by_targetType_createdAt', ['targetType', 'createdAt'])
    .index('by_targetId_createdAt', ['targetId', 'createdAt'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_customerReferralId', ['customerReferralId'])
    .index('by_referralRewardId', ['referralRewardId'])
    .index('by_purgeAfter', ['purgeAfter'])
    .index('by_createdAt', ['createdAt']),

  events: defineTable({
    type: v.string(), // e.g. STAMP_ADDED | REWARD_REDEEMED
    businessId: v.id('businesses'),
    programId: v.id('loyaltyPrograms'),
    membershipId: v.optional(v.id('memberships')),
    actorUserId: v.optional(v.id('users')),
    customerUserId: v.optional(v.id('users')),
    source: v.optional(
      v.union(
        v.literal('scanner_commit'),
        v.literal('scanner_undo'),
        v.literal('manual_adjustment'),
        v.literal('referral_reward'),
        v.literal('referral_benefit_redeem')
      )
    ),
    revertsEventId: v.optional(v.id('events')),
    reversalEventId: v.optional(v.id('events')),
    reasonCode: v.optional(v.string()),
    reasonNote: v.optional(v.string()),
    scannerRuntimeSessionId: v.optional(v.string()),
    deviceId: v.optional(v.string()),
    membershipStateBefore: v.optional(
      v.object({
        currentStamps: v.number(),
        lastStampAt: v.optional(v.number()),
        isActive: v.optional(v.boolean()),
      })
    ),
    membershipStateAfter: v.optional(
      v.object({
        currentStamps: v.number(),
        lastStampAt: v.optional(v.number()),
        isActive: v.optional(v.boolean()),
      })
    ),
    metadata: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_businessId_type_createdAt', ['businessId', 'type', 'createdAt'])
    .index('by_businessId_customerUserId_createdAt', [
      'businessId',
      'customerUserId',
      'createdAt',
    ])
    .index('by_actorUserId', ['actorUserId'])
    .index('by_customerUserId', ['customerUserId'])
    .index('by_membershipId_createdAt', ['membershipId', 'createdAt'])
    .index('by_revertsEventId', ['revertsEventId'])
    .index('by_reversalEventId', ['reversalEventId'])
    .index('by_scannerRuntimeSessionId_createdAt', [
      'scannerRuntimeSessionId',
      'createdAt',
    ])
    .index('by_createdAt', ['createdAt']),

  // Additive, authenticated operation receipts. No QR, tokens or executable intent.
  webPushSubscriptions: defineTable({
    userId: v.id('users'),
    endpointHash: v.string(),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_user_active', ['userId', 'active'])
    .index('by_endpointHash', ['endpointHash']),

  scannerCommandReceipts: defineTable({
    actorId: v.id('users'),
    customerId: v.optional(v.id('users')),
    operationId: v.string(),
    operation: v.string(),
    businessId: v.id('businesses'),
    programId: v.id('loyaltyPrograms'),
    runtimeId: v.string(),
    deviceId: v.string(),
    binding: v.string(),
    result: v.any(),
    createdAt: v.number(),
  })
    .index('by_actor_operation', ['actorId', 'operationId'])
    .index('by_customer', ['customerId']),

  scanSessions: defineTable({
    businessId: v.id('businesses'),
    programId: v.id('loyaltyPrograms'),
    customerId: v.optional(v.id('users')),
    actorUserId: v.optional(v.id('users')),
    scannerRuntimeSessionId: v.optional(v.string()),
    deviceId: v.optional(v.string()),
    actionType: v.union(v.literal('stamp'), v.literal('redeem')),
    tokenVersion: v.number(),
    tokenSignature: v.string(),
    tokenNonce: v.optional(v.string()),
    tokenIssuedAt: v.number(),
    tokenExpiresAt: v.number(),
    resolvedMembershipId: v.optional(v.id('memberships')),
    status: v.union(
      v.literal('ready'),
      v.literal('committed'),
      v.literal('failed_business'),
      v.literal('expired')
    ),
    failedCode: v.optional(v.string()),
    result: v.optional(v.any()),
    createdAt: v.number(),
    expiresAt: v.number(),
    committedAt: v.optional(v.number()),
  })
    .index('by_businessId', ['businessId'])
    .index('by_customerId', ['customerId'])
    .index('by_actorUserId', ['actorUserId'])
    .index('by_scannerRuntimeSessionId', ['scannerRuntimeSessionId'])
    .index('by_scannerRuntimeSessionId_createdAt', [
      'scannerRuntimeSessionId',
      'createdAt',
    ])
    .index('by_tokenNonce', ['tokenNonce'])
    .index('by_status', ['status']),

  scanTokenEvents: defineTable({
    businessId: v.id('businesses'),
    programId: v.id('loyaltyPrograms'),
    customerId: v.id('users'),
    signature: v.string(),
    nonce: v.optional(v.string()),
    tokenVersion: v.optional(v.number()),
    actionType: v.optional(v.union(v.literal('stamp'), v.literal('redeem'))),
    membershipId: v.optional(v.id('memberships')),
    actorUserId: v.optional(v.id('users')),
    scanSessionId: v.optional(v.id('scanSessions')),
    tokenTimestamp: v.number(),
    consumedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_signature', ['signature'])
    .index('by_nonce', ['nonce'])
    .index('by_businessId', ['businessId'])
    .index('by_businessProgram', ['businessId', 'programId'])
    .index('by_customerId', ['customerId']),

  emailOtps: defineTable({
    email: v.string(),
    code: v.string(),
    status: v.union(
      v.literal('pending'),
      v.literal('sent'),
      v.literal('failed'),
      v.literal('consumed'),
      v.literal('invalidated')
    ),
    attempts: v.number(),
    maxAttempts: v.number(),
    expiresAt: v.number(),
    createdAt: v.number(),
    sentAt: v.optional(v.number()),
    consumedAt: v.optional(v.number()),
    failureReason: v.optional(v.string()),
  })
    .index('by_email', ['email'])
    .index('by_expiresAt', ['expiresAt'])
    .index('by_status', ['status']),

  // -------------------------
  // Future scaffolds (no MVP UI)
  // -------------------------
  campaigns: defineTable({
    businessId: v.id('businesses'),
    type: v.union(
      v.literal('welcome'),
      v.literal('second_visit'),
      v.literal('finish_card'),
      v.literal('vip_retention'),
      v.literal('birthday'),
      v.literal('join_anniversary'),
      v.literal('anniversary'),
      v.literal('winback'),
      v.literal('general_promo'),
      v.literal('time_based_promo'),
      v.literal('product_promo'),
      v.literal('promo'),
      v.literal('ai_marketing'),
      v.literal('ai_retention'),
      v.literal('retention_action')
    ),
    programId: v.optional(v.id('loyaltyPrograms')),
    title: v.optional(v.string()),
    messageTitle: v.optional(v.string()),
    messageBody: v.optional(v.string()),
    prompt: v.optional(v.string()),
    status: v.optional(
      v.union(
        v.literal('draft'),
        v.literal('active'),
        v.literal('paused'),
        v.literal('completed'),
        v.literal('archived')
      )
    ),
    rules: v.optional(v.any()),
    channels: v.optional(v.array(v.string())),
    automationEnabled: v.optional(v.boolean()),
    family: v.optional(
      v.union(
        v.literal('lifecycle'),
        v.literal('promo'),
        v.literal('celebration'),
        v.literal('loyalty')
      )
    ),
    opportunityType: v.optional(
      v.union(
        v.literal('welcome'),
        v.literal('second_visit'),
        v.literal('winback'),
        v.literal('finish_card'),
        v.literal('vip_retention'),
        v.literal('birthday'),
        v.literal('join_anniversary'),
        v.literal('general_promo'),
        v.literal('time_based_promo'),
        v.literal('product_promo')
      )
    ),
    audienceSource: v.optional(
      v.union(v.literal('automatic'), v.literal('manual_override'))
    ),
    activationStatus: v.optional(
      v.union(
        v.literal('draft'),
        v.literal('active'),
        v.literal('paused'),
        v.literal('completed'),
        v.literal('archived')
      )
    ),
    schedule: v.optional(
      v.object({
        mode: v.optional(
          v.union(
            v.literal('send_now'),
            v.literal('one_time'),
            v.literal('recurring')
          )
        ),
        sendAt: v.optional(v.number()),
        nextRunAt: v.optional(v.number()),
        sendHourLocal: v.optional(v.number()),
        recurrencePolicy: v.optional(v.any()),
      })
    ),
    managementDelivery: v.optional(
      v.object({
        mode: v.union(
          v.literal('manual'),
          v.literal('one_time'),
          v.literal('recurring')
        ),
        referenceNow: v.number(),
        revision: v.number(),
        cursor: v.union(v.string(), v.null()),
        page: v.number(),
        targeted: v.number(),
        sent: v.number(),
        nextAttemptAt: v.number(),
        lastMatchedUserId: v.optional(v.id('users')),
      })
    ),
    preparedAudience: v.optional(
      v.object({
        count: v.optional(v.number()),
        sampleUserIds: v.optional(v.array(v.id('users'))),
        sourceSnapshotHash: v.optional(v.string()),
        lastPreparedAt: v.optional(v.number()),
      })
    ),
    source: v.optional(
      v.union(
        v.literal('manual'),
        v.literal('recommendation'),
        v.literal('migration'),
        v.literal('smart_manager')
      )
    ),
    sourceContext: v.optional(v.any()),
    smartManagerPreparedActionId: v.optional(
      v.id('smartManagerPreparedActions')
    ),
    smartManagerSelectedCopyId: v.optional(
      v.id('smartManagerPreparedActionCopies')
    ),
    smartManagerSelectedCopyRevision: v.optional(v.number()),
    smartManagerSelectedCopyContentHash: v.optional(v.string()),
    smartManagerApprovalKey: v.optional(v.string()),
    smartManagerCampaignRunId: v.optional(v.id('campaignRuns')),
    isActive: v.boolean(),
    archivedAt: v.optional(v.number()),
    adaptiveWinback: v.optional(
      v.object({
        fingerprint: v.string(),
        limit: v.number(),
        unitCostAgorot: v.number(),
        budgetAgorot: v.number(),
        productName: v.optional(v.string()),
        issued: v.number(),
        enabled: v.boolean(),
      })
    ),
    archivedByUserId: v.optional(v.id('users')),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_smartManagerPreparedActionId', ['smartManagerPreparedActionId'])
    .index('by_activationStatus', ['activationStatus'])
    .index('by_automationEnabled', ['automationEnabled'])
    .index('by_businessId_automationEnabled', [
      'businessId',
      'automationEnabled',
    ])
    .index('by_businessId_activationStatus', ['businessId', 'activationStatus'])
    .index('by_businessId_deliveryAttempt', [
      'businessId',
      'managementDelivery.nextAttemptAt',
    ])
    .index('by_managementDelivery_nextAttemptAt', [
      'managementDelivery.nextAttemptAt',
    ]),

  campaignRuns: defineTable({
    businessId: v.id('businesses'),
    campaignId: v.id('campaigns'),
    programId: v.optional(v.id('loyaltyPrograms')),
    campaignType: v.string(),
    family: v.optional(
      v.union(
        v.literal('lifecycle'),
        v.literal('promo'),
        v.literal('celebration'),
        v.literal('loyalty')
      )
    ),
    opportunityType: v.optional(
      v.union(
        v.literal('welcome'),
        v.literal('second_visit'),
        v.literal('winback'),
        v.literal('finish_card'),
        v.literal('vip_retention'),
        v.literal('birthday'),
        v.literal('join_anniversary'),
        v.literal('general_promo'),
        v.literal('time_based_promo'),
        v.literal('product_promo')
      )
    ),
    audienceSource: v.optional(
      v.union(v.literal('automatic'), v.literal('manual_override'))
    ),
    scheduleMode: v.optional(
      v.union(
        v.literal('send_now'),
        v.literal('one_time'),
        v.literal('recurring')
      )
    ),
    runReason: v.optional(v.string()),
    sentAt: v.optional(v.number()),
    targetedCount: v.number(),
    deliveredCount: v.number(),
    lastDeliveryAt: v.optional(v.number()),
    summaryReadyAt: v.optional(v.number()),
    summaryWindowEndsAt: v.optional(v.number()),
    managementMeasurement: v.optional(
      v.object({
        state: v.union(
          v.literal('pending'),
          v.literal('complete'),
          v.literal('unavailable')
        ),
        page: v.number(),
        cursor: v.optional(v.string()),
        contacted: v.number(),
        returned: v.number(),
        redemptions: v.number(),
      })
    ),
    returnedCustomers14d: v.optional(v.number()),
    rewardRedemptions14d: v.optional(v.number()),
    summaryStatus: v.union(
      v.literal('pending'),
      v.literal('ready'),
      v.literal('summarized')
    ),
    summaryGeneratedAt: v.optional(v.number()),
    executionKind: v.optional(v.literal('smart_manager_v1')),
    executionState: v.optional(
      v.union(
        v.literal('materializing'),
        v.literal('ready_for_delivery'),
        v.literal('delivering'),
        v.literal('delivery_completed'),
        v.literal('delivery_completed_with_failures'),
        v.literal('retryable_materialization'),
        v.literal('invalidated'),
        v.literal('failed')
      )
    ),
    preparedActionId: v.optional(v.id('smartManagerPreparedActions')),
    selectedCopyId: v.optional(v.id('smartManagerPreparedActionCopies')),
    selectedCopyRevision: v.optional(v.number()),
    selectedCopyContentHash: v.optional(v.string()),
    stableDecisionId: v.optional(v.id('smartManagerDecisions')),
    authorityMode: v.optional(smartManagerAuthorityModeValidator),
    authorityBindingHash: v.optional(v.string()),
    decisionHash: v.optional(v.string()),
    evidenceFingerprint: v.optional(v.string()),
    factHash: v.optional(v.string()),
    policyVersion: v.optional(v.string()),
    policyHash: v.optional(v.string()),
    comparisonHash: v.optional(v.string()),
    sourceGeneration: v.optional(v.number()),
    audienceDefinitionVersion: v.optional(
      v.literal('smart-manager-at-risk-v1')
    ),
    lifecycleSourceFingerprint: v.optional(v.string()),
    approvedAudienceObservedCount: v.optional(v.number()),
    recipientCeiling: v.optional(v.number()),
    recipientContactCooldownDays: v.optional(v.number()),
    channelStrategyVersion: v.optional(
      v.literal('push-with-in-app-fallback-v1')
    ),
    approvalKey: v.optional(v.string()),
    approvedByUserId: v.optional(v.id('users')),
    approvedAt: v.optional(v.number()),
    eligibilityReferenceAt: v.optional(v.number()),
    materializationGeneration: v.optional(v.number()),
    materializationCheckpoint: v.optional(v.number()),
    materializationPhase: v.optional(
      v.union(
        v.literal('scan_events'),
        v.literal('finalize_recipients'),
        v.literal('hash_recipients')
      )
    ),
    materializationCursor: v.optional(v.string()),
    materializedEligible: v.optional(v.number()),
    pushEligible: v.optional(v.number()),
    inAppFallbackEligible: v.optional(v.number()),
    notContactable: v.optional(v.number()),
    materializedExcluded: v.optional(v.number()),
    totalExecutionRecipients: v.optional(v.number()),
    recipientHashAccumulator: v.optional(v.string()),
    recipientHashCount: v.optional(v.number()),
    recipientHashPushCount: v.optional(v.number()),
    recipientHashInAppCount: v.optional(v.number()),
    recipientHashNotContactableCount: v.optional(v.number()),
    recipientSetHash: v.optional(v.string()),
    materializationFailureCode: v.optional(
      v.union(
        v.literal('SOURCE_LIMIT_EXCEEDED'),
        v.literal('RECIPIENT_LIMIT_EXCEEDED'),
        v.literal('RECIPIENT_BINDING_INVALID'),
        v.literal('MATERIALIZATION_INVARIANT_FAILED')
      )
    ),
    materializationInvalidationReason: v.optional(
      v.literal('RECIPIENT_ACCOUNT_DELETED')
    ),
    materializationInvalidatedAt: v.optional(v.number()),
    materializationFinalizedAt: v.optional(v.number()),
    deliveryGeneration: v.optional(v.number()),
    deliveryStartedAt: v.optional(v.number()),
    deliveryCompletedAt: v.optional(v.number()),
    deliveryFailureCode: v.optional(smartManagerDeliveryFailureCodeValidator),
    deliveryCounters: v.optional(smartManagerDeliveryCountersValidator),
    outcomeCounters: v.optional(
      v.object({
        awaitingReturnCount: v.number(),
        returnedAfterCampaignCount: v.number(),
        windowExpiredCount: v.number(),
        supersededCount: v.number(),
        notEligibleCount: v.number(),
      })
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_campaignId', ['campaignId'])
    .index('by_preparedActionId_approvalKey', [
      'preparedActionId',
      'approvalKey',
    ])
    .index('by_approvedByUserId', ['approvedByUserId'])
    .index('by_businessId_sentAt', ['businessId', 'sentAt'])
    .index('by_businessId_summaryStatus', ['businessId', 'summaryStatus'])
    .index('by_executionKind_executionState', [
      'executionKind',
      'executionState',
    ]),

  campaignRunRecipients: defineTable({
    businessId: v.id('businesses'),
    campaignId: v.id('campaigns'),
    campaignRunId: v.id('campaignRuns'),
    userId: v.id('users'),
    recipientKey: v.string(),
    firstStampAt: v.number(),
    lastStampAt: v.number(),
    positiveIntervalCount: v.number(),
    eligibilityVersion: v.literal('smart-manager-at-risk-recipient-v1'),
    primaryMembershipId: v.optional(v.id('memberships')),
    channel: v.optional(
      v.union(
        v.literal('push'),
        v.literal('in_app'),
        v.literal('not_contactable')
      )
    ),
    pushTokenId: v.optional(v.id('pushTokens')),
    eligibilityBindingHash: v.optional(v.string()),
    recipientBindingHash: v.optional(v.string()),
    executionState: v.union(
      v.literal('candidate'),
      v.literal('pending'),
      v.literal('dispatching'),
      v.literal('retryable'),
      v.literal('push_accepted'),
      v.literal('in_app_available'),
      v.literal('not_contactable'),
      v.literal('failed_terminal'),
      v.literal('invalidated')
    ),
    attemptCount: v.optional(v.number()),
    attemptId: v.optional(v.string()),
    leaseToken: v.optional(v.string()),
    leaseGeneration: v.optional(v.number()),
    leaseExpiresAt: v.optional(v.number()),
    nextAttemptAt: v.optional(v.number()),
    lastFailureCode: v.optional(smartManagerDeliveryFailureCodeValidator),
    provider: v.optional(v.literal('expo')),
    providerStatus: v.optional(
      v.union(
        v.literal('accepted'),
        v.literal('rejected'),
        v.literal('ambiguous')
      )
    ),
    providerTicketId: v.optional(v.string()),
    fallbackToInApp: v.optional(v.boolean()),
    fallbackReason: v.optional(smartManagerDeliveryFailureCodeValidator),
    terminalAt: v.optional(v.number()),
    materializedAt: v.optional(v.number()),
    eligibilityEvaluatedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_campaignRunId_recipientKey', ['campaignRunId', 'recipientKey'])
    .index('by_campaignRunId_recipientBindingHash', [
      'campaignRunId',
      'recipientBindingHash',
    ])
    .index('by_businessId', ['businessId'])
    .index('by_businessId_userId', ['businessId', 'userId'])
    .index('by_userId', ['userId'])
    .index('by_campaignRunId_executionState', [
      'campaignRunId',
      'executionState',
    ])
    .index('by_campaignRunId_nextAttemptAt', [
      'campaignRunId',
      'nextAttemptAt',
    ]),

  smartManagerRecipientOutcomes: defineTable({
    businessId: v.id('businesses'),
    campaignId: v.id('campaigns'),
    campaignRunId: v.id('campaignRuns'),
    campaignRunRecipientId: v.id('campaignRunRecipients'),
    userId: v.id('users'),
    recipientKey: v.string(),
    recipientBindingHash: v.string(),
    outcomeKind: v.literal('returned_after_campaign'),
    state: v.union(
      v.literal('awaiting_return'),
      v.literal('returned_after_campaign'),
      v.literal('superseded'),
      v.literal('window_expired'),
      v.literal('not_eligible')
    ),
    contactEvidenceKind: v.union(
      v.literal('push_accepted'),
      v.literal('in_app_available')
    ),
    contactEvidenceAt: v.number(),
    attributionTieBreaker: v.string(),
    outcomeWindowEndsAt: v.number(),
    qualifyingActivityAt: v.optional(v.number()),
    qualifyingEventId: v.optional(v.id('events')),
    attributionPolicyVersion: v.literal('smart-manager-last-touch-v1'),
    policyVersion: v.string(),
    policyHash: v.string(),
    recordedAt: v.optional(v.number()),
    supersededAt: v.optional(v.number()),
    supersededByOutcomeId: v.optional(v.id('smartManagerRecipientOutcomes')),
    terminalAt: v.optional(v.number()),
    purgeAfter: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_campaignRunRecipientId', ['campaignRunRecipientId'])
    .index('by_campaignRunId_state', ['campaignRunId', 'state'])
    .index('by_businessId', ['businessId'])
    .index('by_userId', ['userId'])
    .index('by_businessId_userId_state_contactEvidenceAt', [
      'businessId',
      'userId',
      'state',
      'contactEvidenceAt',
      'attributionTieBreaker',
    ])
    .index('by_state_outcomeWindowEndsAt', ['state', 'outcomeWindowEndsAt'])
    .index('by_qualifyingEventId', ['qualifyingEventId'])
    .index('by_supersededByOutcomeId', ['supersededByOutcomeId'])
    .index('by_purgeAfter', ['purgeAfter']),

  smartManagerOutcomeDirtyMarkers: defineTable({
    businessId: v.id('businesses'),
    userId: v.id('users'),
    earliestActivityAt: v.number(),
    latestActivityAt: v.number(),
    includeExpiredOutcomes: v.optional(v.boolean()),
    eventCursor: v.optional(v.string()),
    generation: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId_userId', ['businessId', 'userId'])
    .index('by_userId', ['userId'])
    .index('by_businessId', ['businessId'])
    .index('by_updatedAt', ['updatedAt']),

  smartManagerOutcomeReversalMarkers: defineTable({
    businessId: v.id('businesses'),
    userId: v.id('users'),
    originalEventId: v.id('events'),
    originalActivityAt: v.number(),
    reversalAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_originalEventId', ['originalEventId'])
    .index('by_userId', ['userId'])
    .index('by_businessId', ['businessId'])
    .index('by_createdAt', ['createdAt']),

  redemptionCelebrationReceipts: defineTable({
    ownerUserId: v.id('users'),
    businessId: v.id('businesses'),
    membershipId: v.optional(v.id('memberships')),
    canonicalRedemptionEventId: v.id('events'),
    referralRewardId: v.optional(v.id('referralRewards')),
    receiptToken: v.string(),
    variant: v.union(v.literal('standard'), v.literal('referral')),
    status: v.union(
      v.literal('available'),
      v.literal('claimed'),
      v.literal('presented'),
      v.literal('expired'),
      v.literal('revoked')
    ),
    businessName: v.string(),
    businessLogoUrl: v.optional(v.string()),
    programDisplayName: v.optional(v.string()),
    rewardDisplayName: v.string(),
    cardThemeId: v.optional(v.string()),
    confirmedAt: v.number(),
    autoPresentUntil: v.number(),
    expiresAt: v.number(),
    claimToken: v.optional(v.string()),
    claimExpiresAt: v.optional(v.number()),
    presentedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    revocationEventId: v.optional(v.id('events')),
    purgeAfter: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_receiptToken', ['receiptToken'])
    .index('by_canonicalRedemptionEventId', ['canonicalRedemptionEventId'])
    .index('by_ownerUserId', ['ownerUserId'])
    .index('by_businessId', ['businessId'])
    .index('by_ownerUserId_status_autoPresentUntil_confirmedAt', [
      'ownerUserId',
      'status',
      'autoPresentUntil',
      'confirmedAt',
    ])
    .index('by_ownerUserId_status_claimExpiresAt', [
      'ownerUserId',
      'status',
      'claimExpiresAt',
    ])
    .index('by_status_claimExpiresAt', ['status', 'claimExpiresAt'])
    .index('by_status_expiresAt', ['status', 'expiresAt'])
    .index('by_purgeAfter', ['purgeAfter']),

  subscriptions: defineTable({
    businessId: v.id('businesses'),
    plan: v.union(v.literal('starter'), v.literal('pro'), v.literal('premium')),
    status: v.union(
      v.literal('active'),
      v.literal('trialing'),
      v.literal('past_due'),
      v.literal('canceled'),
      v.literal('inactive')
    ),
    period: v.union(v.literal('monthly'), v.literal('yearly')),
    startAt: v.number(),
    endAt: v.optional(v.union(v.number(), v.null())),
    provider: v.union(
      v.literal('revenuecat'),
      v.literal('mock'),
      v.literal('manual')
    ),
    providerSubscriptionId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_provider_status', [
      'businessId',
      'provider',
      'status',
    ])
    .index('by_providerSubscriptionId', ['providerSubscriptionId']),

  revenueCatWebhookEvents: defineTable({
    eventId: v.string(),
    eventType: v.string(),
    appUserId: v.string(),
    businessId: v.optional(v.id('businesses')),
    productId: v.optional(v.string()),
    entitlementIds: v.optional(v.array(v.string())),
    status: v.union(
      v.literal('processed'),
      v.literal('ignored'),
      v.literal('ignored_stale'),
      v.literal('duplicate')
    ),
    providerEventAt: v.optional(v.number()),
    ignoredReason: v.optional(v.string()),
    receivedAt: v.number(),
    processedAt: v.optional(v.number()),
    rawEvent: v.any(),
    redactedAt: v.optional(v.number()),
    purgeAfter: v.optional(v.number()),
  })
    .index('by_eventId', ['eventId'])
    .index('by_businessId', ['businessId'])
    .index('by_providerEventAt', ['providerEventAt'])
    .index('by_purgeAfter', ['purgeAfter']),

  messageLog: defineTable({
    businessId: v.id('businesses'),
    campaignId: v.optional(v.id('campaigns')),
    campaignRunId: v.optional(v.id('campaignRuns')),
    campaignFamily: v.optional(
      v.union(
        v.literal('lifecycle'),
        v.literal('promo'),
        v.literal('celebration'),
        v.literal('loyalty')
      )
    ),
    opportunityType: v.optional(
      v.union(
        v.literal('welcome'),
        v.literal('second_visit'),
        v.literal('winback'),
        v.literal('finish_card'),
        v.literal('vip_retention'),
        v.literal('birthday'),
        v.literal('join_anniversary'),
        v.literal('general_promo'),
        v.literal('time_based_promo'),
        v.literal('product_promo')
      )
    ),
    toUserId: v.id('users'),
    channel: v.string(),
    notificationType: v.optional(v.string()),
    smartManagerSource: v.optional(v.literal('smart_manager_delivery_v1')),
    dedupeKey: v.optional(v.string()),
    status: v.string(),
    deliveryStatus: v.optional(v.string()),
    providerMessageId: v.optional(v.string()),
    inboxPayload: v.optional(v.any()),
    readAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_campaignId', ['campaignId'])
    .index('by_campaignRunId', ['campaignRunId'])
    .index('by_campaignRunId_toUserId_dedupeKey', [
      'campaignRunId',
      'toUserId',
      'dedupeKey',
    ])
    .index('by_campaignId_toUserId', ['campaignId', 'toUserId'])
    .index('by_campaignId_toUserId_createdAt', [
      'campaignId',
      'toUserId',
      'createdAt',
    ])
    .index('by_toUserId', ['toUserId'])
    .index('by_toUserId_createdAt', ['toUserId', 'createdAt'])
    .index('by_toUserId_dedupeKey', ['toUserId', 'dedupeKey'])
    .index('by_createdAt', ['createdAt']),

  aiBusinessSnapshots: defineTable({
    businessId: v.id('businesses'),
    scannedAt: v.number(),
    enoughData: v.boolean(),
    enoughDataReasons: v.array(v.string()),
    topBusinessState: v.optional(v.string()),
    primaryProgramId: v.optional(v.id('loyaltyPrograms')),
    stateHash: v.string(),
    snapshot: v.any(),
    createdAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt']),

  aiRecommendations: defineTable({
    businessId: v.id('businesses'),
    snapshotId: v.optional(v.id('aiBusinessSnapshots')),
    stateKey: v.string(),
    sectionTitle: v.optional(v.string()),
    layer: v.optional(
      v.union(
        v.literal('foundation'),
        v.literal('activation'),
        v.literal('optimization'),
        v.literal('performance')
      )
    ),
    statusTone: v.optional(
      v.union(
        v.literal('setup_needed'),
        v.literal('opportunity'),
        v.literal('stable'),
        v.literal('watch'),
        v.literal('wait')
      )
    ),
    signalQuality: v.optional(
      v.union(
        v.literal('setup_only'),
        v.literal('early_signal'),
        v.literal('directional_signal'),
        v.literal('performance_ready')
      )
    ),
    goal: v.union(
      v.literal('bring_back_customers'),
      v.literal('push_to_reward'),
      v.literal('general_engagement'),
      v.literal('campaign_summary'),
      v.literal('business_insight')
    ),
    source: v.union(v.literal('fixed'), v.literal('cache'), v.literal('ai')),
    action: v.union(
      v.literal('show_fixed'),
      v.literal('call_ai'),
      v.literal('defer'),
      v.literal('suppress')
    ),
    type: v.union(
      v.literal('campaign_message'),
      v.literal('business_insight'),
      v.literal('campaign_summary'),
      v.literal('recommendation_explanation')
    ),
    title: v.string(),
    message: v.string(),
    body: v.optional(v.string()),
    supportingText: v.optional(v.string()),
    evidenceTags: v.optional(v.array(v.string())),
    packageNote: v.optional(v.string()),
    showNoCtaReason: v.optional(v.boolean()),
    ctaType: v.union(
      v.literal('open_draft'),
      v.literal('view_insight'),
      v.literal('view_summary'),
      v.literal('view_reason'),
      v.literal('none')
    ),
    ctaLabel: v.string(),
    primaryCta: v.optional(
      v.object({
        kind: v.union(
          v.literal('open_cards'),
          v.literal('open_profile'),
          v.literal('open_campaign_draft'),
          v.literal('view_customers'),
          v.literal('view_analytics'),
          v.literal('view_subscription'),
          v.literal('none')
        ),
        label: v.string(),
        draftType: v.optional(
          v.union(
            v.literal('welcome'),
            v.literal('winback'),
            v.literal('promo')
          )
        ),
        customerFilter: v.optional(
          v.union(
            v.literal('near_reward'),
            v.literal('at_risk'),
            v.literal('new_customers')
          )
        ),
        routeTab: v.optional(v.string()),
        highlightTarget: v.optional(v.string()),
      })
    ),
    dedupeKey: v.string(),
    promptHash: v.optional(v.string()),
    cacheKey: v.optional(v.string()),
    relatedCampaignRunId: v.optional(v.id('campaignRuns')),
    guardrailReason: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.optional(v.number()),
    shownAt: v.optional(v.number()),
    consumedAt: v.optional(v.number()),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_businessId_dedupeKey', ['businessId', 'dedupeKey']),

  aiGenerationCache: defineTable({
    businessId: v.optional(v.id('businesses')),
    cacheKey: v.string(),
    promptHash: v.string(),
    goal: v.union(
      v.literal('bring_back_customers'),
      v.literal('push_to_reward'),
      v.literal('general_engagement'),
      v.literal('campaign_summary'),
      v.literal('business_insight'),
      v.literal('winback_copy')
    ),
    model: v.string(),
    responseJson: v.object({
      type: v.string(),
      title: v.string(),
      message: v.string(),
    }),
    inputSignature: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
    lastUsedAt: v.optional(v.number()),
  })
    .index('by_businessId', ['businessId'])
    .index('by_cacheKey', ['cacheKey'])
    .index('by_expiresAt', ['expiresAt']),

  aiUsageLedger: defineTable({
    businessId: v.id('businesses'),
    monthKey: v.string(),
    requestType: v.union(
      v.literal('campaign_message'),
      v.literal('business_insight'),
      v.literal('campaign_summary'),
      v.literal('recommendation_explanation'),
      v.literal('campaign_message_generation'),
      v.literal('campaign_message_rewrite'),
      v.literal('campaign_suggestion'),
      v.literal('insight_explanation'),
      v.literal('campaign_run_summary'),
      v.literal('smart_manager_copy_generation')
    ),
    model: v.string(),
    cacheHit: v.boolean(),
    status: v.union(v.literal('success'), v.literal('failed')),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    costEstimate: v.optional(v.number()),
    recommendationId: v.optional(v.id('aiRecommendations')),
    preparedActionId: v.optional(v.id('smartManagerPreparedActions')),
    createdAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_monthKey', ['businessId', 'monthKey'])
    .index('by_businessId_monthKey_status_cacheHit', [
      'businessId',
      'monthKey',
      'status',
      'cacheHit',
    ])
    .index('by_createdAt', ['createdAt']),

  pushTokens: defineTable({
    userId: v.id('users'),
    token: v.string(),
    platform: v.union(v.literal('ios'), v.literal('android')),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
    lastRegisteredAt: v.number(),
  })
    .index('by_userId', ['userId'])
    .index('by_token', ['token']),

  pushDeliveryOutbox: defineTable({
    businessId: v.id('businesses'),
    campaignId: v.optional(v.id('campaigns')),
    toUserId: v.id('users'),
    deliveryKey: v.optional(v.string()),
    title: v.string(),
    body: v.string(),
    status: v.union(
      v.literal('pending'),
      v.literal('sending'),
      v.literal('sent'),
      v.literal('failed'),
      v.literal('unknown'),
      v.literal('skipped')
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
    claimedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    outcome: v.optional(v.string()),
    webDeliveryStatus: v.optional(
      v.union(
        v.literal('pending'),
        v.literal('sending'),
        v.literal('sent'),
        v.literal('failed'),
        v.literal('unknown'),
        v.literal('skipped')
      )
    ),
    webClaimedAt: v.optional(v.number()),
  })
    .index('by_businessId', ['businessId'])
    .index('by_deliveryKey', ['deliveryKey'])
    .index('by_status_createdAt', ['status', 'createdAt'])
    .index('by_status_claimedAt', ['status', 'claimedAt'])
    .index('by_web_status_createdAt', ['webDeliveryStatus', 'createdAt'])
    .index('by_web_status_claimedAt', ['webDeliveryStatus', 'webClaimedAt'])
    .index('by_toUserId', ['toUserId']),

  pushDeliveryLog: defineTable({
    businessId: v.id('businesses'),
    campaignId: v.optional(v.id('campaigns')),
    toUserId: v.id('users'),
    token: v.optional(v.string()),
    status: v.string(),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_campaignId', ['campaignId'])
    .index('by_toUserId', ['toUserId'])
    .index('by_createdAt', ['createdAt']),

  supportRequests: defineTable({
    userId: v.id('users'),
    name: v.string(),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    message: v.string(),
    status: v.union(v.literal('new'), v.literal('handled')),
    closedAt: v.optional(v.number()),
    purgeAfter: v.optional(v.number()),
    legalHold: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_userId', ['userId'])
    .index('by_status', ['status'])
    .index('by_createdAt', ['createdAt'])
    .index('by_purgeAfter', ['purgeAfter']),

  accountDeletionRequests: defineTable({
    email: v.string(),
    status: v.union(
      v.literal('new'),
      v.literal('in_review'),
      v.literal('handled')
    ),
    source: v.literal('google_play_web'),
    requestReference: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    handledAt: v.optional(v.number()),
    purgeAfter: v.optional(v.number()),
  })
    .index('by_email', ['email'])
    .index('by_status_createdAt', ['status', 'createdAt'])
    .index('by_purgeAfter', ['purgeAfter']),

  apiClients: defineTable({
    businessId: v.id('businesses'),
    name: v.string(),
    isActive: v.boolean(),
    createdAt: v.number(),
  }).index('by_businessId', ['businessId']),

  apiKeys: defineTable({
    clientId: v.id('apiClients'),
    hashedKey: v.string(),
    scopes: v.array(v.string()),
    lastUsedAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index('by_clientId', ['clientId']),

  staffInvites: defineTable({
    businessId: v.id('businesses'),
    linkInvite: v.optional(v.boolean()),
    linkRequestedUserId: v.optional(v.id('users')),
    invitedEmail: v.string(),
    invitedUserId: v.optional(v.id('users')),
    invitedByUserId: v.id('users'),
    targetRole: v.optional(v.union(v.literal('manager'), v.literal('staff'))),
    inviteCode: v.string(),
    status: v.union(
      v.literal('pending'),
      v.literal('accepted'),
      v.literal('expired'),
      v.literal('cancelled')
    ),
    expiresAt: v.number(),
    createdAt: v.number(),
    cancelledAt: v.optional(v.number()),
    cancelledByUserId: v.optional(v.id('users')),
    acceptedAt: v.optional(v.number()),
    acceptedByUserId: v.optional(v.id('users')),
  })
    .index('by_inviteCode', ['inviteCode'])
    .index('by_businessId', ['businessId'])
    .index('by_invitedEmail', ['invitedEmail'])
    .index('by_invitedUserId', ['invitedUserId'])
    .index('by_invitedByUserId', ['invitedByUserId'])
    .index('by_status', ['status'])
    .index('by_businessId_invitedEmail_status', [
      'businessId',
      'invitedEmail',
      'status',
    ])
    .index('by_businessId_status', ['businessId', 'status']),

  staffEvents: defineTable({
    businessId: v.id('businesses'),
    actorUserId: v.optional(v.id('users')),
    targetUserId: v.optional(v.id('users')),
    targetInviteId: v.optional(v.id('staffInvites')),
    eventType: v.union(
      v.literal('invite_created'),
      v.literal('invite_cancelled'),
      v.literal('invite_accepted'),
      v.literal('invite_expired'),
      v.literal('role_changed'),
      v.literal('suspended'),
      v.literal('reactivated'),
      v.literal('removed'),
      v.literal('auto_disabled_by_plan'),
      v.literal('auto_invites_cancelled_by_plan'),
      v.literal('reinvited_after_removal')
    ),
    fromRole: v.optional(
      v.union(v.literal('owner'), v.literal('manager'), v.literal('staff'))
    ),
    toRole: v.optional(
      v.union(v.literal('owner'), v.literal('manager'), v.literal('staff'))
    ),
    fromStatus: v.optional(
      v.union(v.literal('active'), v.literal('suspended'), v.literal('removed'))
    ),
    toStatus: v.optional(
      v.union(v.literal('active'), v.literal('suspended'), v.literal('removed'))
    ),
    reasonCode: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_targetUserId', ['targetUserId'])
    .index('by_targetInviteId', ['targetInviteId']),

  businessBillingAccounts: defineTable({
    businessId: v.id('businesses'),
    ownerUserId: v.id('users'),
    providerAppUserId: v.string(),
    plan: v.optional(
      v.union(v.literal('starter'), v.literal('pro'), v.literal('premium'))
    ),
    lastPlan: v.optional(
      v.union(v.literal('starter'), v.literal('pro'), v.literal('premium'))
    ),
    trialSource: v.optional(v.literal('stampaix')),
    trialStartedAt: v.optional(v.number()),
    trialEndsAt: v.optional(v.number()),
    status: v.optional(
      v.union(
        v.literal('active'),
        v.literal('trialing'),
        v.literal('past_due'),
        v.literal('canceled'),
        v.literal('inactive')
      )
    ),
    billingPeriod: v.optional(
      v.union(v.literal('monthly'), v.literal('yearly'), v.null())
    ),
    provider: v.optional(
      v.union(
        v.literal('revenuecat'),
        v.literal('payplus'),
        v.literal('sumit'),
        v.literal('app_store'),
        v.literal('play_store'),
        v.literal('unknown')
      )
    ),
    providerProductId: v.optional(v.string()),
    providerSubscriptionIdentifier: v.optional(v.string()),
    subscriptionStartAt: v.optional(v.union(v.number(), v.null())),
    currentPeriodStartAt: v.optional(v.union(v.number(), v.null())),
    currentPeriodEndAt: v.optional(v.union(v.number(), v.null())),
    gracePeriodEndAt: v.optional(v.union(v.number(), v.null())),
    canceledAt: v.optional(v.union(v.number(), v.null())),
    entitlementRevokedAt: v.optional(v.union(v.number(), v.null())),
    revokeReason: v.optional(v.string()),
    providerEnvironment: v.optional(v.string()),
    lastProviderEventAt: v.optional(v.number()),
    lastProviderEventId: v.optional(v.string()),
    lastReconciledAt: v.optional(v.number()),
    lastReconciliationOk: v.optional(v.boolean()),
    lastReconciliationCode: v.optional(v.string()),
    hasProviderEvidence: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_providerAppUserId', ['providerAppUserId'])
    .index('by_ownerUserId', ['ownerUserId'])
    .index('by_provider_lastReconciledAt', ['provider', 'lastReconciledAt'])
    .index('by_status_gracePeriodEndAt', ['status', 'gracePeriodEndAt'])
    .index('by_trialSource_trialEndsAt', ['trialSource', 'trialEndsAt']),

  billingReminderEvents: defineTable({
    dedupeKey: v.string(),
    businessId: v.id('businesses'),
    ownerUserId: v.id('users'),
    gracePeriodEndAt: v.number(),
    stageDay: v.union(v.literal(0), v.literal(3), v.literal(6)),
    status: v.union(
      v.literal('pending'),
      v.literal('sent'),
      v.literal('failed')
    ),
    attemptCount: v.number(),
    nextAttemptAt: v.optional(v.number()),
    errorCode: v.optional(v.string()),
    claimedAt: v.number(),
    sentAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_dedupeKey', ['dedupeKey'])
    .index('by_businessId', ['businessId'])
    .index('by_status_nextAttemptAt', ['status', 'nextAttemptAt'])
    .index('by_createdAt', ['createdAt']),

  payplusCheckoutIntents: defineTable({
    checkoutId: v.string(),
    businessId: v.id('businesses'),
    ownerUserId: v.id('users'),
    plan: v.union(v.literal('starter'), v.literal('pro'), v.literal('premium')),
    billingPeriod: v.union(v.literal('monthly'), v.literal('yearly')),
    logicalProductId: v.string(),
    amount: v.number(),
    currency: v.literal('ILS'),
    status: v.union(
      v.literal('pending'),
      v.literal('hosted_checkout_created'),
      v.literal('verified'),
      v.literal('expired'),
      v.literal('rejected')
    ),
    pageRequestUid: v.optional(v.string()),
    recurringPaymentUid: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_checkoutId', ['checkoutId'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_pageRequestUid', ['pageRequestUid']),

  payplusProviderEvents: defineTable({
    externalEventId: v.string(),
    checkoutId: v.optional(v.string()),
    businessId: v.optional(v.id('businesses')),
    transactionUid: v.optional(v.string()),
    transactionType: v.string(),
    status: v.union(v.literal('processed'), v.literal('ignored')),
    ignoredReason: v.optional(v.string()),
    amount: v.optional(v.number()),
    currency: v.optional(v.literal('ILS')),
    recurringUid: v.optional(v.string()),
    providerEventAt: v.optional(v.number()),
    invoiceUuid: v.optional(v.string()),
    invoiceNumber: v.optional(v.string()),
    invoiceOriginalUrl: v.optional(v.string()),
    invoiceCopyUrl: v.optional(v.string()),
    receivedAt: v.number(),
    processedAt: v.optional(v.number()),
  })
    .index('by_externalEventId', ['externalEventId'])
    .index('by_businessId', ['businessId'])
    .index('by_transactionUid', ['transactionUid']),

  sumitCheckoutIntents: defineTable({
    checkoutId: v.string(),
    businessId: v.id('businesses'),
    ownerUserId: v.id('users'),
    plan: v.union(v.literal('starter'), v.literal('pro'), v.literal('premium')),
    billingPeriod: v.union(v.literal('monthly'), v.literal('yearly')),
    logicalProductId: v.string(),
    amount: v.number(),
    currency: v.literal('ILS'),
    status: v.union(
      v.literal('pending'),
      v.literal('hosted_checkout_created'),
      v.literal('verified'),
      v.literal('expired'),
      v.literal('rejected')
    ),
    sumitCustomerId: v.optional(v.string()),
    sumitRecurringId: v.optional(v.string()),
    sumitPaymentId: v.optional(v.string()),
    sumitDocumentId: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_checkoutId', ['checkoutId'])
    .index('by_businessId_createdAt', ['businessId', 'createdAt'])
    .index('by_sumitPaymentId', ['sumitPaymentId'])
    .index('by_sumitRecurringId', ['sumitRecurringId']),

  sumitProviderEvents: defineTable({
    externalEventId: v.string(),
    checkoutId: v.optional(v.string()),
    businessId: v.optional(v.id('businesses')),
    sumitPaymentId: v.optional(v.string()),
    sumitCustomerId: v.optional(v.string()),
    sumitRecurringId: v.optional(v.string()),
    sumitDocumentId: v.optional(v.string()),
    eventType: v.string(),
    status: v.union(v.literal('processed'), v.literal('ignored')),
    ignoredReason: v.optional(v.string()),
    amount: v.optional(v.number()),
    currency: v.optional(v.literal('ILS')),
    providerProductId: v.optional(v.string()),
    providerEventAt: v.optional(v.number()),
    canonicalPeriodStartAt: v.optional(v.number()),
    canonicalPeriodEndAt: v.optional(v.number()),
    documentNumber: v.optional(v.string()),
    documentType: v.optional(v.string()),
    documentUrl: v.optional(v.string()),
    receivedAt: v.number(),
    processedAt: v.optional(v.number()),
  })
    .index('by_externalEventId', ['externalEventId'])
    .index('by_businessId', ['businessId'])
    .index('by_sumitPaymentId', ['sumitPaymentId'])
    .index('by_sumitRecurringId', ['sumitRecurringId']),

  businessUsageCounters: defineTable({
    businessId: v.id('businesses'),
    nonArchivedCards: v.number(),
    activeUniqueCustomers: v.number(),
    teamSeats: v.number(),
    activeCampaigns: v.number(),
    activeRetentionActions: v.number(),
    aiMonthKey: v.string(),
    aiExecutionsThisMonth: v.number(),
    version: v.number(),
    updatedAt: v.number(),
  }).index('by_businessId', ['businessId']),

  businessPaidServicePeriods: defineTable({
    businessId: v.id('businesses'),
    billingPeriod: v.union(v.literal('monthly'), v.literal('yearly')),
    plan: v.union(v.literal('starter'), v.literal('pro'), v.literal('premium')),
    periodStartAt: v.number(),
    periodEndAt: v.optional(v.number()),
    isPaid: v.boolean(),
    isReferralReward: v.boolean(),
    isRefunded: v.boolean(),
    sourceEventId: v.optional(v.string()),
    idempotencyKey: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_businessId', ['businessId'])
    .index('by_businessId_idempotencyKey', ['businessId', 'idempotencyKey'])
    .index('by_sourceEventId', ['sourceEventId']),

  businessReferralCodes: defineTable({
    code: v.string(),
    referrerBusinessId: v.id('businesses'),
    createdByUserId: v.optional(v.id('users')),
    status: v.union(
      v.literal('active'),
      v.literal('revoked'),
      v.literal('rotated'),
      v.literal('disabled')
    ),
    rotatedFromCodeId: v.optional(v.id('businessReferralCodes')),
    createdAt: v.number(),
    updatedAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index('by_code', ['code'])
    .index('by_referrerBusinessId', ['referrerBusinessId'])
    .index('by_referrerBusinessId_status', ['referrerBusinessId', 'status']),

  businessReferralRelationships: defineTable({
    codeId: v.optional(v.id('businessReferralCodes')),
    legacyLinkId: v.optional(v.id('businessReferralLinks')),
    referrerBusinessId: v.id('businesses'),
    referredBusinessId: v.optional(v.id('businesses')),
    referredOwnerUserId: v.optional(v.id('users')),
    createdByUserId: v.optional(v.id('users')),
    status: v.union(
      v.literal('created'),
      v.literal('claimed'),
      v.literal('subscription_started'),
      v.literal('qualification_pending'),
      v.literal('qualified'),
      v.literal('reward_created'),
      v.literal('skipped'),
      v.literal('revoked')
    ),
    skipReason: v.optional(v.string()),
    claimedAt: v.optional(v.number()),
    subscriptionStartedAt: v.optional(v.number()),
    qualificationDueAt: v.optional(v.number()),
    qualifiedAt: v.optional(v.number()),
    paidMonthsConfirmed: v.number(),
    effectiveBillingPeriod: v.optional(
      v.union(v.literal('monthly'), v.literal('yearly'))
    ),
    firstPaidAt: v.optional(v.number()),
    anniversaryDueAt: v.optional(v.number()),
    anniversaryRewardedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_codeId', ['codeId'])
    .index('by_referredBusinessId', ['referredBusinessId'])
    .index('by_referrerBusinessId_status', ['referrerBusinessId', 'status'])
    .index('by_status_qualificationDueAt', ['status', 'qualificationDueAt'])
    .index('by_status_anniversaryDueAt', ['status', 'anniversaryDueAt'])
    .index('by_legacyLinkId', ['legacyLinkId']),

  businessReferralRewards: defineTable({
    relationshipId: v.id('businessReferralRelationships'),
    referrerBusinessId: v.id('businesses'),
    referredBusinessId: v.id('businesses'),
    beneficiaryBusinessId: v.id('businesses'),
    rewardType: v.union(
      v.literal('referrer_acquisition'),
      v.literal('referred_anniversary'),
      v.literal('legacy_credit'),
      v.literal('reconciliation_offset')
    ),
    rewardMonths: v.number(),
    reason: v.string(),
    status: v.union(
      v.literal('pending'),
      v.literal('earned'),
      v.literal('scheduled'),
      v.literal('redeemable'),
      v.literal('redeeming'),
      v.literal('redeemed'),
      v.literal('revoked'),
      v.literal('failed')
    ),
    earnedAt: v.optional(v.number()),
    eligibleAt: v.optional(v.number()),
    redeemedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    revokeReason: v.optional(v.string()),
    sourceProviderEventId: v.optional(v.string()),
    idempotencyKey: v.string(),
    providerRedemptionId: v.optional(v.string()),
    reconciliationOfRewardId: v.optional(v.id('businessReferralRewards')),
    migrationFlag: v.optional(
      v.union(v.literal('proven'), v.literal('needs_reconciliation'))
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_idempotencyKey', ['idempotencyKey'])
    .index('by_relationshipId', ['relationshipId'])
    .index('by_beneficiaryBusinessId_status', [
      'beneficiaryBusinessId',
      'status',
    ])
    .index('by_referrerBusinessId', ['referrerBusinessId'])
    .index('by_referredBusinessId', ['referredBusinessId'])
    .index('by_sourceProviderEventId', ['sourceProviderEventId'])
    .index('by_status_eligibleAt', ['status', 'eligibleAt']),

  businessReferralRewardRedemptions: defineTable({
    rewardId: v.id('businessReferralRewards'),
    beneficiaryBusinessId: v.id('businesses'),
    provider: v.union(
      v.literal('apple'),
      v.literal('google'),
      v.literal('revenuecat'),
      v.literal('unknown')
    ),
    monthsRequested: v.number(),
    monthsConfirmed: v.optional(v.number()),
    status: v.union(
      v.literal('prepared'),
      v.literal('submitted'),
      v.literal('confirmed'),
      v.literal('failed'),
      v.literal('cancelled')
    ),
    idempotencyKey: v.string(),
    providerRequestFingerprint: v.optional(v.string()),
    providerResult: v.optional(v.any()),
    newPeriodEndAt: v.optional(v.number()),
    failureCode: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_rewardId', ['rewardId'])
    .index('by_idempotencyKey', ['idempotencyKey'])
    .index('by_beneficiaryBusinessId', ['beneficiaryBusinessId']),

  billingMigrationAudits: defineTable({
    businessId: v.id('businesses'),
    ownerUserId: v.optional(v.id('users')),
    legacyPlan: v.optional(v.string()),
    legacyStatus: v.optional(v.string()),
    hasProviderEvidence: v.boolean(),
    hasSubscriptionRow: v.boolean(),
    targetAccessStatus: v.union(
      v.literal('active'),
      v.literal('inactive'),
      v.literal('needs_review')
    ),
    targetPlan: v.optional(v.string()),
    notes: v.optional(v.string()),
    createdAt: v.number(),
  }).index('by_businessId', ['businessId']),

  discoveryH3Readiness: defineTable({
    key: v.literal('business_discovery_h3_r5_v1'),
    generation: v.number(),
    status: v.union(
      v.literal('checking'),
      v.literal('failed'),
      v.literal('ready')
    ),
    cursor: v.optional(v.string()),
    scanned: v.number(),
    mismatched: v.number(),
    startedAt: v.number(),
    verifiedAt: v.optional(v.number()),
  }).index('by_key', ['key']),
});
