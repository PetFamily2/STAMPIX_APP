import { Redirect } from 'expo-router';

/** Existing links open the canonical Web business invite and reward wallet. */
export default function LegacyInviteBusinessEntry() {
  return <Redirect href="/business/referrals" />;
}
