import { useConvexAuth, useQuery } from 'convex/react';
import {
  type Href,
  Redirect,
  Stack,
  useLocalSearchParams,
  usePathname,
  useRouter,
  useSegments,
} from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import CustomerStampCelebrationHost from '@/components/customer/CustomerStampCelebrationHost';
import RedemptionCelebrationHost from '@/components/customer/RedemptionCelebrationHost';
import { FullScreenLoading } from '@/components/FullScreenLoading';
import { useAppMode } from '@/contexts/AppModeContext';
import { api } from '@/convex/_generated/api';
import { useActiveBusiness } from '@/hooks/useActiveBusiness';
import {
  resolvePlatformPostAuthHref,
  resolvePostAuthRoute,
} from '@/lib/auth/postAuthRouting';
import { isWebRoleRoutingEnabled } from '@/lib/auth/webRoleRouting';
import { savePendingJoin } from '@/lib/deeplink/pendingJoin';
import {
  getPendingStaffLink,
  isStaffLinkCode,
  rememberPendingStaffLink,
  staffLinkHref,
} from '@/lib/deeplink/pendingStaffLink';
import { resolveAuthenticatedRouteGuard } from '@/lib/navigation/authenticatedRouteGuard';
import { resolveWebAuthenticatedRouteGuard } from '@/lib/navigation/webAuthenticatedRouteGuard';
import {
  BUSINESS_ONBOARDING_ROUTES,
  isAdditionalBusinessFlow,
} from '@/lib/onboarding/businessOnboardingFlow';
import {
  getMarketingAcquisition,
  reconcileMarketingAccount,
  startMarketingAcquisition,
} from '@/lib/onboarding/marketingAcquisition';
import { resolvePreviewModeFromParams } from '@/lib/previewMode';
import { rtlScreenContentStyle } from '@/lib/rtl';

