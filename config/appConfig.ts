import { type AppEnv, resolveAppEnv } from '@/config/appEnvironment';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '@/config/legalUrls';

declare const __DEV__: boolean;

export const FORCE_PROD_MODE = false;
export type { AppEnv };
export const APP_ENV: AppEnv = resolveAppEnv({
  expoPublicAppEnv: process.env.EXPO_PUBLIC_APP_ENV,
  forceProdMode: FORCE_PROD_MODE,
  isDevRuntime: typeof __DEV__ !== 'undefined' && __DEV__,
});
export const IS_DEV_MODE = APP_ENV === 'dev';

export type BusinessPlan = 'starter' | 'pro' | 'premium';
export type BillingPeriod = 'monthly' | 'yearly';

export const BILLING_PERIOD_LABELS: Record<BillingPeriod, string> = {
  monthly: 'חודשי',
  yearly: 'שנתי',
};

export const TERMS_URL = TERMS_OF_SERVICE_URL;
export const PRIVACY_URL = PRIVACY_POLICY_URL;
