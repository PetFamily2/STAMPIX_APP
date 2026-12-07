import { SumitReturnSurface } from '@/components/business-web/SumitReturnSurface';
import { useUser } from '@/contexts/UserContext';
import { readPendingSumitCheckout } from '@/lib/billing/sumitWebReturn';
import { BUSINESS_ONBOARDING_ROUTES } from '@/lib/onboarding/businessOnboardingFlow';
import { isMarketingCheckout } from '@/lib/onboarding/marketingAcquisition';

export default function SumitCancelReturnScreen() {
  const { user } = useUser();
  return (
    <SumitReturnSurface
      state="canceled"
      onboardingHref={
        isMarketingCheckout(user?._id, readPendingSumitCheckout())
          ? BUSINESS_ONBOARDING_ROUTES.entry
          : undefined
      }
    />
  );
}
