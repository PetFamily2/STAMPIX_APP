const PAGE_SIZE = 50;

export function pageOfCustomers<T>(rows: readonly T[], requestedIndex: number) {
  const last = Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1);
  const index = Number.isSafeInteger(requestedIndex)
    ? Math.min(last, Math.max(0, requestedIndex))
    : 0;
  const start = index * PAGE_SIZE;
  const end = Math.min(rows.length, start + PAGE_SIZE);
  return {
    index,
    start,
    end,
    hasNext: index < last,
    rows: rows.slice(start, end),
  };
}
export function customerCounts(
  rows: readonly { customerState?: string | null }[]
) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = row.customerState;
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}
