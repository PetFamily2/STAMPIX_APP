/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as __tests___helpers_businessBillingFixtures from "../__tests__/helpers/businessBillingFixtures.js";
import type * as __tests___helpers_scannerFixtures from "../__tests__/helpers/scannerFixtures.js";
import type * as accountDeletionRequests from "../accountDeletionRequests.js";
import type * as adminWeb from "../adminWeb.js";
import type * as aiRecommendations from "../aiRecommendations.js";
import type * as analytics from "../analytics.js";
import type * as auth from "../auth.js";
import type * as business from "../business.js";
import type * as businessBilling from "../businessBilling.js";
import type * as businessDeletion from "../businessDeletion.js";
import type * as businessReferralEngine from "../businessReferralEngine.js";
import type * as campaigns from "../campaigns.js";
import type * as crons from "../crons.js";
import type * as customerCards from "../customerCards.js";
import type * as customerLifecycle from "../customerLifecycle.js";
import type * as dashboard from "../dashboard.js";
import type * as dataRetention from "../dataRetention.js";
import type * as debug from "../debug.js";
import type * as discoveryWeb from "../discoveryWeb.js";
import type * as entitlements from "../entitlements.js";
import type * as events from "../events.js";
import type * as generalFreeTrial from "../generalFreeTrial.js";
import type * as googlePlaces from "../googlePlaces.js";
import type * as googlePlacesRateLimits from "../googlePlacesRateLimits.js";
import type * as guards from "../guards.js";
import type * as http from "../http.js";
import type * as lib_adaptiveWinback from "../lib/adaptiveWinback.js";
import type * as lib_aiJsonGeneration from "../lib/aiJsonGeneration.js";
import type * as lib_billing_accounts from "../lib/billing/accounts.js";
import type * as lib_billing_applyVerifiedBillingEvent from "../lib/billing/applyVerifiedBillingEvent.js";
import type * as lib_billing_canonicalEvent from "../lib/billing/canonicalEvent.js";
import type * as lib_billing_deletionSafety from "../lib/billing/deletionSafety.js";
import type * as lib_billing_identity from "../lib/billing/identity.js";
import type * as lib_billing_lifecycle from "../lib/billing/lifecycle.js";
import type * as lib_billing_payplus_callbackHttp from "../lib/billing/payplus/callbackHttp.js";
import type * as lib_billing_payplus_checkout from "../lib/billing/payplus/checkout.js";
import type * as lib_billing_payplus_config from "../lib/billing/payplus/config.js";
import type * as lib_billing_payplus_mapToCanonical from "../lib/billing/payplus/mapToCanonical.js";
import type * as lib_billing_payplus_providerClient from "../lib/billing/payplus/providerClient.js";
import type * as lib_billing_payplus_verify from "../lib/billing/payplus/verify.js";
import type * as lib_billing_productMap from "../lib/billing/productMap.js";
import type * as lib_billing_productionContract from "../lib/billing/productionContract.js";
import type * as lib_billing_sumit_checkout from "../lib/billing/sumit/checkout.js";
import type * as lib_billing_sumit_config from "../lib/billing/sumit/config.js";
import type * as lib_billing_sumit_mapToCanonical from "../lib/billing/sumit/mapToCanonical.js";
import type * as lib_billing_sumit_providerClient from "../lib/billing/sumit/providerClient.js";
import type * as lib_billing_sumit_reminders from "../lib/billing/sumit/reminders.js";
import type * as lib_billing_sumit_verify from "../lib/billing/sumit/verify.js";
import type * as lib_billing_usageCounters from "../lib/billing/usageCounters.js";
import type * as lib_billing_webActivation from "../lib/billing/webActivation.js";
import type * as lib_campaignContactPolicy from "../lib/campaignContactPolicy.js";
import type * as lib_campaignObservedReturns from "../lib/campaignObservedReturns.js";
import type * as lib_campaignRuns from "../lib/campaignRuns.js";
import type * as lib_campaignState from "../lib/campaignState.js";
import type * as lib_campaignStrategyReview from "../lib/campaignStrategyReview.js";
import type * as lib_customerIntelligence from "../lib/customerIntelligence.js";
import type * as lib_discoveryGeo from "../lib/discoveryGeo.js";
import type * as lib_discoveryWeb from "../lib/discoveryWeb.js";
import type * as lib_editConflicts from "../lib/editConflicts.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_ids from "../lib/ids.js";
import type * as lib_recommendationCampaignCoverage from "../lib/recommendationCampaignCoverage.js";
import type * as lib_recommendationCatalog from "../lib/recommendationCatalog.js";
import type * as lib_recommendationGuideCompletion from "../lib/recommendationGuideCompletion.js";
import type * as lib_recommendationUtils from "../lib/recommendationUtils.js";
import type * as lib_redemptionReceipts from "../lib/redemptionReceipts.js";
import type * as lib_referrals_billingHook from "../lib/referrals/billingHook.js";
import type * as lib_referrals_copy from "../lib/referrals/copy.js";
import type * as lib_referrals_qualification from "../lib/referrals/qualification.js";
import type * as lib_referrals_redemptionProvider from "../lib/referrals/redemptionProvider.js";
import type * as lib_runRegisteredHandler from "../lib/runRegisteredHandler.js";
import type * as lib_secureRandom from "../lib/secureRandom.js";
import type * as lib_signInEmail from "../lib/signInEmail.js";
import type * as lib_smartManagerAuthority from "../lib/smartManagerAuthority.js";
import type * as lib_smartManagerDelivery from "../lib/smartManagerDelivery.js";
import type * as lib_smartManagerDirty from "../lib/smartManagerDirty.js";
import type * as lib_smartManagerExecution from "../lib/smartManagerExecution.js";
import type * as lib_smartManagerOutcomes from "../lib/smartManagerOutcomes.js";
import type * as lib_smartManagerPolicy from "../lib/smartManagerPolicy.js";
import type * as lib_smartManagerPreparedActions from "../lib/smartManagerPreparedActions.js";
import type * as lib_smartManagerSourceLimits from "../lib/smartManagerSourceLimits.js";
import type * as lib_smartManagerValidators from "../lib/smartManagerValidators.js";
import type * as lib_staffPermissions from "../lib/staffPermissions.js";
import type * as lib_systemTeamPolicy from "../lib/systemTeamPolicy.js";
import type * as lib_systemTeamPrivacy from "../lib/systemTeamPrivacy.js";
import type * as lib_verifiedActivityRestore from "../lib/verifiedActivityRestore.js";
import type * as lib_verifiedEmailAccountLink from "../lib/verifiedEmailAccountLink.js";
import type * as lib_webAuthConfiguration from "../lib/webAuthConfiguration.js";
import type * as loyaltyPrograms from "../loyaltyPrograms.js";
import type * as managementCampaignMeasurement from "../managementCampaignMeasurement.js";
import type * as manualQa from "../manualQa.js";
import type * as memberships from "../memberships.js";
import type * as migrations_auditLegacyBilling from "../migrations/auditLegacyBilling.js";
import type * as migrations_auditManualSegmentDependencies from "../migrations/auditManualSegmentDependencies.js";
import type * as migrations_backfillBusinessBillingAccounts from "../migrations/backfillBusinessBillingAccounts.js";
import type * as migrations_backfillBusinessDiscoveryH3Cells from "../migrations/backfillBusinessDiscoveryH3Cells.js";
import type * as migrations_backfillBusinessPublicIds from "../migrations/backfillBusinessPublicIds.js";
import type * as migrations_backfillBusinessSubscriptions from "../migrations/backfillBusinessSubscriptions.js";
import type * as migrations_backfillComplianceEvidence from "../migrations/backfillComplianceEvidence.js";
import type * as migrations_backfillLoyaltyProgramLifecycle from "../migrations/backfillLoyaltyProgramLifecycle.js";
import type * as migrations_backfillPermanentDeletionReferences from "../migrations/backfillPermanentDeletionReferences.js";
import type * as migrations_backfillUserSubscriptionPlans from "../migrations/backfillUserSubscriptionPlans.js";
import type * as migrations_cutoverLegacyRetentionActions from "../migrations/cutoverLegacyRetentionActions.js";
import type * as migrations_migrateLegacySegmentCustomerStatus from "../migrations/migrateLegacySegmentCustomerStatus.js";
import type * as migrations_migrateRetentionActionLimitModel from "../migrations/migrateRetentionActionLimitModel.js";
import type * as migrations_migrateToOnboardingFlags from "../migrations/migrateToOnboardingFlags.js";
import type * as migrations_postCutoverValidation from "../migrations/postCutoverValidation.js";
import type * as migrations_removeManualSegments from "../migrations/removeManualSegments.js";
import type * as migrations_restoreVerifiedActivity from "../migrations/restoreVerifiedActivity.js";
import type * as onboarding from "../onboarding.js";
import type * as otp from "../otp.js";
import type * as payplusBilling from "../payplusBilling.js";
import type * as providerCredentials from "../providerCredentials.js";
import type * as pushNotifications from "../pushNotifications.js";
import type * as recommendations from "../recommendations.js";
import type * as redemptionReceipts from "../redemptionReceipts.js";
import type * as referrals from "../referrals.js";
import type * as retention from "../retention.js";
import type * as scanTokens from "../scanTokens.js";
import type * as scanner from "../scanner.js";
import type * as scannerCommands from "../scannerCommands.js";
import type * as seed from "../seed.js";
import type * as smartManager from "../smartManager.js";
import type * as smartManagerActions from "../smartManagerActions.js";
import type * as smartManagerDelivery from "../smartManagerDelivery.js";
import type * as smartManagerExecution from "../smartManagerExecution.js";
import type * as smartManagerMigration from "../smartManagerMigration.js";
import type * as smartManagerOutcomes from "../smartManagerOutcomes.js";
import type * as smartManagerRateLimits from "../smartManagerRateLimits.js";
import type * as sumitBilling from "../sumitBilling.js";
import type * as support from "../support.js";
import type * as systemTeam from "../systemTeam.js";
import type * as users from "../users.js";
import type * as webAuth from "../webAuth.js";
import type * as webInbox from "../webInbox.js";
import type * as webPush from "../webPush.js";
import type * as webPushDelivery from "../webPushDelivery.js";
import type * as webScanner from "../webScanner.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "__tests__/helpers/businessBillingFixtures": typeof __tests___helpers_businessBillingFixtures;
  "__tests__/helpers/scannerFixtures": typeof __tests___helpers_scannerFixtures;
  accountDeletionRequests: typeof accountDeletionRequests;
  adminWeb: typeof adminWeb;
  aiRecommendations: typeof aiRecommendations;
  analytics: typeof analytics;
  auth: typeof auth;
  business: typeof business;
  businessBilling: typeof businessBilling;
  businessDeletion: typeof businessDeletion;
  businessReferralEngine: typeof businessReferralEngine;
  campaigns: typeof campaigns;
  crons: typeof crons;
  customerCards: typeof customerCards;
  customerLifecycle: typeof customerLifecycle;
  dashboard: typeof dashboard;
  dataRetention: typeof dataRetention;
  debug: typeof debug;
  discoveryWeb: typeof discoveryWeb;
  entitlements: typeof entitlements;
  events: typeof events;
  generalFreeTrial: typeof generalFreeTrial;
  googlePlaces: typeof googlePlaces;
  googlePlacesRateLimits: typeof googlePlacesRateLimits;
  guards: typeof guards;
  http: typeof http;
  "lib/adaptiveWinback": typeof lib_adaptiveWinback;
  "lib/aiJsonGeneration": typeof lib_aiJsonGeneration;
  "lib/billing/accounts": typeof lib_billing_accounts;
  "lib/billing/applyVerifiedBillingEvent": typeof lib_billing_applyVerifiedBillingEvent;
  "lib/billing/canonicalEvent": typeof lib_billing_canonicalEvent;
  "lib/billing/deletionSafety": typeof lib_billing_deletionSafety;
  "lib/billing/identity": typeof lib_billing_identity;
  "lib/billing/lifecycle": typeof lib_billing_lifecycle;
  "lib/billing/payplus/callbackHttp": typeof lib_billing_payplus_callbackHttp;
  "lib/billing/payplus/checkout": typeof lib_billing_payplus_checkout;
  "lib/billing/payplus/config": typeof lib_billing_payplus_config;
  "lib/billing/payplus/mapToCanonical": typeof lib_billing_payplus_mapToCanonical;
  "lib/billing/payplus/providerClient": typeof lib_billing_payplus_providerClient;
  "lib/billing/payplus/verify": typeof lib_billing_payplus_verify;
  "lib/billing/productMap": typeof lib_billing_productMap;
  "lib/billing/productionContract": typeof lib_billing_productionContract;
  "lib/billing/sumit/checkout": typeof lib_billing_sumit_checkout;
  "lib/billing/sumit/config": typeof lib_billing_sumit_config;
  "lib/billing/sumit/mapToCanonical": typeof lib_billing_sumit_mapToCanonical;
  "lib/billing/sumit/providerClient": typeof lib_billing_sumit_providerClient;
  "lib/billing/sumit/reminders": typeof lib_billing_sumit_reminders;
  "lib/billing/sumit/verify": typeof lib_billing_sumit_verify;
  "lib/billing/usageCounters": typeof lib_billing_usageCounters;
  "lib/billing/webActivation": typeof lib_billing_webActivation;
  "lib/campaignContactPolicy": typeof lib_campaignContactPolicy;
  "lib/campaignObservedReturns": typeof lib_campaignObservedReturns;
  "lib/campaignRuns": typeof lib_campaignRuns;
  "lib/campaignState": typeof lib_campaignState;
  "lib/campaignStrategyReview": typeof lib_campaignStrategyReview;
  "lib/customerIntelligence": typeof lib_customerIntelligence;
  "lib/discoveryGeo": typeof lib_discoveryGeo;
  "lib/discoveryWeb": typeof lib_discoveryWeb;
  "lib/editConflicts": typeof lib_editConflicts;
  "lib/email": typeof lib_email;
  "lib/ids": typeof lib_ids;
  "lib/recommendationCampaignCoverage": typeof lib_recommendationCampaignCoverage;
  "lib/recommendationCatalog": typeof lib_recommendationCatalog;
  "lib/recommendationGuideCompletion": typeof lib_recommendationGuideCompletion;
  "lib/recommendationUtils": typeof lib_recommendationUtils;
  "lib/redemptionReceipts": typeof lib_redemptionReceipts;
  "lib/referrals/billingHook": typeof lib_referrals_billingHook;
  "lib/referrals/copy": typeof lib_referrals_copy;
  "lib/referrals/qualification": typeof lib_referrals_qualification;
  "lib/referrals/redemptionProvider": typeof lib_referrals_redemptionProvider;
  "lib/runRegisteredHandler": typeof lib_runRegisteredHandler;
  "lib/secureRandom": typeof lib_secureRandom;
  "lib/signInEmail": typeof lib_signInEmail;
  "lib/smartManagerAuthority": typeof lib_smartManagerAuthority;
  "lib/smartManagerDelivery": typeof lib_smartManagerDelivery;
  "lib/smartManagerDirty": typeof lib_smartManagerDirty;
  "lib/smartManagerExecution": typeof lib_smartManagerExecution;
  "lib/smartManagerOutcomes": typeof lib_smartManagerOutcomes;
  "lib/smartManagerPolicy": typeof lib_smartManagerPolicy;
  "lib/smartManagerPreparedActions": typeof lib_smartManagerPreparedActions;
  "lib/smartManagerSourceLimits": typeof lib_smartManagerSourceLimits;
  "lib/smartManagerValidators": typeof lib_smartManagerValidators;
  "lib/staffPermissions": typeof lib_staffPermissions;
  "lib/systemTeamPolicy": typeof lib_systemTeamPolicy;
  "lib/systemTeamPrivacy": typeof lib_systemTeamPrivacy;
  "lib/verifiedActivityRestore": typeof lib_verifiedActivityRestore;
  "lib/verifiedEmailAccountLink": typeof lib_verifiedEmailAccountLink;
  "lib/webAuthConfiguration": typeof lib_webAuthConfiguration;
  loyaltyPrograms: typeof loyaltyPrograms;
  managementCampaignMeasurement: typeof managementCampaignMeasurement;
  manualQa: typeof manualQa;
  memberships: typeof memberships;
  "migrations/auditLegacyBilling": typeof migrations_auditLegacyBilling;
  "migrations/auditManualSegmentDependencies": typeof migrations_auditManualSegmentDependencies;
  "migrations/backfillBusinessBillingAccounts": typeof migrations_backfillBusinessBillingAccounts;
  "migrations/backfillBusinessDiscoveryH3Cells": typeof migrations_backfillBusinessDiscoveryH3Cells;
  "migrations/backfillBusinessPublicIds": typeof migrations_backfillBusinessPublicIds;
  "migrations/backfillBusinessSubscriptions": typeof migrations_backfillBusinessSubscriptions;
  "migrations/backfillComplianceEvidence": typeof migrations_backfillComplianceEvidence;
  "migrations/backfillLoyaltyProgramLifecycle": typeof migrations_backfillLoyaltyProgramLifecycle;
  "migrations/backfillPermanentDeletionReferences": typeof migrations_backfillPermanentDeletionReferences;
  "migrations/backfillUserSubscriptionPlans": typeof migrations_backfillUserSubscriptionPlans;
  "migrations/cutoverLegacyRetentionActions": typeof migrations_cutoverLegacyRetentionActions;
  "migrations/migrateLegacySegmentCustomerStatus": typeof migrations_migrateLegacySegmentCustomerStatus;
  "migrations/migrateRetentionActionLimitModel": typeof migrations_migrateRetentionActionLimitModel;
  "migrations/migrateToOnboardingFlags": typeof migrations_migrateToOnboardingFlags;
  "migrations/postCutoverValidation": typeof migrations_postCutoverValidation;
  "migrations/removeManualSegments": typeof migrations_removeManualSegments;
  "migrations/restoreVerifiedActivity": typeof migrations_restoreVerifiedActivity;
  onboarding: typeof onboarding;
  otp: typeof otp;
  payplusBilling: typeof payplusBilling;
  providerCredentials: typeof providerCredentials;
  pushNotifications: typeof pushNotifications;
  recommendations: typeof recommendations;
  redemptionReceipts: typeof redemptionReceipts;
  referrals: typeof referrals;
  retention: typeof retention;
  scanTokens: typeof scanTokens;
  scanner: typeof scanner;
  scannerCommands: typeof scannerCommands;
  seed: typeof seed;
  smartManager: typeof smartManager;
  smartManagerActions: typeof smartManagerActions;
  smartManagerDelivery: typeof smartManagerDelivery;
  smartManagerExecution: typeof smartManagerExecution;
  smartManagerMigration: typeof smartManagerMigration;
  smartManagerOutcomes: typeof smartManagerOutcomes;
  smartManagerRateLimits: typeof smartManagerRateLimits;
  sumitBilling: typeof sumitBilling;
  support: typeof support;
  systemTeam: typeof systemTeam;
  users: typeof users;
  webAuth: typeof webAuth;
  webInbox: typeof webInbox;
  webPush: typeof webPush;
  webPushDelivery: typeof webPushDelivery;
  webScanner: typeof webScanner;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: {
    lib: {
      checkRateLimit: FunctionReference<
        "query",
        "internal",
        {
          config:
            | {
                capacity?: number;
                kind: "token bucket";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: null;
              }
            | {
                capacity?: number;
                kind: "fixed window";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: number;
              };
          count?: number;
          key?: string;
          name: string;
          reserve?: boolean;
          throws?: boolean;
        },
        { ok: true; retryAfter?: number } | { ok: false; retryAfter: number }
      >;
      clearAll: FunctionReference<
        "mutation",
        "internal",
        { before?: number },
        null
      >;
      getServerTime: FunctionReference<"mutation", "internal", {}, number>;
      getValue: FunctionReference<
        "query",
        "internal",
        {
          config:
            | {
                capacity?: number;
                kind: "token bucket";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: null;
              }
            | {
                capacity?: number;
                kind: "fixed window";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: number;
              };
          key?: string;
          name: string;
          sampleShards?: number;
        },
        {
          config:
            | {
                capacity?: number;
                kind: "token bucket";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: null;
              }
            | {
                capacity?: number;
                kind: "fixed window";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: number;
              };
          shard: number;
          ts: number;
          value: number;
        }
      >;
      rateLimit: FunctionReference<
        "mutation",
        "internal",
        {
          config:
            | {
                capacity?: number;
                kind: "token bucket";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: null;
              }
            | {
                capacity?: number;
                kind: "fixed window";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: number;
              };
          count?: number;
          key?: string;
          name: string;
          reserve?: boolean;
          throws?: boolean;
        },
        { ok: true; retryAfter?: number } | { ok: false; retryAfter: number }
      >;
      resetRateLimit: FunctionReference<
        "mutation",
        "internal",
        { key?: string; name: string },
        null
      >;
    };
    time: {
      getServerTime: FunctionReference<"mutation", "internal", {}, number>;
    };
  };
};
