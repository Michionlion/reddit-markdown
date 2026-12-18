import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { readPost, exportTab } from "../extension/post.js";

const postUrl = "https://www.reddit.com/r/example/comments/abc123/sample/";
let browser;

before(async () => {
  browser = await chromium.launch({ channel: "chromium" });
});
after(async () => browser?.close());

// Serve every test page from a string. No Reddit connection or account needed.
async function openPage(t, html, url = postUrl) {
  const page = await browser.newPage({ acceptDownloads: true });
  t.after(() => page.close());
  await page.route("**/*", (route) => {
    if (route.request().resourceType() !== "document") return route.abort();
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
  });
  await page.goto(url);
  return page;
}

function post(body, attributes = "") {
  return `<shreddit-post id="t3_abc123" post-title="Sample" ${attributes}>
    <shreddit-post-text-body><div class="md">${body}</div></shreddit-post-text-body>
  </shreddit-post>`;
}

test("exports only the matching post, excluding flair and comments", async (t) => {
  const page = await openPage(
    t,
    `
    <shreddit-post id="t3_other" post-title="Recommendation"></shreddit-post>
    <shreddit-post id="t3_abc123" author="A_Writer" subreddit-prefixed-name="r/example"
      post-title="Read [this] 🚀" created-timestamp="2026-01-02T10:00:00Z">
      <div slot="author-flair"><div id="flair-post-rtjson-content" class="RichTextJSON-root">Admin</div></div>
      <shreddit-post-text-body>
        <div class="md" id="t3_abc123-post-rtjson-content">
          <p>   See <a href="/r/test/">r/test</a> and <a href="https://example.org/a_(b)?x=1&amp;y=2">the <b>source</b></a>.  </p>
        </div>
        <button>Read more</button>
      </shreddit-post-text-body>
      <shreddit-comment><p>Unrelated reply</p></shreddit-comment>
    </shreddit-post>`,
    postUrl + "commentid/?utm_source=test#reply",
  );
  const requests = [];
  page.on("request", (r) => requests.push(r.url()));
  const result = await page.evaluate(readPost);
  assert.equal(
    result.markdown,
    [
      "# Read \\[this\\] 🚀",
      "[r/example](https://www.reddit.com/r/example/) · [u/A_Writer](https://www.reddit.com/user/A_Writer/) · 2026-01-02 · [Original post](" +
        postUrl +
        ")",
      "See [r/test](https://www.reddit.com/r/test/) and [the **source**](https://example.org/a_%28b%29?x=1&y=2).\n",
    ].join("\n\n"),
  );
  assert.deepEqual(requests, []);
});

test("reads old Reddit and resolves protocol-relative links", async (t) => {
  const page = await openPage(
    t,
    `<div id="siteTable">
    <div class="thing self link" data-fullname="t3_abc123" data-author="Writer">
      <a class="title" href="${postUrl}">Old layout</a>
      <div class="usertext-body"><div class="md"><p>Read <a href="//example.org/info">more</a>.</p></div></div>
    </div></div>
    <div class="comment"><div class="md">Ignore me</div></div>`,
    postUrl.replace("www.", "old."),
  );
  const result = await page.evaluate(readPost);
  assert.equal(result.title, "Old layout");
  assert.equal(result.author, "Writer");
  assert.ok(result.markdown.endsWith("Read [more](https://example.org/info).\n"));
  assert.ok(result.markdown.includes("[Original post](" + postUrl + ")"));
  assert.doesNotMatch(result.markdown, /Ignore me/);
});

test("preserves nested lists, quotes, tables and inline styles", async (t) => {
  const page = await openPage(
    t,
    post(`
    <h2>Details</h2>
    <p><strong>Bold</strong> <em>italic</em> <del>gone</del><br>Next line</p>
    <ol start="2"><li>Item<ul><li>Child</li><li hidden>Hidden</li></ul></li><li>End</li></ol>
    <blockquote><p>One</p><p>Two</p></blockquote>
    <table><tr><th>First</th><th>Second</th></tr><tr><td>a|b</td><td>c</td></tr></table>`),
  );
  const { markdown } = await page.evaluate(readPost);
  assert.ok(
    markdown.endsWith(
      [
        "## Details",
        "**Bold** *italic* ~~gone~~  \nNext line",
        "2. Item\n   - Child\n3. End",
        "> One\n>\n> Two",
        "| First | Second |\n| --- | --- |\n| a\\|b | c |\n",
      ].join("\n\n"),
    ),
  );
});

test("uses a longer code fence than any embedded backticks", async (t) => {
  const page = await openPage(
    t,
    post(`<p><code>a=&#96;b&#96;</code></p>
    <pre><code class="language-js">let n = 1;
  // &#96;&#96;&#96;
</code></pre>`),
  );
  const { markdown } = await page.evaluate(readPost);
  assert.ok(markdown.endsWith("`` a=`b` ``\n\n````js\nlet n = 1;\n  // ```\n````\n"));
});

test("unwraps outbound links and ignores unsafe schemes", async (t) => {
  const page = await openPage(
    t,
    post(
      `<p><a href="javascript:void(0)">Label</a><span hidden>Secret</span></p>`,
      'content-href="https://out.reddit.com/a?url=https%3A%2F%2Fexample.org%2Fpage"',
    ),
  );
  const { markdown } = await page.evaluate(readPost);
  assert.ok(markdown.endsWith("[Link](https://example.org/page)\n\nLabel\n"));
});

test("deduplicates media, keeping the caption and inline image", async (t) => {
  const page = await openPage(
    t,
    `
    <shreddit-post post-title="Photos" post-type="gallery" content-href="/gallery/abc123">
      <div slot="text-body"><p>Caption <img src="https://i.redd.it/a.png" alt="Photo"></p></div>
      <gallery-carousel>
        <img src="https://i.redd.it/a.png"><img src="https://i.redd.it/b.png"><img src="https://i.redd.it/b.png">
      </gallery-carousel>
    </shreddit-post>`,
  );
  const { markdown } = await page.evaluate(readPost);
  assert.ok(
    markdown.endsWith(
      "![Image 1](https://i.redd.it/b.png)\n\nCaption ![Photo](https://i.redd.it/a.png)\n",
    ),
  );
});

test("rejects unrelated sites before injection and ignores unrelated posts", async (t) => {
  assert.ok((await exportTab({ id: 1, url: "https://notreddit.com/" })).error);
  const page = await openPage(t, post("Sample"), "https://www.reddit.com/r/example/");
  assert.ok((await page.evaluate(readPost)).error);
  await page.goto(postUrl.replace("abc123", "wrong"));
  assert.ok((await page.evaluate(readPost)).error);
  await page.goto(postUrl.replace("www.reddit.com", "notreddit.com"));
  assert.ok((await page.evaluate(readPost)).error);
});

test("reports missing text instead of silently exporting an empty self post", async (t) => {
  const page = await openPage(t, post("", 'post-type="text"'));
  assert.match((await page.evaluate(readPost)).error, /No post text/);
});

test("downloads the same UTF-8 Markdown as the preview with a safe filename", async (t) => {
  const page = await openPage(
    t,
    `<shreddit-post post-title="Notes: A/B? 🚀" content-href="https://i.redd.it/test.png"></shreddit-post>`,
  );
  const preview = await page.evaluate(readPost);
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 5000 }),
    page.evaluate(readPost, true),
  ]);
  assert.equal(download.suggestedFilename(), "Notes A B 🚀 - abc123.md");
  assert.equal(await readFile(await download.path(), "utf8"), preview.markdown);
  assert.ok(preview.markdown.endsWith("![Image](https://i.redd.it/test.png)\n"));
});
