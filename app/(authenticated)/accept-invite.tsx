import { useMutation } from 'convex/react';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { StandaloneBackTitleHeader } from '@/components/StandaloneBackTitleHeader';
import StickyScrollHeader from '@/components/StickyScrollHeader';
import { ActionButton } from '@/components/ui/ActionButton';
import { useSessionContext } from '@/contexts/UserContext';
import { api } from '@/convex/_generated/api';
import {
  clearPendingStaffLink,
  isStaffLinkCode,
} from '@/lib/deeplink/pendingStaffLink';
import { webClassName } from '@/lib/design/webProductChrome';
import { safeBack } from '@/lib/navigation';
import { CUSTOMER_BACK_FALLBACKS } from '@/lib/navigation/customerRoutes';
import { tw } from '@/lib/rtl';

const TEXT = {
  title: 'הצטרפות כעובד',
  subtitle: 'הזן את קוד ההזמנה שקיבלת מבעל העסק',
  manualPlaceholder: 'קוד הזמנה',
  accept: 'אשר הצטרפות',
  accepting: 'מצטרף',
  inviteNotFound: 'ההזמנה לא נמצאה או פגה תוקפה',
  inviteExpired: 'ההזמנה פגה תוקפה',
  emailMismatch: 'ההזמנה נשלחה לכתובת אימייל אחרת',
  errorGeneric: 'אירעה שגיאה נסה שוב',
  pendingInviteTitle: 'הזמנה ממתינה',
  pendingInviteSubtitle: 'הוזמנת להצטרף כעובד ל',
};

const ERROR_MAP: Record<string, string> = {
  INVITE_NOT_FOUND: TEXT.inviteNotFound,
  INVITE_NOT_PENDING: TEXT.inviteNotFound,
  INVITE_EXPIRED: TEXT.inviteExpired,
  EMAIL_MISMATCH: TEXT.emailMismatch,
};

function nextRouteByStaffRole(staffRole: 'manager' | 'staff' | 'owner' | null) {
  if (staffRole === 'owner' || staffRole === 'manager') {
    return '/(authenticated)/(business)/dashboard';
  }
  return '/(authenticated)/(staff)/scanner';
}

