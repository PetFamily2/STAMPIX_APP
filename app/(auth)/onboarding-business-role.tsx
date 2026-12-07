import { usePreventRemove } from '@react-navigation/native';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBusinessWebUnsavedChanges } from '@/components/business-web/BusinessWebRouteContext';
import { ContinueButton } from '@/components/ContinueButton';
import { OnboardingProgress } from '@/components/OnboardingProgress';
import { StandaloneBackTitleHeader } from '@/components/StandaloneBackTitleHeader';
import { AppText as Text } from '@/components/ui/AppText';
import { PaintedPressable as Pressable } from '@/components/ui/PaintedPressable';
import { useAppMode } from '@/contexts/AppModeContext';
import { useOnboarding } from '@/contexts/OnboardingContext';
import { api } from '@/convex/_generated/api';
import { Alert } from '@/lib/alert';
import {
  webAccentFill,
  webBody,
  webField,
  webInputTypography,
  webLabel,
  webPage,
  webTitle,
} from '@/lib/design/webProductChrome';
import { safeDismissTo, safePush } from '@/lib/navigation';
import {
  BUSINESS_ONBOARDING_PROGRESS,
  BUSINESS_ONBOARDING_ROUTES,
  BUSINESS_ONBOARDING_TOTAL_STEPS,
} from '@/lib/onboarding/businessOnboardingFlow';
import { clearCanonicalWebReferral } from '@/lib/onboarding/canonicalWebReferral';
import { useBusinessOnboardingDraftPersistence } from '@/lib/onboarding/useBusinessOnboardingDraftPersistence';
import { useOnboardingTracking } from '@/lib/onboarding/useOnboardingTracking';
import { flexDirection } from '@/lib/rtl';

type AgeRangeId =
  | '18-24'
  | '25-34'
  | '35-44'
  | '45-54'
  | '55+'
  | 'not_specified';

const TEXT = {
  title: 'נעים להכיר - כמה פרטים קצרים',
  subtitle: 'זה עוזר לנו להתאים את ההדרכה וההצעות אליך',
  firstNameLabel: 'שם פרטי',
  firstNamePlaceholder: 'שם פרטי',
  lastNameLabel: 'שם משפחה',
  lastNamePlaceholder: 'שם משפחה',
  ageLabel: 'טווח גילאים',
  saveErrorTitle: 'שגיאה בשמירה',
  saveErrorMessage: 'לא הצלחנו לשמור את השם נסו שוב',
  exitTitle: 'לצאת מהקמת העסק?',
  exitMessage: 'נשמור לך את ההתקדמות ותוכל/י לחזור לזה כל זמן.',
  exitConfirm: 'לשמור ולצאת',
  exitCancel: 'המשך עריכה',
  exitFailed: 'לא הצלחנו לשמור את הטיוטה. נסו שוב.',
};

const AGE_RANGES: Array<{ id: AgeRangeId; label: string }> = [
  { id: '18-24', label: '18-24' },
  { id: '25-34', label: '25-34' },
  { id: '35-44', label: '35-44' },
  { id: '45-54', label: '45-54' },
  { id: '55+', label: '+55' },
  { id: 'not_specified', label: 'לא מציין' },
];

const SETUP_COPY = {
  title: 'פרטים אחרונים לפני שמקימים עסק',
  subtitle: 'נשתמש בפרטים האלה לניהול החשבון ולהתאמה ראשונית של ההמלצות',
  firstNameLabel: 'שם פרטי',
  firstNamePlaceholder: 'שם פרטי',
  lastNameLabel: 'שם משפחה',
  lastNamePlaceholder: 'שם משפחה',
  ageLabel: 'טווח גילאים',
  continue: 'המשך להקמת העסק',
  saveErrorTitle: 'שגיאה בשמירה',
  saveErrorMessage: 'לא הצלחנו לשמור את השם. נסו שוב.',
  exitTitle: 'לצאת מהקמת העסק?',
  exitMessage: 'נשמור לך את ההתקדמות ואפשר לחזור לכאן בהמשך.',
  exitConfirm: 'לשמור ולצאת',
  exitCancel: 'המשך עריכה',
  exitFailed: 'לא הצלחנו לשמור את הטיוטה. נסו שוב.',
};

