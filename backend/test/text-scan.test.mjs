import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  countHeadingLines,
  elementContents,
  findGoAnchorTags,
  findLinkHref,
  findQuestionHeadings,
  isValidEmail,
  quotedAttrValues,
  relHasSponsoredNofollow,
  splitFrontmatter,
  splitLines,
  stripTags,
  stripTrailingTitleSuffix,
  trimTrailingSlashes,
} from '../src/text-scan.mjs';

// Each helper replaced a regular expression that could backtrack heavily (ReDoS). These
// tests pin the behaviour to what the original expression returned and check that
// hostile input finishes quickly.

const ORIGINAL = {
  trailing: (s) => s.replace(/\/+$/, ''),
  email: (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s),
  suffix: (s) => s.replace(/\s*[|–—-]\s*[^|–—-]+$/, ''),
  tags: (s) => s.replace(/<[^>]+>/g, ' '),
  items: (s) => [...s.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((m) => m[1]),
  front: (s) => {
    const m = s.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    return m ? { yaml: m[1], body: m[2] } : null;
  },
};

function randomStrings(alphabet, count, maxLen) {
  const out = [];
  let seed = 42;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < count; i++) {
    const len = Math.floor(next() * maxLen);
    let s = '';
    for (let j = 0; j < len; j++) s += alphabet[Math.floor(next() * alphabet.length)];
    out.push(s);
  }
  return out;
}

describe('equivalence with the replaced regular expressions', () => {
  const samples = randomStrings(['a', ' ', '/', '@', '.', '-', '|', '<', '>', 'i', 't', 'e', 'm', '\n', '\r'], 5000, 16);
  const xmlSamples = randomStrings(['<item>', '</item>', '<itemx>', '<ITEM a="1">', 'text', ' ', '<'], 3000, 8);
  const fmSamples = randomStrings(['---\n', '---\r\n', '\n---', 'title: x', '\n', 'body'], 3000, 6);

  it('trimTrailingSlashes', () => samples.forEach((s) => assert.equal(trimTrailingSlashes(s), ORIGINAL.trailing(s))));
  it('isValidEmail', () => samples.forEach((s) => assert.equal(isValidEmail(s), ORIGINAL.email(s), s)));
  it('stripTrailingTitleSuffix', () => samples.forEach((s) => assert.equal(stripTrailingTitleSuffix(s), ORIGINAL.suffix(s))));
  it('stripTags', () => samples.forEach((s) => assert.equal(stripTags(s, ' '), ORIGINAL.tags(s))));
  it('elementContents', () => xmlSamples.forEach((s) => assert.deepEqual(elementContents(s, 'item'), ORIGINAL.items(s))));
  it('splitFrontmatter', () => fmSamples.forEach((s) => assert.deepEqual(splitFrontmatter(s), ORIGINAL.front(s))));
});

describe('hostile input runs in linear time', () => {
  const big = 200_000;
  const cases = {
    stripTags: () => stripTags('<'.repeat(big) + 'a'),
    trimTrailingSlashes: () => trimTrailingSlashes(`${'/'.repeat(big)}x`),
    isValidEmail: () => isValidEmail(`a@${'.'.repeat(big)}`),
    stripTrailingTitleSuffix: () => stripTrailingTitleSuffix(`a${' -'.repeat(big / 2)}`),
    countHeadingLines: () => countHeadingLines(`#${' '.repeat(big)}`, 1),
    findQuestionHeadings: () => findQuestionHeadings(`###${' '.repeat(big)}`),
    elementContents: () => elementContents('<item'.repeat(big / 5), 'item'),
  };
  for (const [name, run] of Object.entries(cases)) {
    it(`${name} handles ${big.toLocaleString()} hostile characters in under 250 ms`, () => {
      const start = performance.now();
      run();
      assert.ok(performance.now() - start < 250);
    });
  }
});

describe('Markdown helpers', () => {
  it('splits on every line terminator', () => {
    assert.deepEqual(splitLines('a\nb\r\nc\rd e'), ['a', 'b', 'c', 'd', 'e']);
  });
  it('counts real ATX headings only', () => {
    const md = '# One\n## Two\n## Three\n#NoSpace\n#\nnext line\n### Deeper';
    assert.equal(countHeadingLines(md, 1), 1);
    assert.equal(countHeadingLines(md, 2), 2);
  });
  it('finds H3 questions', () => {
    assert.deepEqual(findQuestionHeadings('### Why?\n### Not a question\n###  How so?  \n###?'), ['### Why?', '###  How so?  ']);
  });
  it('returns null when there is no front matter', () => {
    assert.equal(splitFrontmatter('no front matter'), null);
    assert.equal(splitFrontmatter('---\nunterminated'), null);
  });
});

describe('HTML helpers', () => {
  it('finds /go/ affiliate anchors and checks their rel attribute', () => {
    const html = '<a href="/go/tool" rel="sponsored nofollow">x</a> <a href="/blog/y">y</a> <abbr> <A HREF=\'/go/z\'>';
    const tags = findGoAnchorTags(html);
    assert.deepEqual(tags, ['<a href="/go/tool" rel="sponsored nofollow">', "<A HREF='/go/z'>"]);
    assert.equal(relHasSponsoredNofollow(tags[0]), true);
    assert.equal(relHasSponsoredNofollow(tags[1]), false);
    assert.equal(relHasSponsoredNofollow('<a rel="nofollow sponsored">'), false);
  });
  it('reads quoted attribute values', () => {
    assert.deepEqual(quotedAttrValues('<a href="x" HREF=\'y\' href=z>', 'href'), ['x', 'y']);
  });
  it('prefers the rel="alternate" link href', () => {
    assert.equal(findLinkHref('<link rel="self" href="s"/><link rel="alternate" href=" a "/>'), 'a');
    assert.equal(findLinkHref('<link href="only"/>'), 'only');
    assert.equal(findLinkHref('<title>no link</title>'), '');
  });
});
