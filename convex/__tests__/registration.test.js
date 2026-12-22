import { expect, test } from 'bun:test';
import { assertRegistrationOpen } from '../lib/registration';

test('registration defaults closed outside the approved DEV deployment', () => {
  for (const url of [undefined, 'https://example.convex.cloud']) {
    expect(() => assertRegistrationOpen({ CONVEX_CLOUD_URL: url })).toThrow(
      'REGISTRATION_CLOSED'
    );
  }
});

test('only explicit open enables registration on an unknown deployment', () => {
  for (const mode of ['true', 'OPEN', 'closed', '']) {
    expect(() =>
      assertRegistrationOpen({ STAMPAIX_REGISTRATION: mode })
    ).toThrow('REGISTRATION_CLOSED');
  }
  assertRegistrationOpen({ STAMPAIX_REGISTRATION: 'open' });
});

test('DEV can be closed explicitly', () => {
  const env = { CONVEX_CLOUD_URL: 'https://utmost-fennec-280.convex.cloud' };
  assertRegistrationOpen(env);
  expect(() =>
    assertRegistrationOpen({ ...env, STAMPAIX_REGISTRATION: 'closed' })
  ).toThrow('REGISTRATION_CLOSED');
});

test('legacy registration settings cannot open a closed deployment', () => {
  for (const legacy of ['false', '0', 'closed', '', 'unknown']) {
    expect(() =>
      assertRegistrationOpen({
        STAMPAIX_PUBLIC_SIGNUP: legacy,
        STAMPAIX_REGISTRATION: 'open',
      })
    ).toThrow('REGISTRATION_CLOSED');
  }
  expect(() =>
    assertRegistrationOpen({ STAMPAIX_PUBLIC_SIGNUP: 'true' })
  ).toThrow('REGISTRATION_CLOSED');
  assertRegistrationOpen({
    STAMPAIX_REGISTRATION: 'open',
    STAMPAIX_PUBLIC_SIGNUP: 'true',
  });
});
