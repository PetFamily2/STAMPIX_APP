export const DAILY_PRICE_NOTE =
  'המחיר ליום הוא ממוצע להמחשה בלבד. החיוב מתבצע לפי תקופת המנוי שנבחרה.';

export function estimatedDailyPrice(
  amount: number,
  period: 'monthly' | 'yearly'
) {
  const annualizedAmount = period === 'monthly' ? amount * 12 : amount;
  return (annualizedAmount / 365).toFixed(2);
}
