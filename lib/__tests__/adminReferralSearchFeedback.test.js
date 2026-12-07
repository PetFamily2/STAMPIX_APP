import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { adminReferralSearchEmptyMessage } from '../adminReferralSearchFeedback';

test('only an exhausted referral search reports a definitive empty result', () => {
  expect(adminReferralSearchEmptyMessage('CanLoadMore')).toContain(
    'אפשר לטעון עוד'
  );
  expect(adminReferralSearchEmptyMessage('LoadingMore')).toBe('טוען רשומות…');
  expect(adminReferralSearchEmptyMessage('Exhausted')).toBe('לא נמצאו רשומות.');
});

test('the referral screen uses continuation-aware feedback for every list', () => {
  const screen = readFileSync(
    new URL('../../screens/AdminReferralsScreen.tsx', import.meta.url),
    'utf8'
  );
  for (const list of [
    'customerLinkRowsPage',
    'customerReferralRowsPage',
    'rewardRowsPage',
    'auditRowsPage',
  ]) {
    expect(screen).toContain(`adminReferralSearchEmptyMessage(${list}`);
  }
});
