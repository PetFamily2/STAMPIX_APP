// Existing identities and existing businesses never pass through this gate.
export function assertRegistrationOpen(
  env: Partial<Record<string, string | undefined>> = process.env
) {
  // During migration the legacy flag may veto, never grant, registration.
  const legacy = env.STAMPAIX_PUBLIC_SIGNUP;
  if (legacy !== undefined && legacy !== 'true') {
    throw new Error('REGISTRATION_CLOSED');
  }
  const mode = env.STAMPAIX_REGISTRATION;
  if (mode === 'open') return;
  if (mode === undefined) {
    const url = env.CONVEX_CLOUD_URL;
    if (url === 'https://utmost-fennec-280.convex.cloud') return;
    if (!url && env.NODE_ENV === 'test' && !env.CONVEX_DEPLOYMENT) return;
  }
  throw new Error('REGISTRATION_CLOSED');
}
