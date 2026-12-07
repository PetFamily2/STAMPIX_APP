import { useConvex, useMutation, useQuery } from 'convex/react';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Text, TextInput, View } from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import QrScanner from '@/components/QrScanner';
import { StandaloneBackTitleHeader } from '@/components/StandaloneBackTitleHeader';
import { PaintedPressable as Pressable } from '@/components/ui/PaintedPressable';
import { useUser } from '@/contexts/UserContext';
import { api } from '@/convex/_generated/api';
import { track } from '@/lib/analytics';
import { ANALYTICS_EVENTS } from '@/lib/analytics/events';
import {
  clearPendingJoin,
  consumePendingJoin,
  savePendingJoin,
} from '@/lib/deeplink/pendingJoin';
import {
  webAccentFill,
  webPage,
  webTitle,
} from '@/lib/design/webProductChrome';
import { safeBack } from '@/lib/navigation';
import {
  CUSTOMER_BACK_FALLBACKS,
  CUSTOMER_BUSINESS_PATHNAME,
} from '@/lib/navigation/customerRoutes';
import { BUSINESS_ONBOARDING_ROUTES } from '@/lib/onboarding/businessOnboardingFlow';
import {
  parseCanonicalWebReferral,
  storeCanonicalWebReferral,
} from '@/lib/onboarding/canonicalWebReferral';
import { selfStart } from '@/lib/rtl';

const TEXT = {
  title: 'הצטרפות למועדון',
  subtitle: 'סרקו QR של העסק או הדביקו קוד ייחודי',
  manualTitle: 'אין QR? הדביקו קוד עסק',
  manualPlaceholder: 'קוד הצטרפות',
  join: 'הצטרף',
  checking: 'בודק',
  scanAgain: 'סרוק שוב',
  invalidCode: 'אנא הזן קוד עסק תקין',
  invalidQr: 'הקוד אינו תקין נסה שוב',
  businessNotFound: 'העסק לא נמצא בדוק את הקוד',
  programNotFound: 'אין תוכנית פעילה לעסק הזה',
  joinFailed: 'ההצטרפות נכשלה נסה שוב',
  unexpectedError: 'אירעה שגיאה לא צפויה נסה שוב',
  alreadyMember: 'אתה כבר חבר במועדון הזה נפתח את הכרטיסיה',
};

function getFriendlyError(error: unknown) {
  if (error instanceof Error) {
    switch (error.message) {
      case 'INVALID_QR':
        return TEXT.invalidQr;
      case 'BUSINESS_NOT_FOUND':
        return TEXT.businessNotFound;
      case 'PROGRAM_NOT_FOUND':
        return TEXT.programNotFound;
      default:
        return TEXT.joinFailed;
    }
  }
  return TEXT.unexpectedError;
}

