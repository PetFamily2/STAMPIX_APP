import {
  getCanonicalSubscriptionPrice,
  isBillingPeriod,
  isBusinessPlan,
  LOGICAL_SUBSCRIPTION_PRODUCTS,
} from '../productionContract';
import { expectedSumitRecurringMonths } from './checkout';
import { resolveSumitConfig, type SumitConfig } from './config';

const PRODUCTION_ORIGIN = 'https://business.stampaix.com';
const PRODUCTION_HOSTED_PAYMENT_HOST = 'pay.sumit.co.il';

/**
 * Read-only configuration diagnostics. Passing local checks is not evidence
 * that the terminal, product settings, or provider idempotency were verified.
 * Don't return config values: provider credentials, IDs and URLs stay server-side.
 */
export function inspectSumitProductionReadiness(
  env: Record<string, string | undefined>
) {
  let config: SumitConfig | undefined;
  try {
    config = resolveSumitConfig(env);
  } catch {
    // Do not forward parser messages (or accreted provider/config errors).
  }

  const blockers: string[] = [];
  if (!config) {
    blockers.push('SUMIT_CONFIGURATION_INVALID');
  } else {
    if (config.environment !== 'production') {
      blockers.push('SUMIT_EXPECTED_PRODUCTION_ENVIRONMENT');
    }
    blockers.push(
      ...config.missingCheckout.filter((key) => key !== 'SUMIT_ENV')
    );
    if (config.webOrigin && config.webOrigin !== PRODUCTION_ORIGIN) {
      blockers.push('SUMIT_COMMERCIAL_RETURN_ORIGIN_MISMATCH');
    }
  }

  const paths = new Set<string>();
  const productIds = new Set<string>();
  const products = LOGICAL_SUBSCRIPTION_PRODUCTS.map((logicalProductId) => {
    const [plan, period] = logicalProductId.split('_');
    if (!isBusinessPlan(plan) || !isBillingPeriod(period)) {
      throw new Error('BILLING_CONTRACT_LOGICAL_PRODUCT_INVALID');
    }
    const configured = config?.products[logicalProductId];
    if (configured) {
      const url = new URL(configured.hostedUrl);
      if (
        url.hostname !== PRODUCTION_HOSTED_PAYMENT_HOST ||
        url.port ||
        url.search ||
        url.pathname.includes('%') ||
        url.pathname.includes('//') ||
        !url.pathname.replaceAll('/', '')
      ) {
        blockers.push(`SUMIT_PRODUCTION_PAGE_INVALID:${logicalProductId}`);
      }
      // Query overrides or a final slash must not conceal a reused page.
      const page = url.pathname.replace(/\/+$/, '').toLowerCase();
      if (paths.has(page)) {
        blockers.push(`SUMIT_DUPLICATE_HOSTED_PAGE:${logicalProductId}`);
      }
      paths.add(page);
      const productId = configured.productId.toLowerCase();
      if (productIds.has(productId)) {
        blockers.push(`SUMIT_DUPLICATE_PROVIDER_PRODUCT:${logicalProductId}`);
      }
      productIds.add(productId);
    }
    return {
      logicalProductId,
      ...getCanonicalSubscriptionPrice(plan, period),
      recurringMonths: expectedSumitRecurringMonths(period),
      configured: Boolean(configured),
    };
  });

  // Separate server-side attestations. Never return their values to the client.
  const settlementBlockers = [...blockers];
  if (
    env.CONVEX_CLOUD_URL !== 'https://aware-llama-850.convex.cloud' ||
    env.STAMPAIX_ENV !== 'production' ||
    (env.CONVEX_DEPLOYMENT !== undefined &&
      env.CONVEX_DEPLOYMENT !== 'prod:aware-llama-850')
  ) {
    settlementBlockers.push('SUMIT_DEPLOYMENT_MISMATCH');
  }
  const company = config?.companyId;
  if (!company || env.SUMIT_VERIFIED_COMPANY_ID !== company) {
    settlementBlockers.push('SUMIT_PROVIDER_REVIEW_REQUIRED');
  }
  if (!company || env.SUMIT_APPROVED_COMPANY_ID !== company) {
    settlementBlockers.push('SUMIT_OWNER_APPROVAL_REQUIRED');
  }
  if (env.SUMIT_SETTLEMENT_MODE !== 'enabled') {
    settlementBlockers.push('SUMIT_SETTLEMENT_DISABLED');
  }

  return {
    settlementGatePassed: settlementBlockers.length === 0,
    settlementBlockers,
    configurationReady: blockers.length === 0,
    blockers,
    products,
    // The production execution path stays closed, independently of diagnostics.
    liveCheckoutEnabled: false as const,
    adminAssistedLinkEnabled: false as const,
    providerVerificationRequired: true as const,
  };
}
