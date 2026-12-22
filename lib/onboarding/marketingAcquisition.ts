import type {
  BillingPeriod,
  BusinessPlan,
} from '@/lib/billing/productionContract';

export type MarketingOffer = { plan: BusinessPlan; period: BillingPeriod };
export const MARKETING_ACTIVATION_ROUTE =
  '/(authenticated)/merchant/onboarding/marketing-activation';
type Intent = MarketingOffer & {
  userId: string | null;
  businessId: string | null;
  stage: 'offered' | 'started' | 'profile';
  checkoutId?: string;
  expiresAt: number;
};
const KEY = 'stampaix:marketing-acquisition:v1';
const LIFETIME = 7 * 24 * 60 * 60 * 1000;

export function parseMarketingOffer(
  params: Record<string, unknown>
): MarketingOffer | null {
  const { intent, plan, period } = params;
  if (
    intent !== 'business' ||
    (plan !== 'starter' && plan !== 'pro' && plan !== 'premium') ||
    (period !== 'monthly' && period !== 'yearly')
  )
    return null;
  return { plan, period };
}

function read(userId?: string): Intent | null {
  try {
    const stored = userId
      ? window.localStorage.getItem(`${KEY}:${userId}`)
      : window.sessionStorage.getItem(KEY);
    const raw = JSON.parse(stored ?? 'null');
    if (
      !raw ||
      !parseMarketingOffer({ ...raw, intent: 'business' }) ||
      !Number.isFinite(raw.expiresAt) ||
      raw.expiresAt <= Date.now() ||
      (raw.userId !== null && typeof raw.userId !== 'string') ||
      (raw.businessId !== null && typeof raw.businessId !== 'string') ||
      !['offered', 'started', 'profile'].includes(raw.stage)
    )
      return null;
    return raw;
  } catch {
    return null;
  }
}

function write(value: Intent | null): boolean {
  try {
    if (value) {
      const serialized = JSON.stringify(value);
      window.sessionStorage.setItem(KEY, serialized);
      if (value.userId && value.businessId) {
        try {
          window.localStorage.setItem(`${KEY}:${value.userId}`, serialized);
        } catch {
          // The same-tab flow remains resumable with session storage alone.
        }
      }
    } else window.sessionStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export function captureMarketingOffer(
  offer: MarketingOffer | null,
  userId: string | null
) {
  const current = read();
  if (!offer)
    return current &&
      current.stage !== 'offered' &&
      (userId === null || current.userId === userId)
      ? true
      : write(null);
  if (
    current &&
    userId &&
    current.userId === userId &&
    current.stage !== 'offered'
  )
    return true;
  return write({
    ...offer,
    userId,
    businessId: null,
    stage: 'offered',
    expiresAt: Date.now() + LIFETIME,
  });
}

export function reconcileMarketingAccount(userId: string) {
  const current = read();
  if (!current) return;
  if (current.userId === null) write({ ...current, userId });
  else if (current.userId !== userId) write(null);
}

export function startMarketingAcquisition(
  userId: string,
  eligibility: { hasBusiness: boolean; hasDraft: boolean }
) {
  const current = read();
  if (
    !current ||
    current.stage !== 'offered' ||
    (current.userId !== null && current.userId !== userId)
  )
    return false;
  if (eligibility.hasBusiness || eligibility.hasDraft) {
    write(null);
    return false;
  }
  return write({ ...current, userId, stage: 'started' });
}

export function getMarketingAcquisition(
  userId?: string | null,
  businessId?: string | null,
  flow?: string | string[]
) {
  const current = read() ?? (userId && businessId ? read(userId) : null);
  if (
    !userId ||
    current?.userId !== userId ||
    current.stage === 'offered' ||
    flow === 'additional' ||
    Array.isArray(flow) ||
    (businessId && current.businessId && businessId !== current.businessId)
  )
    return null;
  return current;
}

export function updateMarketingAcquisition(
  userId: string,
  patch: Partial<
    Pick<Intent, 'plan' | 'period' | 'businessId' | 'stage' | 'checkoutId'>
  >
) {
  const current = getMarketingAcquisition(userId, patch.businessId);
  return current ? write({ ...current, ...patch }) : false;
}

export function isMarketingCheckout(
  userId: string | undefined,
  checkoutId: string | null
) {
  const intent =
    getMarketingAcquisition(userId) ?? (userId ? read(userId) : null);
  return Boolean(
    checkoutId &&
      intent?.businessId &&
      intent.userId === userId &&
      intent.checkoutId === checkoutId
  );
}

export function resolveMarketingActivation(
  businessId: string,
  identity:
    | { businessId: string; hasCurrentPaidAccess: boolean }
    | null
    | undefined
) {
  if (identity === undefined) return 'loading';
  if (identity?.businessId !== businessId) return 'unavailable';
  return identity.hasCurrentPaidAccess === true ? 'card' : 'checkout';
}

export function clearMarketingAcquisition(userId: string, businessId?: string) {
  const current = getMarketingAcquisition(userId, businessId);
  if (!current) return;
  write(null);
  // A different tab may have started another checkout since this tab opened.
  const shared = read(userId);
  if (
    current.businessId &&
    shared?.userId === userId &&
    shared.businessId === current.businessId &&
    shared.checkoutId === current.checkoutId
  ) {
    try {
      window.localStorage.removeItem(`${KEY}:${userId}`);
    } catch {
      // Storage can be unavailable after signing out.
    }
  }
}
