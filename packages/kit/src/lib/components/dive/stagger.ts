/**
 * Per-item delay for a staggered reveal that never takes longer than `budgetMs`
 * from the first item to the last, however many items there are.
 */
export function staggerFor(count: number, budgetMs = 400, maxMs = 25): number {
  if (count <= 1) return maxMs;
  return Math.min(maxMs, Math.floor((budgetMs / (count - 1)) * 10) / 10);
}
