import { describe, expect, test } from 'bun:test';

import { isStoredRecommendationCurrentForProgramState } from '../aiRecommendations';

describe('stored business recommendation freshness', () => {
  test('hides a pre-onboarding no-card recommendation after a card is active', () => {
    expect(
      isStoredRecommendationCurrentForProgramState({
        stateKey: 'NO_ACTIVE_PROGRAM',
        hasActiveProgram: true,
      })
    ).toBe(false);
  });

  test('keeps the no-card recommendation while no card is active', () => {
    expect(
      isStoredRecommendationCurrentForProgramState({
        stateKey: 'NO_ACTIVE_PROGRAM',
        hasActiveProgram: false,
      })
    ).toBe(true);
  });

  test('does not suppress unrelated stored recommendations', () => {
    expect(
      isStoredRecommendationCurrentForProgramState({
        stateKey: 'LOW_BEHAVIORAL_SIGNAL',
        hasActiveProgram: true,
      })
    ).toBe(true);
  });
});

test('stored second-card recommendation expires after another card is published', () => {
  expect(
    isStoredRecommendationCurrentForProgramState({
      stateKey: 'SECOND_PROGRAM_OPPORTUNITY',
      hasActiveProgram: true,
      activeProgramCount: 2,
    })
  ).toBe(false);
  expect(
    isStoredRecommendationCurrentForProgramState({
      stateKey: 'SECOND_PROGRAM_OPPORTUNITY',
      hasActiveProgram: true,
      activeProgramCount: 1,
    })
  ).toBe(true);
});

test('stored campaign and reward actions require an active program', () => {
  for (const stateKey of [
    'INACTIVE_CUSTOMERS_HIGH',
    'NO_WELCOME_CAMPAIGN',
    'LOW_FEATURE_ADOPTION',
    'CUSTOMERS_CLOSE_TO_REWARD_HIGH',
  ]) {
    expect(
      isStoredRecommendationCurrentForProgramState({
        stateKey,
        hasActiveProgram: false,
      })
    ).toBe(false);
  }
});
