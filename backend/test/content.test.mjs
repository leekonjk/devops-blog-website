import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clearAllCache, getCached, invalidateCachePrefix, setCached } from '../src/cache.mjs';
import { buildCategoryFaqQuestions, parseFeedXml } from '../src/feeds.mjs';
import { generateOtpCode, hashOtpCode, isOtpRequired, maskEmail } from '../src/otp.mjs';
import { parseMarkdownPost, runSeoAudit, sanitizeSlug, validatePostPayload } from '../src/seo.mjs';

const status = (audit, id) => audit.checks.find((c) => c.id === id)?.status;

describe('SEO audit engine', () => {
  const goodPost = {
    title: 'Fix Unity Android API 37 Build Error Cleanly',
    description:
      'Fix Unity Android API 37 Gradle build failures cleanly using updated SDK flags, IL2CPP configuration settings, and verified manifest steps today.',
    body: [
      'Unity Android API 37 builds fail with duplicate manifest attributes unless targetSdkVersion matches Gradle.',
      '## Root Cause',
      'Check the [build guide](/category/unity/).',
      '## Working Fix',
      '```csharp\n// ok\n```',
      '## FAQ',
      '### How to fix API 37 manifest merge errors?',
      'Align targetSdkVersion.',
      '### Does this break IL2CPP?',
      'No.',
    ].join('\n\n'),
  };

  it('scores a well-structured post highly', () => {
    const audit = runSeoAudit(goodPost);
    assert.ok(audit.score >= 85, `score ${audit.score}`);
    assert.equal(status(audit, 'faq-section'), 'pass');
    assert.equal(status(audit, 'headings'), 'pass');
    assert.equal(status(audit, 'single-h1'), 'pass');
    assert.equal(status(audit, 'internal-links'), 'pass');
  });

  it('flags an empty post', () => {
    const audit = runSeoAudit({});
    assert.equal(status(audit, 'title-length'), 'fail');
    assert.equal(status(audit, 'direct-intro'), 'fail');
    assert.equal(status(audit, 'content-depth'), 'fail');
    assert.ok(audit.score < 50);
  });

  it('grades titles, H2 counts, FAQ sections and affiliate links', () => {
    const audit = runSeoAudit({
      title: 'Short',
      description: 'd'.repeat(130),
      body: '# Extra H1\n\nWhen it comes to builds, read on.\n\n## Only one\n\n## FAQ\n\n### Lone question?\n\nSee /go/tool here.',
      hasAffiliateLinks: false,
    });
    assert.equal(status(audit, 'title-length'), 'warn');
    assert.equal(status(audit, 'meta-description'), 'warn');
    assert.equal(status(audit, 'single-h1'), 'fail');
    assert.equal(status(audit, 'faq-section'), 'warn');
    assert.equal(status(audit, 'direct-intro'), 'warn');
    assert.equal(audit.checks.some((c) => c.status === 'fail' && /affiliate|go/i.test(c.label + c.detail)), true);
  });

  it('requires sponsored nofollow on affiliate anchors', () => {
    const body = '<a href="/go/tool" rel="sponsored nofollow">tool</a>';
    const ok = runSeoAudit({ ...goodPost, body: `${goodPost.body}\n\n${body}`, hasAffiliateLinks: true });
    const bad = runSeoAudit({ ...goodPost, body: `${goodPost.body}\n\n<a href="/go/tool">tool</a>`, hasAffiliateLinks: true });
    const affiliate = (a) => a.checks.find((c) => /affiliate/i.test(c.id));
    assert.equal(affiliate(ok).status, 'pass');
    assert.notEqual(affiliate(bad).status, 'pass');
  });
});

