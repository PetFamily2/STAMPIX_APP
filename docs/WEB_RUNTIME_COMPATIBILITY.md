# Supported runtime: StampAix Web/PWA

StampAix ships only the browser bundle. Installing it from an iPhone or
Android browser uses the same Web/PWA release. Mobile layout, safe-area
insets, browser camera/location, explicit browser push, offline behavior,
and browser OAuth remain in scope.

## Intentionally retained

- Expo Router, Metro, React Native Web, NativeWind, safe-area and template
  types are part of the Web renderer. Names such as View, nativeEvent, or
  React Navigation do not imply a store binary.
- Browser checks for Apple mobile and Android/user-agent capabilities are
  used for installation/permission guidance. They are not native SDK calls.
- Base route files keep Expo Router route discovery valid where a Web override
  implements the feature; safe redirects are neither an app-store link nor
  a supported companion application. Shared camera/location fallbacks and
  older protected test fixtures are not evidence of a native release.
- Historical notification rows and billing/audit records remain readable.
  Native provider retirement does not perform a data migration or deletion.

## Notifications after provider retirement

- Supported campaign notifications continue through the browser Web Push
  path, with the existing consent checks and outbox, and through the in-app
  inbox where applicable. There is no Expo endpoint or device SDK enrollment.
- Smart Manager sends to the durable in-app inbox. Old queued native
  Smart Manager recipients can fall back to that inbox, without claiming a
  browser send. It does not yet have a separate Smart Manager Web Push lane.
- A permanent-business-deletion notice that historically depended on native
  push is explicitly recorded as skipped when unsupported. This release does
  not represent it as a sent browser push or make deletion depend on an
  unavailable transport. Existing attempted outcomes remain historical.
