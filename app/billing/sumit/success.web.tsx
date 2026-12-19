import { useAction, useConvexAuth } from 'convex/react';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import {
  type SumitReturnState,
  SumitReturnSurface,
} from '@/components/business-web/SumitReturnSurface';
import { FullScreenLoading } from '@/components/FullScreenLoading';
import { useUser } from '@/contexts/UserContext';
import { api } from '@/convex/_generated/api';
import {
  forgetPendingSumitCheckout,
  isVerifiedActiveSumitResult,
  readPendingSumitCheckout,
  readSumitVerificationIdentifiers,
} from '@/lib/billing/sumitWebReturn';
import { BUSINESS_ONBOARDING_ROUTES } from '@/lib/onboarding/businessOnboardingFlow';
import { isMarketingCheckout } from '@/lib/onboarding/marketingAcquisition';

export default function SumitSuccessReturnScreen() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { user } = useUser();
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  const verifyPayment = useAction(api.sumitBilling.verifySUMITCheckoutPayment);
  const attemptedRef = useRef(false);
  const pendingCheckoutRef = useRef(readPendingSumitCheckout());
  const [state, setState] = useState<SumitReturnState>('verifying');

  const identifiers = readSumitVerificationIdentifiers(params);
  const checkoutId = identifiers?.checkoutId ?? pendingCheckoutRef.current;
  const paymentId = identifiers?.paymentId ?? null;

  useEffect(() => {
    if (!isAuthenticated || attemptedRef.current) {
      return;
    }
    attemptedRef.current = true;
    if (!checkoutId) {
      setState('awaiting_verification');
      return;
    }
    void verifyPayment({
      checkoutId,
      ...(paymentId ? { paymentId } : {}),
    })
      .then((result) => {
        if (isVerifiedActiveSumitResult(result)) {
          if (checkoutId) forgetPendingSumitCheckout(checkoutId);
          setState('verified');
        } else if (result.code === 'SUMIT_CHECKOUT_PAYMENT_PENDING') {
          setState('awaiting_verification');
        } else if (result.ok === true) {
          setState('pending');
        } else {
          setState('unconfirmed');
        }
      })
      .catch(() => setState('unconfirmed'));
  }, [checkoutId, isAuthenticated, paymentId, verifyPayment]);

  if (isLoading) {
    return <FullScreenLoading />;
  }
  if (!isAuthenticated) {
    return <SumitReturnSurface state="reauthentication" />;
  }
  return (
    <SumitReturnSurface
      state={state}
      onboardingHref={
        state === 'verified' && isMarketingCheckout(user?._id, checkoutId)
          ? BUSINESS_ONBOARDING_ROUTES.entry
          : undefined
      }
    />
  );
}
