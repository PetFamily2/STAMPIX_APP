import { Redirect } from 'expo-router';

export default function MarketingActivationScreen() {
  return <Redirect href="/(authenticated)/merchant/onboarding" />;
}
