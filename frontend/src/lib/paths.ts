/**
 * Removes leading and trailing slashes in linear time.
 * Replaces `value.replace(/^\/+|\/+$/g, '')`, whose `\/+$` branch backtracks
 * quadratically on long runs of slashes (ReDoS, SonarQube rule S5852).
 */
export function trimSlashes(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === '/') start++;
  while (end > start && value[end - 1] === '/') end--;
  return value.slice(start, end);
}
