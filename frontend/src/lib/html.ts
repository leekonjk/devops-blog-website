/**
 * Removes every "<...>" tag with at least one character between the brackets, in one
 * forward scan. Replaces `text.replace(/<[^>]+>/g, replacement)`, which rescans to the
 * end of the input from every unmatched "<" (ReDoS, SonarQube rule S5852).
 */
export function stripTags(text: string, replacement = ''): string {
  let out = '';
  let i = 0;
  let nextGt = text.indexOf('>');
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt === -1 || nextGt === -1) break;
    if (nextGt <= lt) nextGt = text.indexOf('>', lt + 1);
    if (nextGt === -1) break;
    if (nextGt === lt + 1) {
      out += text.slice(i, lt + 1);
      i = lt + 1;
      continue;
    }
    out += text.slice(i, lt) + replacement;
    i = nextGt + 1;
    nextGt = text.indexOf('>', i);
  }
  return out + text.slice(i);
}
