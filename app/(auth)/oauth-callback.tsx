import { useAuthActions } from '@convex-dev/auth/react';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BusinessWebDialog } from '@/components/business-web/BusinessWebDialog';
import { AppText as Text } from '@/components/ui/AppText';
import { PaintedPressable } from '@/components/ui/PaintedPressable';
import { useSessionContext, useUser } from '@/contexts/UserContext';
import { api } from '@/convex/_generated/api';
import { useActiveBusiness } from '@/hooks/useActiveBusiness';
import { resolveOAuthCallbackConsent } from '@/lib/auth/oauthCallbackConsent';
import {
  isPostAuthTransitionPending,
  POST_AUTH_ROUTES,
  resolvePlatformPostAuthHref,
  resolvePostAuthRoute,
} from '@/lib/auth/postAuthRouting';
import {
  getPendingStaffLink,
  staffLinkHref,
} from '@/lib/deeplink/pendingStaffLink';
import {
  productAccent,
  webAccentFill,
  webBody,
  webPage,
} from '@/lib/design/webProductChrome';
import { webLegalAcceptanceArgs } from '@/lib/legalWebContract';

const POST_AUTH_TIMEOUT_MS = 8000;

const TEXT = {
  loading: 'משלימים התחברות',
  failure: 'לא הצלחנו להשלים את ההתחברות. נסו שוב.',
  returnToSignUp: 'חזרה להרשמה',
};

