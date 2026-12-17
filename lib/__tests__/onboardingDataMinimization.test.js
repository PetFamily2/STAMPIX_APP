import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const interests = readFileSync(
  'app/(auth)/onboarding-client-interests.tsx',
  'utf8'
);
const business = readFileSync(
  'app/(auth)/onboarding-business-role.tsx',
  'utf8'
);

test('onboarding events omit age, name lengths and personal preferences', () => {
  for (const screen of [business, interests]) {
    expect(screen).not.toMatch(
      /trackChoice|age_range|name_length|interests_values|benefit_preferences_values/
    );
    expect(screen).toContain('completeStep();');
  }
  expect(business).toContain("trackError('name', 'SAVE_FAILED');");
});

test('interests are optional and the final confirmation step remains', () => {
  expect(interests).not.toContain('canContinue');
  expect(interests).not.toMatch(/<ContinueButton[^>]*disabled/);
  expect(interests).toContain(
    "safePush('/(auth)/onboarding-client-return-motivation')"
  );
  expect(interests).not.toContain('completeCustomerOnboarding');
});

test('business creation does not request or resubmit historic age data', () => {
  expect(business).not.toMatch(/AGE_RANGES|selectedAgeRange/);
  for (const name of ['business-basics', 'create-business', 'preview-card']) {
    const path = 'app/(authenticated)/merchant/onboarding/' + name + '.tsx';
    expect(readFileSync(path, 'utf8')).not.toMatch(/ageRange|ownerAgeRange/);
  }
});