export default function AuthenticatedLayout() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { preview, map, biz, ref, bref, src, camp, flow, inviteCode } =
    useLocalSearchParams<{
      preview?: string;
      map?: string;
      biz?: string;
      ref?: string;
      bref?: string;
      src?: string;
      camp?: string;
      flow?: string;
      inviteCode?: string;
    }>();
  const pathname = usePathname();
  const webJoinSearch =
    Platform.OS === 'web' &&
    pathname === '/join' &&
    typeof window !== 'undefined'
      ? window.location.search
      : '';
  const [retainedWebJoin, setRetainedWebJoin] = useState('');
  const webRoleRoutingEnabled = isWebRoleRoutingEnabled(Platform.OS);
  // Native preview behavior is unchanged. New Web routes always require auth;
  // query parameters are never permission or rollout controls.
  const isPreviewMode =
    !webRoleRoutingEnabled && resolvePreviewModeFromParams({ preview, map });
  const { appMode, syncAppMode, isLoading: isAppModeLoading } = useAppMode();
  const { activeBusinessId: resolvedActiveBusinessId } = useActiveBusiness();

  const shouldLoadUser = isAuthenticated || isPreviewMode;
  const user = useQuery(api.users.getCurrentUser, shouldLoadUser ? {} : 'skip');
  const sessionContext = useQuery(
    api.users.getSessionContext,
    shouldLoadUser ? {} : 'skip'
  );
  const resolvedAppMode = sessionContext?.activeMode ?? appMode;
  const shouldLoadDefaultBusinessOnboarding =
    isAuthenticated &&
    user?.customerOnboardedAt != null &&
    user.businessOnboardedAt == null;
  const defaultBusinessOnboardingDraft = useQuery(
    api.onboarding.getMyBusinessOnboardingDraft,
    shouldLoadDefaultBusinessOnboarding ? { flow: 'default' } : 'skip'
  );
  const isBusinessOnboardingLoading =
    shouldLoadDefaultBusinessOnboarding &&
    defaultBusinessOnboardingDraft === undefined;
  const hasInProgressBusinessOnboarding =
    defaultBusinessOnboardingDraft?.status === 'in_progress';
  const nativeRoutingResolution = resolvePostAuthRoute({
    isAuthLoading: isLoading,
    isAuthenticated,
    user,
    sessionContext,
    activeBusinessId: resolvedActiveBusinessId,
    isBusinessOnboardingLoading,
    hasInProgressBusinessOnboarding,
  });
  const routingStatus = nativeRoutingResolution.status;
  const router = useRouter();
  const segments = useSegments();
  const segmentStrings = (
    Array.isArray(segments) ? segments.filter(Boolean) : []
  ) as string[];
  const isWalletRoute = segmentStrings.includes('wallet');
  const isMerchantRoute = segmentStrings.includes('merchant');
  const isMerchantOnboardingRoute =
    segmentStrings.includes('merchant') &&
    segmentStrings.includes('onboarding');
  const isAdditionalMerchantOnboarding =
    isMerchantOnboardingRoute && isAdditionalBusinessFlow(flow);

  const lastRedirectRef = useRef<string | null>(null);
  const pendingJoinSaved = useRef(false);

  const marketing =
    Platform.OS === 'web' && !isPreviewMode
      ? getMarketingAcquisition(
          user?._id,
          defaultBusinessOnboardingDraft?.businessId,
          flow
        )
      : null;
  const stayInMarketingOnboarding = Boolean(
    marketing && isMerchantOnboardingRoute && user?.businessOnboardedAt == null
  );
  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      !user?._id ||
      !isAuthenticated ||
      isPreviewMode
    )
      return;
    reconcileMarketingAccount(user._id);
    if (
      !isWalletRoute ||
      user.customerOnboardedAt == null ||
      sessionContext == null ||
      isBusinessOnboardingLoading ||
      getPendingStaffLink()
    )
      return;
    if (
      startMarketingAcquisition(user._id, {
        hasBusiness:
          user.businessOnboardedAt != null ||
          (sessionContext.businesses?.length ?? 0) > 0,
        hasDraft: defaultBusinessOnboardingDraft != null,
      })
    )
      router.replace(BUSINESS_ONBOARDING_ROUTES.entry);
  }, [
    defaultBusinessOnboardingDraft,
    isAuthenticated,
    isBusinessOnboardingLoading,
    isPreviewMode,
    router,
    isWalletRoute,
    sessionContext,
    user,
  ]);

  useEffect(() => {
    if (isPreviewMode) {
      return;
    }

    if (
      !isAuthenticated ||
      isAppModeLoading ||
      isLoading ||
      user === undefined ||
      sessionContext === undefined
    ) {
      return;
    }

    const currentSegments = (
      Array.isArray(segments) ? segments.filter(Boolean) : []
    ) as string[];
    const currentKey = `/${currentSegments.join('/')}`;
    if (
      lastRedirectRef.current &&
      !lastRedirectRef.current.startsWith(`${currentKey}=>`)
    ) {
      lastRedirectRef.current = null;
    }

    const safeReplace = (href: string) => {
      const key = `${currentKey}=>${href}`;
      if (lastRedirectRef.current === key) {
        return;
      }
      lastRedirectRef.current = key;
      router.replace(href as Href);
    };

    const activeMode = sessionContext?.activeMode ?? 'customer';
    void syncAppMode(activeMode);

    const resolution = resolvePlatformPostAuthHref(
      Platform.OS,
      resolvePostAuthRoute({
        isAuthLoading: isLoading,
        isAuthenticated,
        user,
        sessionContext,
        activeBusinessId: resolvedActiveBusinessId,
        isBusinessOnboardingLoading,
        hasInProgressBusinessOnboarding,
      })
    );

    if (resolution.status !== 'route') {
      return;
    }
    if (
      Platform.OS === 'web' &&
      user?.customerOnboardedAt != null &&
      !currentSegments.includes('accept-invite')
    ) {
      const pending = getPendingStaffLink();
      if (pending) {
        safeReplace(staffLinkHref(pending));
        return;
      }
    }

    if (Platform.OS === 'web') {
      if (stayInMarketingOnboarding) return;
      const decision = resolveWebAuthenticatedRouteGuard({
        resolutionHref: resolution.href,
        segments: currentSegments,
        activeMode,
        isAdditionalMerchantOnboarding,
      });
      if (decision.action === 'replace') {
        safeReplace(decision.href);
      }
      return;
    }

    const decision = resolveAuthenticatedRouteGuard({
      resolutionHref: resolution.href,
      segments: currentSegments,
      activeMode,
      isAdditionalMerchantOnboarding,
    });
    if (decision.action === 'replace') {
      safeReplace(decision.href);
    }
  }, [
    isAuthenticated,
    isAppModeLoading,
    isLoading,
    router,
    segments,
    sessionContext,
    user,
    isPreviewMode,
    syncAppMode,
    resolvedActiveBusinessId,
    isAdditionalMerchantOnboarding,
    isBusinessOnboardingLoading,
    hasInProgressBusinessOnboarding,
    stayInMarketingOnboarding,
  ]);

  useEffect(() => {
    if (
      Platform.OS !== 'web' &&
      !isAuthenticated &&
      !isPreviewMode &&
      !pendingJoinSaved.current
    ) {
      if (!biz && !ref && !bref) {
        return;
      }
      pendingJoinSaved.current = true;
      void savePendingJoin({ biz, ref, bref, src, camp });
    }
  }, [isAuthenticated, isPreviewMode, biz, ref, bref, src, camp]);

  // The group layout's local search params are not the cold Web URL's leaf
  // params. Persist the public join intent before unmounting for sign-in.
  useEffect(() => {
    if (
      !webJoinSearch ||
      retainedWebJoin === webJoinSearch ||
      isLoading ||
      isAuthenticated ||
      isPreviewMode
    ) {
      return;
    }
    const query = new URLSearchParams(webJoinSearch);
    const value = (name: string) => query.get(name) || undefined;
    let cancelled = false;
    const markRetained = () => {
      if (!cancelled) {
        setRetainedWebJoin(webJoinSearch);
      }
    };
    void savePendingJoin({
      biz: value('biz'),
      ref: value('ref'),
      bref: value('bref'),
      src: value('src'),
      camp: value('camp'),
    }).then(markRetained, markRetained);
    return () => {
      cancelled = true;
    };
  }, [
    isAuthenticated,
    isLoading,
    isPreviewMode,
    retainedWebJoin,
    webJoinSearch,
  ]);

  useEffect(() => {
    if (
      Platform.OS === 'web' &&
      !isAuthenticated &&
      !isPreviewMode &&
      !isLoading &&
      isStaffLinkCode(inviteCode)
    ) {
      rememberPendingStaffLink(inviteCode);
      router.replace('/(auth)/sign-up');
    }
  }, [inviteCode, isAuthenticated, isLoading, isPreviewMode, router]);

  if (!isAuthenticated && !isPreviewMode && !isLoading) {
    if (webJoinSearch && retainedWebJoin !== webJoinSearch) {
      return <FullScreenLoading />;
    }
    if (Platform.OS === 'web' && isStaffLinkCode(inviteCode)) {
      return <FullScreenLoading />;
    }
    return <Redirect href="/(auth)/sign-up" />;
  }

  if (Platform.OS === 'web' && isAuthenticated) {
    if (webRoleRoutingEnabled && routingStatus === 'loading') {
      return <FullScreenLoading />;
    }
    const resolution = resolvePlatformPostAuthHref(
      'web',
      nativeRoutingResolution
    );
    if (resolution.status === 'route' && !stayInMarketingOnboarding) {
      const decision = resolveWebAuthenticatedRouteGuard({
        resolutionHref: resolution.href,
        segments: segmentStrings,
        activeMode: sessionContext?.activeMode ?? 'customer',
        isAdditionalMerchantOnboarding,
      });
      if (decision.action === 'replace') {
        return <Redirect href={decision.href as Href} />;
      }
    }
  }

  const shouldShowLoadingScreen =
    !isPreviewMode &&
    segmentStrings.length > 0 &&
    !isMerchantRoute &&
    !isMerchantOnboardingRoute &&
    (isLoading ||
      isAppModeLoading ||
      routingStatus === 'loading' ||
      (shouldLoadUser && (user === undefined || sessionContext === undefined)));

  if (shouldShowLoadingScreen) {
    return <FullScreenLoading />;
  }

  return (
    <View
      style={styles.shell}
      {...(Platform.OS === 'web' &&
      nativeRoutingResolution.status === 'route' &&
      nativeRoutingResolution.href === '/(authenticated)/(customer)/wallet'
        ? { role: 'main' as const }
        : {})}
    >
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: rtlScreenContentStyle,
        }}
      >
        <Stack.Screen name="(customer)" />
        <Stack.Screen name="(business)" />
        <Stack.Screen name="(staff)" />
        <Stack.Screen name="admin" />
        <Stack.Screen name="join" />
        <Stack.Screen name="accept-invite" />
        <Stack.Screen name="settings-legal" />
        <Stack.Screen name="business-recovery" />
        <Stack.Screen name="business-permanent-deletion" />
        <Stack.Screen name="card/index" />
        <Stack.Screen name="card/[membershipId]" />
      </Stack>
      {!isPreviewMode && isAuthenticated && resolvedAppMode === 'customer' ? (
        <>
          <RedemptionCelebrationHost />
          <CustomerStampCelebrationHost />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
  },
});
