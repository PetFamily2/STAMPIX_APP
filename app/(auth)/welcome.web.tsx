import { useRouter } from 'expo-router';
import { WelcomeContent } from '@/components/public-web/WelcomeContent';
import { isManualQaClientEnabled } from '@/lib/auth/useManualQaAccess';
import { useOnboardingTracking } from '@/lib/onboarding/useOnboardingTracking';

export default function WebWelcomeScreen() {
  const router = useRouter();
  const { completeStep, trackContinue } = useOnboardingTracking({
    screen: 'welcome',
  });
  return (
    <WelcomeContent
      manualQa={isManualQaClientEnabled()}
      onNavigate={(event, href) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        if (href === '/sign-up') {
          // Keep the native link working in the installed PWA, even if SPA navigation stalls.
          trackContinue();
          completeStep();
          return;
        }
        if (href === '/sign-up-email') return;
        event.preventDefault();
        router.push(href);
      }}
    />
  );
}
