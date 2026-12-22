import AsyncStorage from '@react-native-async-storage/async-storage';

const PENDING_REFERRAL_CODE_KEY = 'stampaix.pending_business_referral_code';

export async function persistPendingReferralCode(code: string) {
  const normalized = code.trim();
  if (!normalized) {
    return;
  }
  await AsyncStorage.setItem(PENDING_REFERRAL_CODE_KEY, normalized);
}

export async function readPendingReferralCode() {
  return (await AsyncStorage.getItem(PENDING_REFERRAL_CODE_KEY)) ?? '';
}

export async function clearPendingReferralCode() {
  await AsyncStorage.removeItem(PENDING_REFERRAL_CODE_KEY);
}
