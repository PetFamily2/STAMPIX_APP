const KEY = 'stampaix:canonical-web-referral:v1';
const LIFETIME_MS = 60 * 60 * 1000;
const CODE_PATTERN = /^[A-Za-z0-9_-]{8,24}$/;

export function parseCanonicalWebReferral(code: unknown): string | null {
  return typeof code === 'string' && CODE_PATTERN.test(code) ? code : null;
}

function storageKey(userId: string) {
  return `${KEY}:${userId}`;
}

export function storeCanonicalWebReferral(
  userId: string,
  code: string
): boolean {
  if (!userId || !parseCanonicalWebReferral(code)) return false;
  try {
    window.sessionStorage.setItem(
      storageKey(userId),
      JSON.stringify({ userId, code, expiresAt: Date.now() + LIFETIME_MS })
    );
    return true;
  } catch {
    return false;
  }
}

export function readCanonicalWebReferral(userId: string): string | null {
  if (!userId) return null;
  try {
    const value = JSON.parse(
      window.sessionStorage.getItem(storageKey(userId)) ?? 'null'
    );
    if (
      value?.userId !== userId ||
      !Number.isFinite(value.expiresAt) ||
      value.expiresAt <= Date.now()
    )
      return null;
    return parseCanonicalWebReferral(value.code);
  } catch {
    return null;
  }
}

export function clearCanonicalWebReferral(userId: string): void {
  try {
    window.sessionStorage.removeItem(storageKey(userId));
  } catch {
    // Same-tab storage is optional; never block the regular onboarding action.
  }
}
