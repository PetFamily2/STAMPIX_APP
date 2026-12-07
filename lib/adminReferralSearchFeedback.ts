type ReferralSearchPageStatus =
  | 'LoadingFirstPage'
  | 'CanLoadMore'
  | 'LoadingMore'
  | 'Exhausted';

/** A sparse filtered page is not proof that the whole search has no matches. */
export function adminReferralSearchEmptyMessage(
  status: ReferralSearchPageStatus
): string {
  switch (status) {
    case 'CanLoadMore':
      return 'אין תוצאות ברשומות שנטענו. אפשר לטעון עוד.';
    case 'LoadingFirstPage':
    case 'LoadingMore':
      return 'טוען רשומות…';
    case 'Exhausted':
      return 'לא נמצאו רשומות.';
  }
}