export default function OAuthCallbackScreen() {
  const router = useRouter();
  const { signOut } = useAuthActions();
  const { entry, legalSource } = useLocalSearchParams<{
    entry?: string | string[];
    legalSource?: string | string[];
  }>();
  const acceptCurrentTerms = useMutation(api.users.acceptCurrentTerms);
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { user: currentUser, isLoading: isUserLoading } = useUser();
  const sessionContext = useSessionContext();
  const { activeBusinessId } = useActiveBusiness();
  const [didTimeout, setDidTimeout] = useState(false);
  const existingEntry = Platform.OS === 'web' && entry === 'existing';
  const currentWebTerms = useQuery(
    api.users.hasCurrentWebTermsAcceptance,
    existingEntry && isAuthenticated && !isUserLoading && currentUser
      ? { expectedUserId: currentUser._id }
      : 'skip'
  );
  const consent = resolveOAuthCallbackConsent(
    Platform.OS === 'web' ? entry : undefined,
    legalSource,
    currentWebTerms
  );
  const acceptanceSource = consent.kind === 'signup' ? consent.source : null;
  const [hasRecordedTerms, setHasRecordedTerms] = useState(false);
  const [isSubmittingExplicitConsent, setIsSubmittingExplicitConsent] =
    useState(false);
  const [explicitConsentError, setExplicitConsentError] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasNavigatedRef = useRef(false);
  // Preserve the original onboarding draft gate after the callback takes
  // ownership of navigation from the web auth layout.
  const shouldLoadBusinessDraft =
    existingEntry &&
    isAuthenticated &&
    currentUser?.customerOnboardedAt != null &&
    currentUser.businessOnboardedAt == null;
  const businessDraft = useQuery(
    api.onboarding.getMyBusinessOnboardingDraft,
    shouldLoadBusinessDraft ? { flow: 'default' } : 'skip'
  );
  const acceptanceStartedRef = useRef(false);

  const clearPostAuthTimeout = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const resolverUser = isUserLoading ? undefined : currentUser;
  const isTransitionPending = isPostAuthTransitionPending({
    user: resolverUser,
    sessionContext,
  });
  const nativeResolution = resolvePostAuthRoute({
    isAuthLoading: isLoading,
    isAuthenticated,
    user: resolverUser,
    sessionContext,
    activeBusinessId,
    isBusinessOnboardingLoading:
      shouldLoadBusinessDraft && businessDraft === undefined,
    hasInProgressBusinessOnboarding: businessDraft?.status === 'in_progress',
  });
  // Existing accounts without canonical prior onboarding must not bypass it
  // through the web business fallback or a timestamp created by this callback.
  const resolution =
    existingEntry &&
    nativeResolution.status === 'route' &&
    nativeResolution.href === POST_AUTH_ROUTES.nameCapture
      ? nativeResolution
      : resolvePlatformPostAuthHref(Platform.OS, nativeResolution);
  const isLegalAcceptancePending =
    consent.kind !== 'complete' &&
    (consent.kind !== 'signup' || !hasRecordedTerms);

  useEffect(() => {
    if (
      acceptanceStartedRef.current ||
      !isAuthenticated ||
      !currentUser ||
      !acceptanceSource
    ) {
      return;
    }

    acceptanceStartedRef.current = true;
    void acceptCurrentTerms({
      source: acceptanceSource,
      ...webLegalAcceptanceArgs(Platform.OS),
    })
      .then(() => setHasRecordedTerms(true))
      .catch(() => {
        acceptanceStartedRef.current = false;
        setDidTimeout(true);
      });
  }, [acceptCurrentTerms, acceptanceSource, currentUser, isAuthenticated]);

  useEffect(() => {
    if (consent.kind === 'explicit' && currentUser) {
      clearPostAuthTimeout();
      return;
    }
    if (
      hasNavigatedRef.current ||
      (!isTransitionPending &&
        !isLegalAcceptancePending &&
        resolution.status === 'route')
    ) {
      return;
    }

    if (!timeoutRef.current) {
      timeoutRef.current = setTimeout(() => {
        timeoutRef.current = null;
        setDidTimeout(true);
      }, POST_AUTH_TIMEOUT_MS);
    }

    return clearPostAuthTimeout;
  }, [
    clearPostAuthTimeout,
    consent.kind,
    currentUser,
    isLegalAcceptancePending,
    isTransitionPending,
    resolution.status,
  ]);

  useEffect(() => {
    if (
      hasNavigatedRef.current ||
      isTransitionPending ||
      isLegalAcceptancePending ||
      resolution.status !== 'route'
    ) {
      return;
    }

    hasNavigatedRef.current = true;
    clearPostAuthTimeout();
    const pending =
      Platform.OS === 'web' &&
      currentUser?.customerOnboardedAt != null &&
      (!existingEntry || resolution.href !== POST_AUTH_ROUTES.nameCapture)
        ? getPendingStaffLink()
        : null;
    router.replace(
      (pending ? staffLinkHref(pending) : resolution.href) as Href
    );
  }, [
    clearPostAuthTimeout,
    currentUser?.customerOnboardedAt,
    existingEntry,
    isLegalAcceptancePending,
    isTransitionPending,
    resolution,
    router,
  ]);

  const handleExplicitConsent = async () => {
    if (
      !existingEntry ||
      consent.kind !== 'explicit' ||
      !isAuthenticated ||
      !currentUser ||
      acceptanceStartedRef.current
    )
      return;
    acceptanceStartedRef.current = true;
    setIsSubmittingExplicitConsent(true);
    setExplicitConsentError(false);
    try {
      await acceptCurrentTerms({
        source: 'existing_oauth_explicit',
        expectedUserId: currentUser._id,
        ...webLegalAcceptanceArgs(Platform.OS),
      });
      // Wait for the query bound to this user ID to confirm consent; do not route optimistically.
    } catch {
      setExplicitConsentError(true);
      acceptanceStartedRef.current = false;
    } finally {
      setIsSubmittingExplicitConsent(false);
    }
  };

  const handleReturnToSignUp = useCallback(async () => {
    if (hasNavigatedRef.current) {
      return;
    }
    hasNavigatedRef.current = true;
    clearPostAuthTimeout();
    if ((existingEntry || consent.kind === 'blocked') && isAuthenticated) {
      try {
        await signOut();
      } catch {
        hasNavigatedRef.current = false;
        return;
      }
    }
    router.replace(
      existingEntry || consent.kind === 'blocked'
        ? '/(auth)/sign-in'
        : '/(auth)/sign-up'
    );
  }, [
    clearPostAuthTimeout,
    consent.kind,
    existingEntry,
    isAuthenticated,
    router,
    signOut,
  ]);
  const dismissExplicitConsent = useCallback(() => {
    void handleReturnToSignUp();
  }, [handleReturnToSignUp]);

  const showExplicit =
    consent.kind === 'explicit' &&
    isAuthenticated &&
    !!currentUser &&
    !isUserLoading;
  const showFailure =
    consent.kind === 'blocked' ||
    (didTimeout &&
      (resolution.status !== 'route' ||
        (isLegalAcceptancePending && !showExplicit)));

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        {showFailure || showExplicit ? null : (
          <ActivityIndicator size="small" color={productAccent} />
        )}
        <Text style={styles.title}>
          {showFailure ? TEXT.failure : TEXT.loading}
        </Text>
        {!showFailure && showExplicit ? (
          <BusinessWebDialog
            visible={true}
            title="אישור תנאי שימוש"
            description="כדי להיכנס לחשבון הקיים, יש לאשר את תנאי השימוש הנוכחיים."
            dismissDisabled={isSubmittingExplicitConsent}
            onDismiss={dismissExplicitConsent}
          >
            {explicitConsentError ? (
              <Text accessibilityRole="alert">
                לא הצלחנו לשמור את האישור. נסו שוב.
              </Text>
            ) : null}
            <PaintedPressable
              accessibilityRole="link"
              onPress={() =>
                router.push(
                  '/(auth)/legal?document=terms&returnTo=existing-consent'
                )
              }
            >
              <Text>לקריאת תנאי השימוש</Text>
            </PaintedPressable>
            <PaintedPressable
              accessibilityRole="button"
              disabled={
                isSubmittingExplicitConsent || acceptanceStartedRef.current
              }
              onPress={() => void handleExplicitConsent()}
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>
                {isSubmittingExplicitConsent ? 'שומרים אישור…' : 'אישור והמשך'}
              </Text>
            </PaintedPressable>
            <PaintedPressable
              accessibilityRole="link"
              onPress={() =>
                router.push(
                  '/(auth)/legal?document=privacy&returnTo=existing-consent'
                )
              }
            >
              <Text>לקריאת מדיניות הפרטיות</Text>
            </PaintedPressable>
          </BusinessWebDialog>
        ) : null}
        {showFailure ? (
          <PaintedPressable
            accessibilityRole="button"
            onPress={handleReturnToSignUp}
            style={styles.retryButton}
          >
            <Text style={styles.retryText}>
              {existingEntry || consent.kind === 'blocked'
                ? 'חזרה לכניסה'
                : TEXT.returnToSignUp}
            </Text>
          </PaintedPressable>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F7F4',
    ...webPage,
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 24,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1f2937',
    textAlign: 'center',
    writingDirection: 'rtl',
    ...webBody,
  },
  retryButton: {
    marginTop: 8,
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: '#2563eb',
    ...webAccentFill,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  retryText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
    textAlign: 'center',
    writingDirection: 'rtl',
  },
});
