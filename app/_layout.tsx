import { ConvexAuthProvider } from '@convex-dev/auth/react';
import { ConvexReactClient } from 'convex/react';
import { Slot } from 'expo-router';
import React from 'react';
import { Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import '../global.css';

import PwaRuntime from '@/components/PwaRuntime';
import WebAlertHost from '@/components/WebAlertHost';
import WebProductFrame from '@/components/WebProductFrame';
import WebPushLifecycle from '@/components/WebPushLifecycle';
import { ActiveBusinessProvider } from '@/contexts/ActiveBusinessContext';
import { AppModeProvider } from '@/contexts/AppModeContext';
import { OnboardingProvider } from '@/contexts/OnboardingContext';
import * as UserCtx from '@/contexts/UserContext';
import { getConvexAuthProviderStorageProps } from '@/lib/auth/authStorage';
import { disposeFeedbackAudioPlayers } from '@/lib/feedback';
import { retainRtlArchitectureMarker } from '@/lib/rtl';
import { getConvexUrl } from '@/utils/convexConfig';

// StampAix uses manual RTL helpers from lib/rtl.ts to avoid double inversion
// between native RTL and explicit row-reverse layout.
retainRtlArchitectureMarker();

const convexUrl = getConvexUrl();
const convex = new ConvexReactClient(convexUrl);
const convexAuthStorageProps = getConvexAuthProviderStorageProps();

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(_error: Error, _info: unknown) {
    // Error already shown in render
  }

  render() {
    if (this.state.error) {
      return (
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: '#F5F7FB',
            padding: 24,
          }}
        >
          <Text
            accessibilityRole="alert"
            style={{
              color: '#172033',
              fontSize: 16,
              textAlign: 'center',
              maxWidth: 480,
              lineHeight: 26,
            }}
          >
            לא הצלחנו לטעון את המסך. אפשר לרענן כשאין פעולה ממתינה.
          </Text>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function RootLayout() {
  React.useEffect(
    () => () => {
      disposeFeedbackAudioPlayers();
    },
    []
  );

  return (
    <SafeAreaProvider>
      <ConvexAuthProvider
        client={convex}
        storageNamespace={convexAuthStorageProps.storageNamespace}
      >
        <UserCtx.UserProvider>
          <ActiveBusinessProvider>
            <AppModeProvider>
              <OnboardingProvider>
                <RootErrorBoundary>
                  <WebAlertHost />
                  <WebPushLifecycle />
                  <PwaRuntime />
                  <WebProductFrame>
                    <Slot />
                  </WebProductFrame>
                </RootErrorBoundary>
              </OnboardingProvider>
            </AppModeProvider>
          </ActiveBusinessProvider>
        </UserCtx.UserProvider>
      </ConvexAuthProvider>
    </SafeAreaProvider>
  );
}