describe('post validation and parsing', () => {
  it('normalises slugs', () => {
    assert.equal(sanitizeSlug('  Unity 6: Upgrade -- Guide!  '), 'unity-6-upgrade-guide');
    assert.equal(sanitizeSlug(null), '');
  });
  it('validates a post payload', () => {
    assert.deepEqual(validatePostPayload({ title: 'Hello', pubDate: '2026-12-01', category: 'unity' }).errors, []);
    const bad = validatePostPayload({ title: '', pubDate: 'yesterday', updatedDate: 'x', category: 'cooking' });
    assert.equal(bad.valid, false);
    assert.equal(bad.errors.length, 5);
  });
  it('parses front matter, lists and quoted values', () => {
    const post = parseMarkdownPost('---\ntitle: "Hi"\ndraft: true\ntags: [a, b]\n---\nBody text');
    assert.equal(post.body, 'Body text');
    assert.equal(post.frontmatter.title, 'Hi');
    assert.deepEqual(parseMarkdownPost('just body'), { frontmatter: {}, body: 'just body' });
  });
});

describe('feed parsing', () => {
  it('parses RSS items, decodes entities and strips markup', () => {
    const rss = `<rss><channel>
      <item><title><![CDATA[Unity 6.1 &amp; more]]></title><link>https://u.com/a</link>
        <pubDate>Mon, 01 Dec 2026</pubDate><description>&lt;p&gt;New &#39;stuff&#39;&lt;/p&gt;</description></item>
      <item><title>No link</title></item>
    </channel></rss>`;
    const items = parseFeedXml(rss);
    assert.equal(items.length, 1);
    assert.equal(items[0].title, 'Unity 6.1 & more');
    assert.equal(items[0].url, 'https://u.com/a');
    assert.equal(items[0].guid, 'https://u.com/a');
    assert.equal(items[0].summary, "New 'stuff'");
  });
  it('parses Atom entries', () => {
    const atom = `<feed><entry><title>Release</title><link rel="alternate" href="https://g.com/r"/>
      <id>tag:1</id><updated>2026-12-01</updated><summary>Notes</summary></entry></feed>`;
    assert.deepEqual(parseFeedXml(atom), [
      { title: 'Release', url: 'https://g.com/r', guid: 'tag:1', pubDate: '2026-12-01', summary: 'Notes' },
    ]);
  });
  it('builds three FAQ questions per category, custom ones first', () => {
    const md = buildCategoryFaqQuestions('Kubernetes 1.36 released | Blog', 'cloud-devops', ['Is it stable']);
    const questions = md.split('\n').filter((l) => l.startsWith('### '));
    assert.equal(questions.length, 3);
    assert.equal(questions[0], '### Is it stable?');
    assert.match(questions[1], /Kubernetes 1\.36 released/);
    assert.doesNotMatch(md, /\| Blog/);
  });
});

describe('OTP helpers', () => {
  it('generates 6-digit codes and keyed hashes', () => {
    assert.match(generateOtpCode(), /^\d{6}$/);
    assert.equal(hashOtpCode('c1', '123456', 's'), hashOtpCode('c1', '123456', 's'));
    assert.notEqual(hashOtpCode('c1', '123456', 's'), hashOtpCode('c2', '123456', 's'));
  });
  it('masks e-mail addresses', () => {
    assert.equal(maskEmail('mustafa@example.com'), 'mu*****@example.com');
    assert.equal(maskEmail('ab@x.io'), 'ab*@x.io');
    assert.equal(maskEmail('nope'), '***');
  });
  it('requires OTP unless explicitly disabled', () => {
    const saved = process.env.OTP_REQUIRED;
    delete process.env.OTP_REQUIRED;
    assert.equal(isOtpRequired(), true);
    process.env.OTP_REQUIRED = 'false';
    assert.equal(isOtpRequired(), false);
    if (saved === undefined) delete process.env.OTP_REQUIRED;
    else process.env.OTP_REQUIRED = saved;
  });
});

describe('response cache', () => {
  it('stores, expires and invalidates by prefix', async () => {
    clearAllCache();
    setCached('posts:1', 'a');
    setCached('posts:2', 'b');
    setCached('other', 'c', 1);
    assert.equal(getCached('posts:1'), 'a');
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(getCached('other'), undefined);
    invalidateCachePrefix('posts:');
    assert.equal(getCached('posts:2'), undefined);
  });
  it('evicts the least recently used entry past 120 entries', () => {
    clearAllCache();
    for (let i = 0; i < 121; i++) setCached(`k${i}`, i);
    assert.equal(getCached('k0'), undefined);
    assert.equal(getCached('k120'), 120);
  });
});
