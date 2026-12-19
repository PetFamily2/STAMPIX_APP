import { expect, test } from 'bun:test';
import { customerCounts, pageOfCustomers } from '../customers/customerPage';

test('10001 rows stay reachable once in pages of at most 50', () => {
  const rows = Array.from({ length: 10001 }, (_, i) => ({
    i,
    customerState: i % 2 ? 'NEW' : 'ACTIVE',
  }));
  const ids = [];
  for (let n = 0; n < 250; n++) {
    const p = pageOfCustomers(rows, n);
    expect(p.rows.length).toBeLessThanOrEqual(50);
    ids.push(...p.rows.map((row) => row.i));
    if (!p.hasNext) break;
  }
  expect(ids).toEqual(rows.map((row) => row.i));
  expect(customerCounts(rows).get('NEW')).toBe(5000);
  expect(pageOfCustomers(rows.slice(0, 7), 200)).toMatchObject({
    index: 0,
    end: 7,
    hasNext: false,
  });
  expect(pageOfCustomers([], 5).rows).toEqual([]);
});
