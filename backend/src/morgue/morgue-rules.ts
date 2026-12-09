/** Days charged at the morgue: started days after the free days (pure, tested). */
export function morgueDays(receivedAt: Date, releasedAt: Date) {
  return Math.max(1, Math.ceil((releasedAt.getTime() - receivedAt.getTime()) / 86_400_000));
}

export function morgueFee(days: number, dailyRate: number, freeDays: number) {
  return Math.max(0, days - Math.max(0, freeDays)) * Math.max(0, dailyRate);
}
