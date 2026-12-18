import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { chromium } from "playwright";
import { destination, handleCommand, shareable } from "../../extension/reddit-pages.js";
import { readPost } from "../../extension/post.js";

const origin = "https://www.reddit.com";

test("only permits Reddit post URLs and constructed listings", () => {
  for (const path of [
    "/message/inbox/",
    "/settings/",
    "/api/vote",
    "/user/example/",
    "/login",
    "/r/example/submit",
  ]) {
    assert.equal(shareable(origin + path), false);
  }
  for (const url of [
    "https://example.org/r/example/comments/test/",
    "javascript:alert(1)",
    "https://www.reddit.com@example.com/comments/test",
    "/message/inbox/",
    "//reddit.com.evil.test/comments/x",
  ]) {
    assert.throws(() => destination("reddit_open_post", { url }, origin));
  }
  assert.throws(() => destination("reddit_browse", { subreddit: "../../login" }, origin));
  assert.equal(
    destination(
      "reddit_open_post",
      { url: "https://old.reddit.com/r/test/comments/b7a/title/?utm=secret" },
      origin,
    ).href,
    origin + "/r/test/comments/b7a/title/",
  );
  assert.equal(
    destination("reddit_browse", { subreddit: "test", query: "a & b" }, origin).searchParams.get(
      "q",
    ),
    "a & b",
  );
});

test(
  "a running stdio agent attaches and detaches without restarting",
  { timeout: 30000 },
  async (t) => {
    const cwd = fileURLToPath(new URL("../", import.meta.url));
    const dir = await mkdtemp(join(tmpdir(), "reddit-markdown-test-"));
    const env = { ...process.env, REDDIT_MARKDOWN_STATE_DIR: dir };
    const client = new Client({ name: "fixture", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["server.js"],
      cwd,
      env,
    });
    await client.connect(transport);
    t.after(async () => {
      await client.close();
      await rmdir(dir).catch(() => {});
    });
    const { tools } = await client.listTools();
    assert.equal(tools.length, 5);
    const call = (name, args = {}) => client.callTool({ name, arguments: args });
    const read = async (name, args = {}) => {
      const result = await call(name, args);
      assert.ok(!result.isError, result.content[0].text);
      return JSON.parse(result.content[0].text);
    };
    assert.ok((await call("reddit_read")).isError);
    assert.equal((await read("reddit_status")).shared, false);

    const browser = await chromium.launch({ channel: "chromium" });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const post = `<shreddit-post id="t3_abcd" post-title="A test"><div slot="text-body"><p>See <a href="/r/test/">the guide</a>.</p></div></shreddit-post>
  <shreddit-comment thingid="t1_one" author="Example"><div slot="comment">Comment 1</div></shreddit-comment>
  <shreddit-comment thingid="t1_two" author="Other"><div slot="comment">Comment 2</div></shreddit-comment>`;
    const feed = `<shreddit-post post-title="A test" permalink="/r/test/comments/abcd/a_test/"></shreddit-post>
  <shreddit-post post-title="More" permalink="/r/test/comments/other/more/"></shreddit-post>
  <span class="next-button"><a rel="next" href="?after=t3_other">Next</a></span>`;
    await page.route("**/*", (r) => {
      const u = new URL(r.request().url());
      assert.equal(u.origin, origin);
      const body = u.searchParams.has("after")
        ? '<a href="/r/test/comments/third/">Third</a>'
        : u.pathname.includes("/comments/")
          ? post
          : feed;
      return r.fulfill({ contentType: "text/html; charset=utf-8", body });
    });
    await page.goto(origin + "/r/test/");
    // Model just the tab-bound Chrome calls. All DOM reads run in a real Chromium document.
    globalThis.chrome = {
      tabs: {
        get: async (id) => {
          assert.equal(id, 37);
          return { url: page.url(), status: "complete" };
        },
        update: async (id, { url }) => {
          assert.equal(id, 37);
          await page.goto(url);
        },
      },
      scripting: {
        executeScript: async ({ target, func, args = [] }) => {
          assert.equal(target.tabId, 37);
          const result = await page.evaluate(
            "(" + func.toString() + ")(..." + JSON.stringify(args) + ")",
          );
          return [{ result, documentId: "fixture" }];
        },
      },
    };
    t.after(() => {
      delete globalThis.chrome;
    });
    const session = { tabId: 37, origin, expires: Date.now() + 60000, readPost };
    const host = spawn(
      process.execPath,
      ["native.js", "chrome-extension://" + "a".repeat(32) + "/"],
      { cwd, env, stdio: ["pipe", "pipe", "inherit"] },
    );
    t.after(() => host.stdin.end());
    let buffer = Buffer.alloc(0);
    const ready = once(host, "ready");
    let lastClient;
    host.stdout.on("data", async (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE(0)) {
        const length = buffer.readUInt32LE(0);
        const { id, command, ready } = JSON.parse(buffer.subarray(4, length + 4));
        buffer = buffer.subarray(length + 4);
        if (ready) {
          host.emit("ready");
          continue;
        }
        const response = { id };
        lastClient = command.client;
        try {
          response.data = await handleCommand(session, command, () => true);
        } catch (e) {
          response.error = e.message;
        }
        const bytes = Buffer.from(JSON.stringify(response));
        const header = Buffer.alloc(4);
        header.writeUInt32LE(bytes.length);
        host.stdin.write(header.subarray(0, 2));
        host.stdin.write(Buffer.concat([header.subarray(2), bytes]));
      }
    });
    const start = Buffer.from(JSON.stringify({ type: "start" }));
    const header = Buffer.alloc(4);
    header.writeUInt32LE(start.length);
    host.stdin.write(Buffer.concat([header, start]));
    await ready;
    assert.equal((await read("reddit_status")).shared, true);
    assert.equal(lastClient, "fixture");
    const listing = await read("reddit_browse", { subreddit: "test", query: "sample", limit: 1 });
    assert.equal(listing.posts[0].title, "A test");
    assert.equal((await read("reddit_more")).posts[0].title, "More");
    assert.equal((await read("reddit_more")).posts[0].title, "Third");
    const result = await read("reddit_open_post", { url: listing.posts[0].url, limit: 1 });
    assert.ok(result.markdown.includes("[the guide](https://www.reddit.com/r/test/)"));
    assert.equal(result.comments[0].text, "Comment 1");
    assert.equal((await read("reddit_more")).comments[0].text, "Comment 2");
    assert.equal((await read("reddit_read")).comments.length, 2);
    const before = page.url();
    assert.ok(
      (await call("reddit_open_post", { url: "https://example.com/comments/abcd" })).isError,
    );
    assert.equal(page.url(), before);
    const ended = once(host, "exit");
    host.stdin.end();
    await ended;
    assert.equal((await read("reddit_status")).shared, false);
    assert.ok((await call("reddit_read")).isError);
  },
);
