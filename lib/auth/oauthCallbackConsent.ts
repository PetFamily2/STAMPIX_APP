export function resolveOAuthCallbackConsent(
  entry: string | string[] | undefined,
  legalSource: string | string[] | undefined,
  currentWebTerms: boolean | null | undefined
) {
  // A distinct existing entry cannot be converted to auto-accept by another URL param.
  if (entry === 'existing') {
    if (currentWebTerms === true) return { kind: 'complete' } as const;
    if (currentWebTerms === false) return { kind: 'explicit' } as const;
    return { kind: 'checking' } as const;
  }
  if (entry !== undefined || Array.isArray(legalSource))
    return { kind: 'blocked' } as const;
  if (legalSource === 'signup_google' || legalSource === 'signup_apple')
    return { kind: 'signup', source: legalSource } as const;
  return { kind: 'complete' } as const;
}