export default function AcceptInviteScreen() {
  const insets = useSafeAreaInsets();
  const { inviteCode: paramCode } = useLocalSearchParams<{
    inviteCode?: string;
  }>();
  const sessionContext = useSessionContext();
  const acceptStaffInvite = useMutation(api.business.acceptStaffInvite);
  const requestStaffLinkInvite = useMutation(
    api.business.requestStaffLinkInvite
  );
  const [requested, setRequested] = useState(false);

  const [manualCode, setManualCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pendingInvites = sessionContext?.pendingInvites ?? [];
  const hasParamCode = Boolean(paramCode?.trim());
  const isLink = isStaffLinkCode(paramCode);
  const hasPendingInvite = pendingInvites.length > 0;
  const showPendingInviteCard = hasPendingInvite && !hasParamCode;
  const showManualCodeCard = (!hasPendingInvite || hasParamCode) && !isLink;
  const effectiveCode =
    (paramCode ?? manualCode).trim() || pendingInvites[0]?.inviteCode;

  useEffect(() => {
    if (paramCode?.trim()) {
      if (isStaffLinkCode(paramCode)) clearPendingStaffLink();
      setManualCode(paramCode.trim());
    }
  }, [paramCode]);

  const handleAccept = async () => {
    const code =
      (paramCode ?? manualCode).trim() || pendingInvites[0]?.inviteCode;
    if (!code) {
      setError(TEXT.inviteNotFound);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      if (isStaffLinkCode(code)) {
        const result = await requestStaffLinkInvite({ inviteCode: code });
        if (result.status === 'approved') {
          router.replace(nextRouteByStaffRole(result.staffRole ?? null));
        } else {
          setRequested(true);
        }
        return;
      }
      const result = await acceptStaffInvite({ inviteCode: code });
      router.replace(nextRouteByStaffRole(result?.staffRole ?? null));
    } catch (e) {
      const msg = ERROR_MAP[(e as Error).message] ?? TEXT.errorGeneric;
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const canAccept = effectiveCode && effectiveCode.length > 0 && !busy;

  return (
    <SafeAreaView className={webClassName('flex-1 bg-[#E9F0FF]')} edges={[]}>
      <ScrollView
        stickyHeaderIndices={[0]}
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        <StickyScrollHeader
          topPadding={(insets.top || 0) + 12}
          backgroundColor="#E9F0FF"
        >
          <View className="px-6 pt-6 pb-8">
            <StandaloneBackTitleHeader
              title={TEXT.title}
              onBackPress={() => safeBack(CUSTOMER_BACK_FALLBACKS.acceptInvite)}
              titleStyle={{
                fontSize: 24,
                fontWeight: '700',
                color: '#111827',
                ...(Platform.OS === 'web' ? { fontFamily: 'Heebo' } : null),
                textAlign: 'right',
              }}
            />
          </View>
        </StickyScrollHeader>

        <View className="px-6">
          {isLink ? (
            <View className="mt-6 rounded-2xl border border-zinc-200 bg-white p-4">
              <Text
                style={
                  Platform.OS === 'web' ? { fontFamily: 'Heebo' } : undefined
                }
                className={`text-base font-semibold text-gray-900 ${tw.textStart}`}
              >
                {requested ? 'הבקשה ממתינה לאישור' : 'הזמנה להצטרף לצוות'}
              </Text>
              <Text
                style={
                  Platform.OS === 'web' ? { fontFamily: 'Heebo' } : undefined
                }
                className={`mt-2 text-sm text-gray-600 ${tw.textStart}`}
              >
                {requested
                  ? 'לאחר אישור בעל העסק תוכלו להיכנס לעסק.'
                  : 'אשרו בקשת הצטרפות עם החשבון המחובר.'}
              </Text>
              {error ? (
                <Text
                  style={
                    Platform.OS === 'web' ? { fontFamily: 'Heebo' } : undefined
                  }
                  className={`mt-2 text-sm text-rose-600 ${tw.textStart}`}
                >
                  {error}
                </Text>
              ) : null}
              <View className="mt-4">
                <ActionButton
                  label={requested ? 'בדיקת אישור וכניסה' : 'בקשת הצטרפות'}
                  loading={busy}
                  onPress={handleAccept}
                  fullWidth={true}
                />
              </View>
            </View>
          ) : null}
          {showPendingInviteCard && (
            <View className="mt-6 rounded-2xl border border-blue-200 bg-blue-50 p-4">
              <Text
                style={
                  Platform.OS === 'web' ? { fontFamily: 'Heebo' } : undefined
                }
                className={`text-xs font-semibold text-blue-800 ${tw.textStart}`}
              >
                {TEXT.pendingInviteTitle}
              </Text>
              <Text
                style={
                  Platform.OS === 'web' ? { fontFamily: 'Heebo' } : undefined
                }
                className={`text-sm text-blue-700 mt-1 ${tw.textStart}`}
              >
                {TEXT.pendingInviteSubtitle} {pendingInvites[0].businessName}
              </Text>
              <Pressable
                onPress={async () => {
                  const code = pendingInvites[0].inviteCode;
                  setError(null);
                  setBusy(true);
                  try {
                    const result = await acceptStaffInvite({
                      inviteCode: code,
                    });
                    router.replace(
                      nextRouteByStaffRole(result?.staffRole ?? null)
                    );
                  } catch (e) {
                    setError(
                      ERROR_MAP[(e as Error).message] ?? TEXT.errorGeneric
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={TEXT.accept}
                accessibilityState={{ disabled: busy, busy }}
                className={`mt-3 ${tw.selfStart}`}
              >
                <View
                  collapsable={false}
                  pointerEvents="none"
                  className="min-h-12 items-center justify-center rounded-xl bg-blue-600 px-4 py-2"
                >
                  {busy ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text
                      style={
                        Platform.OS === 'web'
                          ? { fontFamily: 'Heebo' }
                          : undefined
                      }
                      className="text-sm font-bold text-white"
                    >
                      {TEXT.accept}
                    </Text>
                  )}
                </View>
              </Pressable>
              {error && (
                <Text
                  style={
                    Platform.OS === 'web' ? { fontFamily: 'Heebo' } : undefined
                  }
                  className={`mt-3 text-sm text-rose-600 ${tw.textStart}`}
                >
                  {error}
                </Text>
              )}
            </View>
          )}

          {showManualCodeCard ? (
            <View className="mt-6 rounded-2xl border border-zinc-200 bg-white p-4">
              <Text
                style={
                  Platform.OS === 'web' ? { fontFamily: 'Heebo' } : undefined
                }
                className={`text-xs font-semibold text-zinc-500 ${tw.textStart}`}
              >
                קוד הזמנה
              </Text>
              <TextInput
                value={manualCode}
                onChangeText={(t) => {
                  setManualCode(t);
                  setError(null);
                }}
                placeholder={TEXT.manualPlaceholder}
                placeholderTextColor="#9ca3af"
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!busy}
                className="mt-2 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-center text-base text-gray-900"
                style={{
                  writingDirection: 'auto',
                  ...(Platform.OS === 'web' ? { fontFamily: 'Heebo' } : null),
                }}
              />
              {error && (
                <Text
                  style={
                    Platform.OS === 'web' ? { fontFamily: 'Heebo' } : undefined
                  }
                  className={`mt-2 text-sm text-rose-600 ${tw.textStart}`}
                >
                  {error}
                </Text>
              )}
              <Pressable
                onPress={handleAccept}
                disabled={!canAccept}
                accessibilityRole="button"
                accessibilityLabel={TEXT.accept}
                accessibilityState={{ disabled: !canAccept, busy }}
                className="mt-4"
              >
                <View
                  collapsable={false}
                  pointerEvents="none"
                  className={`min-h-12 items-center justify-center rounded-xl px-4 py-3 ${
                    canAccept ? 'bg-blue-600' : 'bg-zinc-300'
                  }`}
                >
                  {busy ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text
                      style={
                        Platform.OS === 'web'
                          ? { fontFamily: 'Heebo' }
                          : undefined
                      }
                      className={`text-sm font-bold ${canAccept ? 'text-white' : 'text-zinc-500'}`}
                    >
                      {TEXT.accept}
                    </Text>
                  )}
                </View>
              </Pressable>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