function splitFullName(fullName?: string | null) {
  if (!fullName) {
    return { firstName: '', lastName: '' };
  }

  const parts = fullName
    .trim()
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return { firstName: '', lastName: '' };
  }

  if (parts.length === 1) {
    return { firstName: parts[0], lastName: '' };
  }

  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

function normalizeName(value?: string | null) {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim().replace(/\s+/g, ' ');
}

export default function OnboardingBusinessRoleScreen() {
  const { isAuthenticated } = useConvexAuth();
  const user = useQuery(api.users.getCurrentUser);
  const setMyName = useMutation(api.users.setMyName);
  const setActiveMode = useMutation(api.users.setActiveMode);
  const { setAppMode } = useAppMode();
  const { businessOnboardingDraft, setBusinessOnboardingDraft } =
    useOnboarding();
  const { saveStep } = useBusinessOnboardingDraftPersistence();
  const firstName = businessOnboardingDraft.firstName;
  const lastName = businessOnboardingDraft.lastName;
  const selectedAgeRange =
    businessOnboardingDraft.ageRange as AgeRangeId | null;
  const setFirstName = useCallback(
    (value: string) => {
      setBusinessOnboardingDraft((prev) => ({ ...prev, firstName: value }));
    },
    [setBusinessOnboardingDraft]
  );
  const setLastName = useCallback(
    (value: string) => {
      setBusinessOnboardingDraft((prev) => ({ ...prev, lastName: value }));
    },
    [setBusinessOnboardingDraft]
  );
  const setSelectedAgeRange = useCallback(
    (value: AgeRangeId | null) => {
      setBusinessOnboardingDraft((prev) => ({ ...prev, ageRange: value }));
    },
    [setBusinessOnboardingDraft]
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const didPrefillRef = useRef(false);
  const originalName = useRef<{
    userId: string;
    firstName: string;
    lastName: string;
  } | null>(null);
  const saving = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [exitConfirmed, setExitConfirmed] = useState(false);
  useBusinessWebUnsavedChanges(
    Platform.OS === 'web' && dirty && !exitConfirmed
  );
  useEffect(() => {
    if (exitConfirmed) safeDismissTo('/(authenticated)/(customer)/settings');
  }, [exitConfirmed]);
  const didSyncStepRef = useRef(false);
  const lastNameInputRef = useRef<TextInput>(null);

  const { completeStep, trackChoice, trackContinue, trackError } =
    useOnboardingTracking({
      screen: 'onboarding_business_role',
      role: 'business',
    });

  useEffect(() => {
    if (didSyncStepRef.current) {
      return;
    }
    didSyncStepRef.current = true;
    void saveStep({ step: 'role', progressOnly: true }).catch(() => {});
  }, [saveStep]);

  useEffect(() => {
    if (!user || didPrefillRef.current) {
      return;
    }
    originalName.current = {
      userId: user._id,
      firstName: user.firstName?.trim() ?? '',
      lastName: user.lastName?.trim() ?? '',
    };
    if (firstName.trim().length > 0 || lastName.trim().length > 0) {
      didPrefillRef.current = true;
      return;
    }

    const fallbackFromFullName = splitFullName(user.fullName);
    const nextFirstName =
      normalizeName(user.firstName) ||
      normalizeName(fallbackFromFullName.firstName);
    const nextLastName =
      normalizeName(user.lastName) ||
      normalizeName(fallbackFromFullName.lastName);

    if (nextFirstName) {
      setFirstName(nextFirstName);
    }
    if (nextLastName) {
      setLastName(nextLastName);
    }

    didPrefillRef.current = true;
  }, [firstName, lastName, setFirstName, setLastName, user]);

  const canContinue = useMemo(
    () =>
      firstName.trim().length > 0 &&
      lastName.trim().length > 0 &&
      selectedAgeRange !== null,
    [firstName, lastName, selectedAgeRange]
  );

  const handleLeave = async () => {
    if (isLeaving || isSubmitting) {
      return;
    }

    setIsLeaving(true);
    try {
      await saveStep({ step: 'role', status: 'paused' });
      if (Platform.OS === 'web' && user) clearCanonicalWebReferral(user._id);
      await setAppMode('customer');
      setExitConfirmed(true);
      void setActiveMode({ mode: 'customer' }).catch(async () => {
        await setAppMode('business');
        Alert.alert(SETUP_COPY.saveErrorTitle, SETUP_COPY.exitFailed);
      });
    } catch {
      Alert.alert(SETUP_COPY.saveErrorTitle, SETUP_COPY.exitFailed);
    } finally {
      setIsLeaving(false);
    }
  };

  const handleExitIntent = () => {
    if (isLeaving || isSubmitting) {
      return;
    }

    Alert.alert(SETUP_COPY.exitTitle, SETUP_COPY.exitMessage, [
      { text: SETUP_COPY.exitCancel, style: 'cancel' },
      {
        text: SETUP_COPY.exitConfirm,
        style: 'destructive',
        onPress: () => {
          void handleLeave();
        },
      },
    ]);
  };

  usePreventRemove(dirty && !exitConfirmed, () => handleExitIntent());

  const handleContinue = async () => {
    if (!canContinue || saving.current || isLeaving || !selectedAgeRange) {
      return;
    }

    const normalizedFirstName = normalizeName(firstName);
    const normalizedLastName = normalizeName(lastName);

    if (!normalizedFirstName || !normalizedLastName) {
      return;
    }

    const baseline = originalName.current;
    if (
      isAuthenticated &&
      (!user || !baseline || baseline.userId !== user._id)
    ) {
      Alert.alert('החשבון השתנה', 'חזרו לחשבון המקורי כדי לשמור את הטיוטה.');
      return;
    }

    saving.current = true;
    setIsSubmitting(true);
    trackContinue();
    try {
      if (isAuthenticated && baseline) {
        await setMyName({
          firstName: normalizedFirstName,
          lastName: normalizedLastName,
          expectedName: {
            firstName: baseline.firstName,
            lastName: baseline.lastName,
          },
        });
      }
      try {
        await saveStep({ step: 'role' });
      } catch {
        // Keep onboarding flow moving even if draft persistence fails.
      }

      completeStep({
        age_range: selectedAgeRange,
        first_name_length: normalizedFirstName.length,
        last_name_length: normalizedLastName.length,
      });
      setDirty(false);
      safePush(BUSINESS_ONBOARDING_ROUTES.businessBasics);
    } catch (error) {
      const data = (
        error as {
          data?: {
            code?: string;
            current?: { firstName: string; lastName: string };
          };
        }
      )?.data;
      if (baseline && data?.code === 'ACCOUNT_NAME_CONFLICT' && data.current) {
        const current = data.current;
        Alert.alert(
          'השם השתנה במכשיר אחר',
          'הטיוטה נשמרה. אפשר להמשיך לערוך או לטעון את השם העדכני.',
          [
            { text: 'המשך עריכה', style: 'cancel' },
            {
              text: 'טעינת השם העדכני',
              onPress: () => {
                originalName.current = { userId: baseline.userId, ...current };
                setFirstName(current.firstName);
                setLastName(current.lastName);
              },
            },
          ]
        );
        return;
      }
      trackError('name', 'SAVE_FAILED', { age_range: selectedAgeRange });
      Alert.alert(SETUP_COPY.saveErrorTitle, SETUP_COPY.saveErrorMessage);
    } finally {
      saving.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <StandaloneBackTitleHeader
          title={SETUP_COPY.title}
          subtitle={SETUP_COPY.subtitle}
          onBackPress={handleExitIntent}
          leftAccessory={
            <View style={styles.headerActions}>
              <Pressable
                onPress={handleExitIntent}
                disabled={isLeaving || isSubmitting}
                accessibilityRole="button"
                accessibilityLabel={SETUP_COPY.exitConfirm}
                style={({ pressed }) => [
                  styles.closeButton,
                  pressed ? styles.closeButtonPressed : null,
                  isLeaving || isSubmitting ? styles.closeButtonDisabled : null,
                ]}
              >
                <View style={styles.closeButtonVisual}>
                  <Text style={styles.closeButtonText}>X</Text>
                </View>
              </Pressable>
              <OnboardingProgress
                total={BUSINESS_ONBOARDING_TOTAL_STEPS}
                current={BUSINESS_ONBOARDING_PROGRESS.role}
              />
            </View>
          }
          style={styles.header}
          titleStyle={styles.title}
          subtitleStyle={styles.subtitle}
        />

        <View style={styles.form}>
          <View>
            <Text style={styles.inputLabel}>{SETUP_COPY.firstNameLabel}</Text>
            <TextInput
              value={firstName}
              onChangeText={(value) => {
                setDirty(true);
                setFirstName(value);
              }}
              placeholder={SETUP_COPY.firstNamePlaceholder}
              placeholderTextColor="#B4BBC8"
              autoCapitalize="words"
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => lastNameInputRef.current?.focus()}
              style={styles.input}
              textAlign="right"
              accessibilityLabel={SETUP_COPY.firstNameLabel}
            />
          </View>

          <View>
            <Text style={styles.inputLabel}>{SETUP_COPY.lastNameLabel}</Text>
            <TextInput
              ref={lastNameInputRef}
              value={lastName}
              onChangeText={(value) => {
                setDirty(true);
                setLastName(value);
              }}
              placeholder={SETUP_COPY.lastNamePlaceholder}
              placeholderTextColor="#B4BBC8"
              autoCapitalize="words"
              returnKeyType="done"
              style={styles.input}
              textAlign="right"
              accessibilityLabel={SETUP_COPY.lastNameLabel}
            />
          </View>
        </View>

        <View style={styles.ageSection}>
          <Text style={styles.inputLabel}>{SETUP_COPY.ageLabel}</Text>
          <View style={styles.ageGrid}>
            {AGE_RANGES.map((range) => {
              const isSelected = selectedAgeRange === range.id;
              return (
                <Pressable
                  key={range.id}
                  onPress={() => {
                    setDirty(true);
                    setSelectedAgeRange(range.id);
                    trackChoice('age_range', range.id);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  style={styles.agePressable}
                >
                  <View
                    style={[
                      styles.ageChip,
                      isSelected ? styles.ageChipSelected : styles.ageChipIdle,
                    ]}
                  >
                    <Text
                      style={[
                        styles.ageChipText,
                        isSelected
                          ? styles.ageChipTextSelected
                          : styles.ageChipTextIdle,
                      ]}
                    >
                      {range.label}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.footer}>
          <ContinueButton
            onPress={() => {
              void handleContinue();
            }}
            disabled={!canContinue || isSubmitting || isLeaving}
            label={SETUP_COPY.continue}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FBFAF7',
    ...webPage,
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 32,
  },
  header: {
    marginBottom: 12,
  },
  headerActions: {
    flexDirection: flexDirection.row,
    alignItems: 'center',
    gap: 10,
  },
  closeButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonVisual: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonPressed: {
    opacity: 0.86,
  },
  closeButtonDisabled: {
    opacity: 0.55,
  },
  closeButtonText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#334155',
  },
  title: {
    fontSize: 24,
    fontWeight: '900',
    color: '#111827',
    textAlign: 'right',
    marginBottom: 8,
    ...webTitle,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6b7280',
    textAlign: 'right',
    lineHeight: 20,
    ...webBody,
  },
  form: {
    marginTop: 20,
    gap: 12,
  },
  inputLabel: {
    marginBottom: 6,
    fontSize: 12,
    fontWeight: '700',
    color: '#6b7280',
    textAlign: 'right',
    writingDirection: 'rtl',
    ...webLabel,
  },
  input: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
    writingDirection: 'rtl',
    ...webField,
    ...webInputTypography,
  },
  ageSection: {
    marginTop: 20,
  },
  ageGrid: {
    flexDirection: flexDirection.row,
    flexWrap: 'wrap',
    columnGap: 8,
    rowGap: 8,
    justifyContent: 'space-between',
  },
  agePressable: {
    width: '31%',
  },
  ageChip: {
    minHeight: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  ageChipIdle: {
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
  },
  ageChipSelected: {
    backgroundColor: '#2F66E8',
    borderColor: '#2F66E8',
    ...webAccentFill,
  },
  ageChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  ageChipTextIdle: {
    color: '#9AA4B8',
  },
  ageChipTextSelected: {
    color: '#FFFFFF',
  },
  footer: {
    marginTop: 'auto',
  },
});
