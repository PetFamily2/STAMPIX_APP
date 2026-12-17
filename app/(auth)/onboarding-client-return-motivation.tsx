import { useMutation } from 'convex/react';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ContinueButton } from '@/components/ContinueButton';
import { OnboardingProgress } from '@/components/OnboardingProgress';
import { StandaloneBackTitleHeader } from '@/components/StandaloneBackTitleHeader';
import { AppText as Text } from '@/components/ui/AppText';
import { api } from '@/convex/_generated/api';
import { ANALYTICS_EVENTS } from '@/lib/analytics/events';
import { webBody, webPage, webTitle } from '@/lib/design/webProductChrome';
import { safeBack } from '@/lib/navigation';
import { useOnboardingTracking } from '@/lib/onboarding/useOnboardingTracking';

const TEXT = {
  title: 'הארנק מוכן',
  description: 'אפשר לצבור חותמות ולשמור הטבות.',
  note: 'הרשאות רק כשצריך.',
  continue: 'כניסה לארנק',
};

const COMPLETION_ERROR =
  'לא הצלחנו להשלים את ההצטרפות. אפשר לנסות שוב בלי לאבד את הפרטים.';

export default function OnboardingReturnMotivationScreen() {
  const router = useRouter();
  const completeCustomerOnboarding = useMutation(
    api.users.completeCustomerOnboarding
  );
  const submitting = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completionError, setCompletionError] = useState('');
  const { completeStep, trackContinue, trackEvent } = useOnboardingTracking({
    screen: 'onboarding_client_return_motivation',
    role: 'client',
  });

  const handleContinue = async () => {
    if (submitting.current) {
      return;
    }
    submitting.current = true;
    setIsSubmitting(true);
    setCompletionError('');
    try {
      trackContinue();
      await completeCustomerOnboarding({});
      completeStep();
      trackEvent(ANALYTICS_EVENTS.onboardingCompleted, { role: 'client' });
      router.replace('/(authenticated)/(customer)/wallet');
    } catch {
      submitting.current = false;
      setCompletionError(COMPLETION_ERROR);
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <StandaloneBackTitleHeader
          title={TEXT.title}
          subtitle={TEXT.description}
          onBackPress={() => safeBack('/(auth)/onboarding-client-interests')}
          leftAccessory={<OnboardingProgress total={3} current={3} />}
          style={styles.header}
          titleStyle={styles.title}
          subtitleStyle={styles.description}
        />
        <Text style={styles.note}>{TEXT.note}</Text>
        {completionError ? (
          <Text style={styles.errorText}>{completionError}</Text>
        ) : null}

        <View style={styles.footer}>
          <ContinueButton
            onPress={() => void handleContinue()}
            disabled={isSubmitting}
            label={TEXT.continue}
          />
        </View>
      </View>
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
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
  },
  header: {
    marginBottom: 0,
  },
  title: {
    fontSize: 24,
    fontWeight: '900',
    color: '#111827',
    textAlign: 'right',
    marginBottom: 8,
    lineHeight: 30,
    ...webTitle,
  },
  description: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6b7280',
    textAlign: 'right',
    lineHeight: 21,
    ...webBody,
  },
  note: {
    marginTop: 14,
    paddingHorizontal: 2,
    paddingVertical: 4,
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
    textAlign: 'right',
    lineHeight: 19,
  },
  errorText: {
    marginTop: 12,
    fontSize: 13,
    fontWeight: '700',
    color: '#B91C1C',
    textAlign: 'right',
    writingDirection: 'rtl',
    lineHeight: 20,
  },
  footer: {
    marginTop: 'auto',
  },
  buttonActive: {
    backgroundColor: '#2563eb',
    borderRadius: 999,
    paddingHorizontal: 40,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 30,
    elevation: 8,
  },
  buttonInactive: {
    backgroundColor: '#e5e7eb',
    borderRadius: 999,
    paddingHorizontal: 40,
    paddingVertical: 16,
    alignItems: 'center',
  },
  buttonTextActive: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
  },
  buttonTextInactive: {
    fontSize: 18,
    fontWeight: '700',
    color: '#6b7280',
  },
});
