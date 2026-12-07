import { useMutation, usePaginatedQuery } from 'convex/react';
import { Redirect, router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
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
import { useSessionContext } from '@/contexts/UserContext';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { adminReferralSearchEmptyMessage } from '@/lib/adminReferralSearchFeedback';
import { Alert } from '@/lib/alert';
import { selfEnd } from '@/lib/rtl';

const TEXT = {
  title: 'ניהול הזמנות חברים',
  searchSection: 'חיפוש וסינון',
  linksSection: 'קישורי הזמנת חברים',
  referralsSection: 'רשומות הזמנה',
  rewardsSection: 'הטבות מהזמנות',
  auditSection: 'יומן פעולות',
  loading: 'טוען...',
  disableLink: 'השבת קישור',
  revokeReward: 'בטל הטבה',
  markInvalid: 'סמן כלא תקין',
  reasonCode: 'קוד סיבה',
  reasonNote: 'הערת סיבה',
  referralCode: 'קוד הזמנה',
  businessId: 'מזהה עסק',
  customerReferralId: 'מזהה הזמנת לקוח',
  rewardId: 'מזהה הטבה',
};

function formatTimestamp(value?: number) {
  if (!value) {
    return '-';
  }
  return new Intl.DateTimeFormat('he-IL', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(value);
}

function asString(value: unknown) {
  if (value == null) {
    return '-';
  }
  return String(value);
}

function isLinkDisabled(status: unknown) {
  return String(status) !== 'active';
}

function isReferralInvalid(status: unknown) {
  return String(status) === 'invalid';
}

function isRewardRevokedOrRedeemed(status: unknown) {
  const normalized = String(status);
  return normalized === 'revoked' || normalized === 'redeemed';
}

export default function AdminReferralsScreen() {
  const insets = useSafeAreaInsets();
  const sessionContext = useSessionContext();
  const isAdmin = sessionContext?.isAdmin === true;

  const [referralCode, setReferralCode] = useState('');
  const [businessId, setBusinessId] = useState('');
  const [customerReferralId, setCustomerReferralId] = useState('');
  const [rewardId, setRewardId] = useState('');
  const [reasonCode, setReasonCode] = useState('manual_admin_action');
  const [reasonNote, setReasonNote] = useState('');
  const [pendingActionKey, setPendingActionKey] = useState<string | null>(null);

  const linkSearchNeedle = useMemo(
    () => referralCode.trim() || businessId.trim() || '',
    [referralCode, businessId]
  );
  const referralSearchNeedle = useMemo(
    () => customerReferralId.trim() || businessId.trim() || '',
    [customerReferralId, businessId]
  );
  const rewardSearchNeedle = useMemo(
    () => rewardId.trim() || businessId.trim() || '',
    [rewardId, businessId]
  );
  const auditTargetId = useMemo(
    () => rewardId.trim() || customerReferralId.trim() || '',
    [rewardId, customerReferralId]
  );

  const customerLinkRowsPage = usePaginatedQuery(
    api.referrals.adminSearchReferralRecordsPage,
    isAdmin
      ? {
          query: linkSearchNeedle,
          type: 'customerReferralLink',
        }
      : 'skip',
    { initialNumItems: 80 }
  );
  const customerReferralRowsPage = usePaginatedQuery(
    api.referrals.adminSearchReferralRecordsPage,
    isAdmin
      ? {
          query: referralSearchNeedle,
          type: 'customerReferral',
        }
      : 'skip',
    { initialNumItems: 80 }
  );
  const rewardRowsPage = usePaginatedQuery(
    api.referrals.adminSearchReferralRecordsPage,
    isAdmin
      ? {
          query: rewardSearchNeedle,
          type: 'referralReward',
        }
      : 'skip',
    { initialNumItems: 80 }
  );
  const searchPages = [
    customerLinkRowsPage,
    customerReferralRowsPage,
    rewardRowsPage,
  ];
  const canLoadSearchMore = searchPages.some(
    (page) => page.status === 'CanLoadMore'
  );
  const customerLinkRows =
    customerLinkRowsPage.status === 'LoadingFirstPage'
      ? undefined
      : [...customerLinkRowsPage.results].sort(
          (a, b) => b.updatedAt - a.updatedAt
        );
  const customerReferralRows =
    customerReferralRowsPage.status === 'LoadingFirstPage'
      ? undefined
      : [...customerReferralRowsPage.results].sort(
          (a, b) => b.updatedAt - a.updatedAt
        );
  const rewardRows =
    rewardRowsPage.status === 'LoadingFirstPage'
      ? undefined
      : [...rewardRowsPage.results].sort((a, b) => b.updatedAt - a.updatedAt);
  const auditRowsPage = usePaginatedQuery(
    api.referrals.adminListReferralAuditLogPage,
    isAdmin
      ? {
          targetId: auditTargetId || undefined,
        }
      : 'skip',
    { initialNumItems: 80 }
  );
  const auditRows =
    auditRowsPage.status === 'LoadingFirstPage'
      ? undefined
      : auditRowsPage.results;

  const disableReferralLink = useMutation(
    api.referrals.adminDisableCustomerReferralLink
  );
  const markReferralInvalid = useMutation(
    api.referrals.adminMarkCustomerReferralInvalid
  );
  const revokeReferralReward = useMutation(
    api.referrals.adminRevokeReferralReward
  );

  const safeReasonCode = reasonCode.trim() || 'manual_admin_action';
  const safeReasonNote = reasonNote.trim() || 'manual admin action';

  const runAction = async (
    key: string,
    action: () => Promise<unknown>,
    successMessage: string
  ) => {
    try {
      setPendingActionKey(key);
      await action();
      Alert.alert('', successMessage);
    } catch {
      Alert.alert('שגיאה', 'הפעולה נכשלה');
    } finally {
      setPendingActionKey(null);
    }
  };

  if (sessionContext === undefined) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.loadingBox}>
          <ActivityIndicator color="#2F6BFF" />
          <Text style={styles.loadingText}>{TEXT.loading}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!isAdmin) {
    return <Redirect href="/(authenticated)/(customer)/wallet" />;
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={[]}>
      <ScrollView
        stickyHeaderIndices={[0]}
        contentContainerStyle={[styles.content, { paddingBottom: 120 }]}
      >
        <StickyScrollHeader
          topPadding={(insets.top || 0) + 10}
          backgroundColor="#F2F4F8"
          style={styles.header}
        >
          <StandaloneBackTitleHeader
            title={TEXT.title}
            onBackPress={() => router.back()}
            titleStyle={styles.title}
          />
        </StickyScrollHeader>

        {canLoadSearchMore ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              for (const page of searchPages) {
                if (page.status === 'CanLoadMore') page.loadMore(80);
              }
            }}
          >
            <Text>טענו רשומות נוספות</Text>
          </Pressable>
        ) : null}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{TEXT.searchSection}</Text>
          <TextInput
            value={referralCode}
            onChangeText={setReferralCode}
            style={[styles.input, styles.codeInput]}
            placeholder={TEXT.referralCode}
            accessibilityLabel={TEXT.referralCode}
            autoCapitalize="characters"
          />
          <TextInput
            value={businessId}
            onChangeText={setBusinessId}
            style={[styles.input, styles.codeInput]}
            placeholder={TEXT.businessId}
            accessibilityLabel={TEXT.businessId}
            autoCapitalize="none"
          />
          <TextInput
            value={customerReferralId}
            onChangeText={setCustomerReferralId}
            style={[styles.input, styles.codeInput]}
            placeholder={TEXT.customerReferralId}
            accessibilityLabel={TEXT.customerReferralId}
            autoCapitalize="none"
          />
          <TextInput
            value={rewardId}
            onChangeText={setRewardId}
            style={[styles.input, styles.codeInput]}
            placeholder={TEXT.rewardId}
            accessibilityLabel={TEXT.rewardId}
            autoCapitalize="none"
          />
          <View style={styles.sectionDivider} />
          <Text style={styles.fieldGroupTitle}>סיבת פעולת מנהל</Text>
          <TextInput
            value={reasonCode}
            onChangeText={setReasonCode}
            style={[styles.input, styles.codeInput]}
            placeholder={TEXT.reasonCode}
            accessibilityLabel={TEXT.reasonCode}
            autoCapitalize="none"
          />
          <TextInput
            value={reasonNote}
            onChangeText={setReasonNote}
            style={[styles.input, styles.multilineInput]}
            placeholder={TEXT.reasonNote}
            accessibilityLabel={TEXT.reasonNote}
            multiline={true}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{TEXT.linksSection}</Text>
          {customerLinkRows === undefined ? (
            <ActivityIndicator color="#2F6BFF" />
          ) : customerLinkRows.length === 0 ? (
            <Text style={styles.emptyText}>
              {adminReferralSearchEmptyMessage(customerLinkRowsPage.status)}
            </Text>
          ) : (
            customerLinkRows.map((row) => {
              const payload = row.payload as {
                _id: Id<'customerReferralLinks'>;
                code?: string;
                businessId?: string;
                referrerUserId?: string;
                status?: string;
              };
              const actionKey = `disable:${String(payload._id)}`;
              const disabled =
                pendingActionKey === actionKey ||
                isLinkDisabled(payload.status);
              return (
                <View key={row.targetId} style={styles.itemCard}>
                  <Text style={styles.itemLine}>
                    קוד: {asString(payload.code)}
                  </Text>
                  <Text style={styles.itemLine}>
                    עסק: {asString(payload.businessId)}
                  </Text>
                  <Text style={styles.itemLine}>
                    המזמין: {asString(payload.referrerUserId)}
                  </Text>
                  <Text style={styles.itemLine}>
                    סטטוס: {asString(payload.status)}
                  </Text>
                  <Pressable
                    disabled={disabled}
                    accessibilityRole="button"
                    accessibilityLabel={`${TEXT.disableLink} ${asString(payload.code)}`}
                    accessibilityState={{ disabled }}
                    onPress={() =>
                      void runAction(
                        actionKey,
                        async () =>
                          disableReferralLink({
                            referralLinkId: payload._id,
                            reasonCode: safeReasonCode,
                            reasonNote: safeReasonNote,
                          }),
                        'הקישור הושבת'
                      )
                    }
                    style={({ pressed }) => [
                      styles.actionButton,
                      pressed ? styles.pressed : null,
                      disabled ? styles.actionButtonDisabled : null,
                    ]}
                  >
                    <Text style={styles.actionButtonText}>
                      {TEXT.disableLink}
                    </Text>
                  </Pressable>
                </View>
              );
            })
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{TEXT.referralsSection}</Text>
          {customerReferralRows === undefined ? (
            <ActivityIndicator color="#2F6BFF" />
          ) : customerReferralRows.length === 0 ? (
            <Text style={styles.emptyText}>
              {adminReferralSearchEmptyMessage(customerReferralRowsPage.status)}
            </Text>
          ) : (
            customerReferralRows.map((row) => {
              const payload = row.payload as {
                _id: Id<'customerReferrals'>;
                referredUserId?: string;
                referrerUserId?: string;
                status?: string;
              };
              const actionKey = `invalid:${String(payload._id)}`;
              const disabled =
                pendingActionKey === actionKey ||
                isReferralInvalid(payload.status);
              return (
                <View key={row.targetId} style={styles.itemCard}>
                  <Text style={styles.itemLine}>
                    המוזמן: {asString(payload.referredUserId)}
                  </Text>
                  <Text style={styles.itemLine}>
                    המזמין: {asString(payload.referrerUserId)}
                  </Text>
                  <Text style={styles.itemLine}>
                    סטטוס: {asString(payload.status)}
                  </Text>
                  <Pressable
                    disabled={disabled}
                    accessibilityRole="button"
                    accessibilityLabel={TEXT.markInvalid}
                    accessibilityState={{ disabled }}
                    onPress={() =>
                      void runAction(
                        actionKey,
                        async () =>
                          markReferralInvalid({
                            customerReferralId: payload._id,
                            reasonCode: safeReasonCode,
                            reasonNote: safeReasonNote,
                          }),
                        'ההזמנה סומנה כלא תקינה'
                      )
                    }
                    style={({ pressed }) => [
                      styles.actionButton,
                      pressed ? styles.pressed : null,
                      disabled ? styles.actionButtonDisabled : null,
                    ]}
                  >
                    <Text style={styles.actionButtonText}>
                      {TEXT.markInvalid}
                    </Text>
                  </Pressable>
                </View>
              );
            })
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{TEXT.rewardsSection}</Text>
          {rewardRows === undefined ? (
            <ActivityIndicator color="#2F6BFF" />
          ) : rewardRows.length === 0 ? (
            <Text style={styles.emptyText}>
              {adminReferralSearchEmptyMessage(rewardRowsPage.status)}
            </Text>
          ) : (
            rewardRows.map((row) => {
              const payload = row.payload as {
                _id: Id<'referralRewards'>;
                recipientUserId?: string;
                actualRewardType?: string;
                status?: string;
              };
              const actionKey = `revoke:${String(payload._id)}`;
              const disabled =
                pendingActionKey === actionKey ||
                isRewardRevokedOrRedeemed(payload.status);
              return (
                <View key={row.targetId} style={styles.itemCard}>
                  <Text style={styles.itemLine}>
                    מקבל ההטבה: {asString(payload.recipientUserId)}
                  </Text>
                  <Text style={styles.itemLine}>
                    סוג הטבה: {asString(payload.actualRewardType)}
                  </Text>
                  <Text style={styles.itemLine}>
                    סטטוס: {asString(payload.status)}
                  </Text>
                  <Pressable
                    disabled={disabled}
                    accessibilityRole="button"
                    accessibilityLabel={TEXT.revokeReward}
                    accessibilityState={{ disabled }}
                    onPress={() =>
                      void runAction(
                        actionKey,
                        async () =>
                          revokeReferralReward({
                            referralRewardId: payload._id,
                            reasonCode: safeReasonCode,
                            reasonNote: safeReasonNote,
                          }),
                        'ההטבה בוטלה'
                      )
                    }
                    style={({ pressed }) => [
                      styles.actionButton,
                      pressed ? styles.pressed : null,
                      disabled ? styles.actionButtonDisabled : null,
                    ]}
                  >
                    <Text style={styles.actionButtonText}>
                      {TEXT.revokeReward}
                    </Text>
                  </Pressable>
                </View>
              );
            })
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{TEXT.auditSection}</Text>
          {auditRowsPage.status === 'CanLoadMore' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => auditRowsPage.loadMore(80)}
            >
              <Text>טענו רשומות נוספות ביומן</Text>
            </Pressable>
          ) : null}
          {auditRows === undefined ? (
            <ActivityIndicator color="#2F6BFF" />
          ) : auditRows.length === 0 ? (
            <Text style={styles.emptyText}>
              {adminReferralSearchEmptyMessage(auditRowsPage.status)}
            </Text>
          ) : (
            auditRows.map((row: any) => (
              <View key={String(row._id)} style={styles.itemCard}>
                <Text style={styles.itemLine}>
                  מבצע הפעולה: {asString(row.actorAdminUserId)}
                </Text>
                <Text style={styles.itemLine}>
                  פעולה: {asString(row.action)}
                </Text>
                <Text style={styles.itemLine}>
                  סיבה: {asString(row.reasonCode)} / {asString(row.reasonNote)}
                </Text>
                <Text style={styles.itemLine}>
                  זמן: {formatTimestamp(row.createdAt)}
                </Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F2F4F8',
  },
  content: {
    width: '100%',
    maxWidth: 920,
    alignSelf: 'center',
    paddingHorizontal: 18,
    gap: 12,
  },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  loadingText: {
    width: '100%',
    fontSize: 12,
    color: '#475569',
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  header: {
    width: '100%',
  },
  title: {
    flex: 1,
    fontSize: 23,
    lineHeight: 30,
    fontWeight: '900',
    color: '#0F172A',
    textAlign: 'right',
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DFE5EF',
    backgroundColor: '#FFFFFF',
    padding: 12,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '900',
    color: '#111827',
    textAlign: 'right',
  },
  input: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D4DCE8',
    backgroundColor: '#FAFBFD',
    paddingHorizontal: 12,
    textAlign: 'right',
    writingDirection: 'rtl',
    color: '#111827',
    fontWeight: '600',
  },
  codeInput: {
    textAlign: 'center',
    writingDirection: 'auto',
  },
  multilineInput: {
    minHeight: 72,
    textAlignVertical: 'top',
    paddingTop: 10,
  },
  sectionDivider: {
    height: 1,
    marginVertical: 4,
    backgroundColor: '#E2E8F0',
  },
  fieldGroupTitle: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '800',
    color: '#475569',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  emptyText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '600',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  itemCard: {
    borderTopWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 12,
    gap: 3,
  },
  itemLine: {
    fontSize: 12,
    lineHeight: 18,
    color: '#334155',
    fontWeight: '600',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  actionButton: {
    marginTop: 6,
    minWidth: 140,
    minHeight: 44,
    alignSelf: selfEnd,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  actionButtonDisabled: {
    opacity: 0.55,
  },
  actionButtonText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#111827',
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.88,
  },
});
