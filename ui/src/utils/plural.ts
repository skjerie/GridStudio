/** Russian counting: 1 прибор, 2 прибора, 5 приборов. */
export function plural(n: number, one: string, few: string, many: string): string {
  const tens = n % 100;
  const ones = n % 10;
  if (tens >= 11 && tens <= 14) return many;
  if (ones === 1) return one;
  return ones >= 2 && ones <= 4 ? few : many;
}

export const headsWord = (n: number) => plural(n, "прибор", "прибора", "приборов");
export const elementsWord = (n: number) => plural(n, "секция", "секции", "секций");
