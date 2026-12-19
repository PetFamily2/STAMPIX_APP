// Verify the emitted Metro call sites, not just the source constants or the
// version label. Both deployment names also occur inside scanner deny lists.
export function verifyWebBuildEnvironment(js, env) {
  const mode = env.EXPO_PUBLIC_APP_ENV;
  if (mode !== 'preview' && mode !== 'production') {
    throw new Error('PWA_BUILD_ENVIRONMENT_REQUIRED');
  }
  const value = (name) =>
    env[name] === undefined ? 'void 0' : JSON.stringify(env[name]);
  const gate = value('EXPO_PUBLIC_PWA_RELEASE_GATE');
  const roles = value('EXPO_PUBLIC_WEB_ROLE_ROUTING');
  const scanner = value('EXPO_PUBLIC_WEB_SCANNER_COMMANDS');
  if (
    !js.includes(`appEnvironment:"${mode}",flag:${roles},releaseGate:${gate}`)
  ) {
    throw new Error('PWA_COMPILED_ROUTING_MISMATCH');
  }
  const calls = [
    ...js.matchAll(
      /environment:"(?:preview|production)",flag:[^,]{1,32},productPreview:[^{}]{0,2048}/g
    ),
  ];
  if (
    !calls.length ||
    calls.some(
      ([call]) =>
        !call.startsWith(`environment:"${mode}",flag:${scanner},`) ||
        !call.includes(`,releaseGate:${gate},`) ||
        !call.includes(
          `,backend:${value('EXPO_PUBLIC_WEB_SCANNER_BACKEND')},`
        ) ||
        !call.includes(
          `,sharedBackend:${value('EXPO_PUBLIC_STAMPAIX_SHARED_BACKEND')},`
        ) ||
        (mode === 'production' &&
          (!env.EXPO_PUBLIC_CONVEX_URL_PROD ||
            !call.includes(`,prodUrl:${value('EXPO_PUBLIC_CONVEX_URL_PROD')}`)))
    )
  )
    throw new Error('PWA_COMPILED_SCANNER_MISMATCH');
}
