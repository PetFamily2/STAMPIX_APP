import { useQuery } from 'convex/react';
import { Redirect } from 'expo-router';
import { ScrollView } from 'react-native';
import { BusinessWebBilling } from '@/components/business-web/BusinessWebBilling';
import { FullScreenLoading } from '@/components/FullScreenLoading';
import { useOnboarding } from '@/contexts/OnboardingContext';
import { useUser } from '@/contexts/UserContext';
import { api } from '@/convex/_generated/api';
import { BUSINESS_ONBOARDING_ROUTES as ROUTES } from '@/lib/onboarding/businessOnboardingFlow';
import {
  getMarketingAcquisition,
  resolveMarketingActivation,
  updateMarketingAcquisition,
} from '@/lib/onboarding/marketingAcquisition';

export default function MarketingActivationScreen() {
  const { user } = useUser();
  const { businessId, businessDraft, programId } = useOnboarding();
  const intent = getMarketingAcquisition(user?._id, businessId);
  const scoped = intent && businessId && intent.businessId === businessId;
  const identity = useQuery(
    api.businessBilling.getBusinessBillingIdentity,
    scoped && businessId ? { businessId } : 'skip'
  );
  if (!user || !scoped || !businessId) return <Redirect href={ROUTES.entry} />;
  const step = resolveMarketingActivation(businessId, identity);
  if (step === 'loading') return <FullScreenLoading />;
  if (step === 'card')
    return (
      <Redirect href={programId ? ROUTES.previewCard : ROUTES.createProgram} />
    );
  if (step === 'unavailable') return <Redirect href={ROUTES.businessBasics} />;
  return (
    <ScrollView>
      <BusinessWebBilling
        key={businessId}
        businessIdOverride={businessId}
        businessNameOverride={businessDraft.name}
        mode="onboarding"
        initialOffer={intent}
        onOfferChange={(offer) => {
          updateMarketingAcquisition(user._id, { ...offer, businessId });
        }}
        onCheckoutStarted={(checkoutId) => {
          updateMarketingAcquisition(user._id, { checkoutId, businessId });
        }}
      />
    </ScrollView>
  );
}