export default function JoinScreen() {
  const insets = useSafeAreaInsets();
  const convex = useConvex();
  const { user, sessionContext } = useUser();
  const userId = user?._id;
  const currentUserId = useRef(userId);
  currentUserId.current = userId;
  const [canonicalOffer, setCanonicalOffer] = useState<{
    userId: string;
    code: string;
  } | null>(null);
  const canonicalCode =
    canonicalOffer?.userId === userId ? canonicalOffer?.code : undefined;
  const canStartBusiness =
    userId !== undefined &&
    sessionContext != null &&
    sessionContext.user._id === userId &&
    sessionContext.user.customerOnboardedAt != null &&
    sessionContext.user.businessOnboardedAt == null &&
    sessionContext.activeMode === 'customer' &&
    sessionContext.businesses.length === 0;
  const draft = useQuery(
    api.onboarding.getMyBusinessOnboardingDraft,
    canonicalCode && canStartBusiness ? { flow: 'default' } : 'skip'
  );
  const canonicalLookup = useQuery(
    api.businessReferralEngine.resolvePublicBusinessReferralCode,
    canonicalCode ? { code: canonicalCode } : 'skip'
  );
  const [startingCanonical, setStartingCanonical] = useState(false);
  const canonicalStartLocked = useRef(false);
  const canonicalReady =
    canStartBusiness && draft === null && canonicalLookup?.status === 'valid';
  const openCustomerReferralLink = useMutation(
    api.referrals.openCustomerReferralLink
  );
  const openBusinessReferralLink = useMutation(
    api.referrals.openBusinessReferralLink
  );

  // Deep link query params
  const { biz, ref, bref, src, camp } = useLocalSearchParams<{
    biz?: string;
    ref?: string;
    bref?: string;
    src?: string;
    camp?: string;
  }>();

  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [scannerResetKey, setScannerResetKey] = useState(0);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'info';
    message: string;
  } | null>(null);

  const deepLinkProcessedRef = useRef(false);

  const doJoin = useCallback(
    async (
      qrData: string,
      source?: string | undefined,
      campaign?: string | undefined
    ) => {
      const data = (qrData ?? '').trim();
      if (!data) {
        setFeedback({ type: 'error', message: TEXT.invalidCode });
        return;
      }

      if (busy) return;

      setFeedback(null);

      try {
        setBusy(true);
        const result = await convex.query(api.memberships.resolveJoinBusiness, {
          qrData: data,
          source: source || undefined,
          campaign: campaign || undefined,
        });

        await clearPendingJoin();
        setManual('');
        setScannerResetKey((prev) => prev + 1);

        router.replace({
          pathname: CUSTOMER_BUSINESS_PATHNAME,
          params: {
            businessId: String(result.business.businessId),
            join: 'true',
            src: (result.source ?? source) || undefined,
            camp: (result.campaign ?? campaign) || undefined,
            entry: 'join',
          },
        } as any);
      } catch (error) {
        track(ANALYTICS_EVENTS.stampFailed, {
          error_code: error instanceof Error ? error.message : 'UNKNOWN',
          context: 'resolveJoinBusiness',
        });
        setFeedback({ type: 'error', message: getFriendlyError(error) });
        setScannerResetKey((prev) => prev + 1);
      } finally {
        setBusy(false);
      }
    },
    [busy, convex]
  );

  const doCustomerReferralJoin = useCallback(
    async (refCode: string) => {
      const normalized = (refCode ?? '').trim();
      if (!normalized || busy) {
        return;
      }
      setFeedback(null);
      setBusy(true);
      try {
        const result = await openCustomerReferralLink({ code: normalized });
        await clearPendingJoin();
        router.replace({
          pathname: CUSTOMER_BUSINESS_PATHNAME,
          params: {
            businessId: String(result.businessId),
            join: 'true',
            ref: result.code,
            src: src || undefined,
            camp: camp || undefined,
            entry: 'referral',
          },
        } as any);
      } catch (error) {
        track(ANALYTICS_EVENTS.stampFailed, {
          error_code: error instanceof Error ? error.message : 'UNKNOWN',
          context: 'openCustomerReferralLink',
        });
        setFeedback({
          type: 'error',
          message:
            error instanceof Error && error.message === 'REFERRAL_LINK_EXPIRED'
              ? 'קישור ההזמנה פג תוקף.'
              : error instanceof Error && error.message === 'REFERRALS_DISABLED'
                ? 'ההזמנות בעסק זה כבויות כרגע.'
                : TEXT.joinFailed,
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, camp, openCustomerReferralLink, src]
  );

  const doBusinessReferralJoin = useCallback(
    async (brefCode: string) => {
      const normalized = (brefCode ?? '').trim();
      if (!normalized || busy) {
        return;
      }
      setFeedback(null);
      setBusy(true);
      try {
        const result = await openBusinessReferralLink({ code: normalized });
        await savePendingJoin({
          bref: result.code,
        });
        router.replace({
          pathname: '/(authenticated)/merchant/onboarding',
          params: {
            bref: result.code,
          },
        } as any);
      } catch (error) {
        track(ANALYTICS_EVENTS.stampFailed, {
          error_code: error instanceof Error ? error.message : 'UNKNOWN',
          context: 'openBusinessReferralLink',
        });
        setFeedback({
          type: 'error',
          message:
            error instanceof Error &&
            error.message === 'BUSINESS_REFERRAL_LINK_EXPIRED'
              ? 'קישור ההזמנה לעסק פג תוקף.'
              : TEXT.joinFailed,
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, openBusinessReferralLink]
  );

  const offerCanonicalBusinessJoin = useCallback(
    (code: string, source?: string) => {
      if (Platform.OS !== 'web' || source !== 'web-b2b') return false;
      const validated = parseCanonicalWebReferral(code);
      if (!validated || !userId) {
        setFeedback({ type: 'error', message: 'קישור ההזמנה לעסק אינו תקין.' });
      } else {
        setCanonicalOffer({ userId, code: validated });
      }
      void clearPendingJoin().catch(() => {});
      return true;
    },
    [userId]
  );

  const startCanonicalBusinessJoin = async () => {
    if (
      !userId ||
      !canonicalCode ||
      !canonicalReady ||
      canonicalStartLocked.current
    )
      return;
    canonicalStartLocked.current = true;
    setStartingCanonical(true);
    try {
      const result = await convex.query(
        api.businessReferralEngine.resolvePublicBusinessReferralCode,
        { code: canonicalCode }
      );
      if (currentUserId.current !== userId) return;
      if (
        result.status !== 'valid' ||
        !storeCanonicalWebReferral(userId, canonicalCode)
      ) {
        setFeedback({ type: 'error', message: 'לא ניתן להמשיך מההזמנה כרגע.' });
        return;
      }
      // Enter the existing role screen. It owns the authenticated draft
      // mutation; this referral path does not opt into any new route access.
      router.push(BUSINESS_ONBOARDING_ROUTES.role);
    } catch {
      setFeedback({ type: 'error', message: 'לא ניתן להמשיך מההזמנה כרגע.' });
    } finally {
      canonicalStartLocked.current = false;
      setStartingCanonical(false);
    }
  };

  // Auto-join from deep link URL params or deferred join
  useEffect(() => {
    if (deepLinkProcessedRef.current) return;
    if (!user) return; // wait for auth

    // Deep link params from URL
    if (biz) {
      deepLinkProcessedRef.current = true;
      track(ANALYTICS_EVENTS.joinOpenedInApp, {
        businessPublicId: biz,
        src,
        camp,
        trigger: 'deeplink',
      });
      void doJoin(biz, src, camp);
      return;
    }

    if (ref) {
      deepLinkProcessedRef.current = true;
      void doCustomerReferralJoin(ref);
      return;
    }

    if (bref) {
      deepLinkProcessedRef.current = true;
      if (!offerCanonicalBusinessJoin(bref, src))
        void doBusinessReferralJoin(bref);
      return;
    }

    // Check for deferred join (saved before auth redirect)
    void (async () => {
      const pending = await consumePendingJoin();
      if (pending) {
        deepLinkProcessedRef.current = true;
        if (pending.biz) {
          track(ANALYTICS_EVENTS.joinOpenedInApp, {
            businessPublicId: pending.biz,
            src: pending.src,
            camp: pending.camp,
            trigger: 'deferred',
          });
          void doJoin(pending.biz, pending.src, pending.camp);
          return;
        }
        if (pending.ref) {
          void doCustomerReferralJoin(pending.ref);
          return;
        }
        if (pending.bref) {
          if (!offerCanonicalBusinessJoin(pending.bref, pending.src)) {
            void doBusinessReferralJoin(pending.bref);
          }
        }
      }
    })();
  }, [
    biz,
    ref,
    bref,
    src,
    camp,
    user,
    doJoin,
    doCustomerReferralJoin,
    doBusinessReferralJoin,
    offerCanonicalBusinessJoin,
  ]);

  const handleScan = useCallback(
    async (rawData: string) => {
      const data = rawData?.trim();
      if (!data) {
        setFeedback({ type: 'error', message: TEXT.invalidCode });
        setScannerResetKey((prev) => prev + 1);
        return;
      }

      track(ANALYTICS_EVENTS.qrScannedBusinessJoin, {
        raw_length: data.length,
        is_url: data.startsWith('http'),
      });

      await doJoin(data);
    },
    [doJoin]
  );

  const handleManual = useCallback(() => {
    const code = manual.trim();
    if (!code) return;

    track(ANALYTICS_EVENTS.qrScannedBusinessJoin, {
      raw_length: code.length,
      is_url: false,
      trigger: 'manual',
    });

    doJoin(code);
  }, [doJoin, manual]);

  const handleRetryScan = () => {
    setScannerResetKey((prev) => prev + 1);
    setFeedback(null);
  };

  if (canonicalCode) {
    const label = startingCanonical ? 'בודקים את ההזמנה' : 'להרשמת עסק חדש';
    return (
      <SafeAreaView
        style={{ flex: 1, backgroundColor: '#E9F0FF', ...webPage }}
        edges={['top']}
      >
        <StandaloneBackTitleHeader
          title="הזמנה לעסק"
          onBackPress={() => safeBack(CUSTOMER_BACK_FALLBACKS.join)}
        >
          <Text style={{ textAlign: 'right', ...webTitle }}>
            {canonicalLookup === undefined
              ? 'בודקים את קישור ההזמנה.'
              : canonicalLookup.status !== 'valid'
                ? 'קישור ההזמנה אינו בתוקף.'
                : sessionContext == null ||
                    (canStartBusiness && draft === undefined)
                  ? 'מכינים את מסלול ההצטרפות.'
                  : canonicalReady
                    ? 'אפשר להמשיך למסלול הרגיל לפתיחת עסק חדש.'
                    : 'ההזמנה זמינה לפתיחת עסק חדש בחשבון שאין בו עסק או טיוטה.'}
          </Text>
          {feedback ? (
            <Text accessibilityRole="alert">{feedback.message}</Text>
          ) : null}
          {canonicalReady ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: startingCanonical }}
              disabled={startingCanonical}
              onPress={() => void startCanonicalBusinessJoin()}
              style={{ alignSelf: selfStart, padding: 14, ...webAccentFill }}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
                {label}
              </Text>
            </Pressable>
          ) : null}
        </StandaloneBackTitleHeader>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: '#E9F0FF', ...webPage }}
      edges={['top']}
    >
      <View style={{ flex: 1 }}>
        <View
          style={{
            paddingTop: (insets.top || 0) + 16,
            paddingHorizontal: 20,
            paddingBottom: 8,
          }}
        >
          <StandaloneBackTitleHeader
            title={TEXT.title}
            onBackPress={() => safeBack(CUSTOMER_BACK_FALLBACKS.join)}
            titleStyle={{
              fontSize: 22,
              fontWeight: '900',
              color: '#1A2B4A',
              textAlign: 'right',
              ...webTitle,
            }}
          >
            {feedback ? (
              <Text
                style={{
                  width: '100%',
                  marginTop: 10,
                  fontSize: 13,
                  color: feedback.type === 'error' ? '#D92D20' : '#0B922A',
                  textAlign: 'right',
                }}
              >
                {feedback.message}
              </Text>
            ) : null}
          </StandaloneBackTitleHeader>
        </View>

        <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 12 }}>
          <QrScanner
            onScan={handleScan}
            resetKey={scannerResetKey}
            isBusy={busy}
          />
        </View>
      </View>

      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 18,
          paddingBottom: (insets.bottom || 0) + 16,
        }}
      >
        <View
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: 20,
            borderWidth: 1,
            borderColor: '#E3E9FF',
            padding: 16,
            direction: 'rtl',
          }}
        >
          <Text
            style={{ textAlign: 'right', fontWeight: '900', color: '#0B1220' }}
          >
            {TEXT.manualTitle}
          </Text>
          <TextInput
            value={manual}
            onChangeText={setManual}
            onSubmitEditing={handleManual}
            returnKeyType="done"
            keyboardType="default"
            autoCapitalize="characters"
            placeholder={TEXT.manualPlaceholder}
            placeholderTextColor="#9AA4B2"
            style={{
              height: 44,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: '#E3E9FF',
              paddingHorizontal: 12,
              textAlign: 'center',
              writingDirection: 'auto',
              color: '#0B1220',
              backgroundColor: '#F6F8FC',
              fontWeight: '700',
              marginTop: 10,
            }}
          />

          <Pressable
            onPress={handleManual}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={busy ? TEXT.checking : TEXT.join}
            accessibilityState={{ disabled: busy, busy }}
            style={({ pressed }) => ({
              alignSelf: selfStart,
              borderRadius: 14,
              minHeight: 48,
              paddingHorizontal: 14,
              paddingVertical: 11,
              backgroundColor: '#2F6BFF',
              ...webAccentFill,
              opacity: pressed ? 0.85 : 1,
              marginTop: 12,
            })}
          >
            <Text
              style={{
                color: '#FFFFFF',
                fontWeight: '900',
                textAlign: 'right',
                writingDirection: 'rtl',
              }}
            >
              {busy ? TEXT.checking : TEXT.join}
            </Text>
          </Pressable>

          <Pressable
            onPress={handleRetryScan}
            accessibilityRole="button"
            accessibilityLabel={TEXT.scanAgain}
            style={({ pressed }) => ({
              alignSelf: selfStart,
              borderRadius: 14,
              minHeight: 48,
              paddingHorizontal: 14,
              paddingVertical: 11,
              backgroundColor: '#D4EDFF',
              opacity: pressed ? 0.85 : 1,
              marginTop: 10,
            })}
          >
            <Text
              style={{
                color: '#2F6BFF',
                fontWeight: '900',
                textAlign: 'right',
                writingDirection: 'rtl',
              }}
            >
              {TEXT.scanAgain}
            </Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}
