/** Picks between two keys of the list, in the direction of the swipe, added to what was picked before it. */
export function swipePick(order: readonly number[], before: readonly number[], from: number, to: number): number[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return [...before];
  const range = a <= b ? order.slice(a, b + 1) : order.slice(b, a + 1).reverse();
  const have = new Set(before);
  return [...before, ...range.filter((n) => !have.has(n))];
}

/** "12-40" typed into the search means heads from 12 to 40. */
export function headRange(query: string): [number, number] | null {
  const m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(query.trim());
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a <= b ? [a, b] : [b, a];
}
