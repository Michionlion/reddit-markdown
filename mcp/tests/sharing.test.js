import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { installSharing } from "../../extension/share.js";
import { describe } from "../../extension/agent-ui.js";

function event() {
  const callbacks = [];
  return {
    addListener(fn) {
      callbacks.push(fn);
    },
    async send(...args) {
      await Promise.all(callbacks.map((fn) => fn(...args)));
    },
  };
}

function fixture({ enabled = false, granted = true } = {}) {
  const calls = [],
    created = [];
  const data = { automatic: enabled };
  const port = {
    onDisconnect: event(),
    onMessage: event(),
    disconnect() {
      this.closed = true;
    },
    postMessage(msg) {
      if (msg.type === "start")
        queueMicrotask(() =>
          this.onMessage.send({ ready: true, config: { command: "node", args: ["server.js"] } }),
        );
      else this.response = msg;
    },
  };
  const api = {
    action: { setBadgeText() {} },
    storage: {
      local: {
        get: async () => data,
        set: async (obj) => Object.assign(data, obj),
        remove: async (key) => {
          delete data[key];
        },
      },
    },
    alarms: { clear() {}, create() {}, onAlarm: event() },
    runtime: {
      id: "extension",
      getURL: (path) => "chrome-extension://extension/" + path,
      connectNative() {
        port.closed = false;
        return port;
      },
      onStartup: event(),
      onInstalled: event(),
      onMessage: event(),
    },
    permissions: {
      contains: async () => granted,
      remove: async () => {
        granted = false;
      },
      onRemoved: event(),
    },
    windows: {
      getAll: async () => [
        { id: 99, incognito: true, focused: true },
        { id: 7, incognito: false },
      ],
    },
    tabs: {
      onUpdated: event(),
      onRemoved: event(),
      get: async (id) => ({ id, url: "https://www.reddit.com/r/example/", active: true }),
      create: async (opts) => {
        created.push(opts);
        return { id: 100 + created.length };
      },
    },
  };
  installSharing(api, async (s, cmd, active, opened) => {
    assert.ok(active());
    calls.push([s.tabId, cmd.name, opened]);
    return { tab: s.tabId };
  });
  const message = (type, tabId) =>
    new Promise((resolve) => {
      api.runtime.onMessage.send(
        { type, tabId },
        { id: api.runtime.id, url: api.runtime.getURL("setup.html") },
        resolve,
      );
    });
  async function send(name, args = {}) {
    await port.onMessage.send({ id: "one", command: { name, args, client: "codex-mcp-client" } });
    return port.response;
  }
  return { api, created, calls, port, message, send };
}

test("agent tabs open on demand and never reuse a personal or incognito tab", async () => {
  const { api, message, send, created, calls, port } = fixture();
  assert.equal((await message("status")).automatic, false);
  assert.equal((await message("enable")).sharing, true);
  assert.equal((await send("reddit_status")).data.tabOpen, false);
  assert.match(describe(await message("status"))[1], /Codex.*reddit_status/);
  assert.match((await send("reddit_read")).error, /open/);
  assert.match(
    (await send("reddit_open_post", { url: "https://other.test/comments/test" })).error,
    /permalink/,
  );
  assert.equal(created.length, 0);
  await send("reddit_browse", { subreddit: "help", sort: "new" });
  assert.deepEqual(created, [
    { url: "https://www.reddit.com/r/help/new/", windowId: 7, active: false },
  ]);
  await send("reddit_read");
  assert.deepEqual(calls, [
    [101, "reddit_browse", true],
    [101, "reddit_read", false],
  ]);
  await api.tabs.onUpdated.send(101, { url: "https://www.reddit.com/settings/" }, {});
  assert.equal((await message("status")).tabOpen, false);
  await send("reddit_open_post", { url: "https://old.reddit.com/r/help/comments/abc/news/" });
  assert.equal(calls.at(-1)[0], 102);
  assert.equal(created[1].url, "https://www.reddit.com/r/help/comments/abc/news/");
  await api.tabs.onRemoved.send(102);
  assert.equal((await send("reddit_status")).data.mode, "automatic");
  assert.equal((await message("stop")).automatic, false);
  assert.equal(port.closed, true);
  assert.equal(await api.permissions.contains({}), false);
});

test("restart restores consent but revocation and missing grants prevent access", async () => {
  const ready = fixture({ enabled: true });
  await tick();
  assert.equal((await ready.message("status")).sharing, true);
  assert.equal(ready.created.length, 0);
  await ready.api.permissions.onRemoved.send({ origins: ["https://www.reddit.com/*"] });
  assert.equal((await ready.message("status")).sharing, false);
  const denied = fixture({ enabled: true, granted: false });
  await tick();
  assert.equal((await denied.message("status")).automatic, false);
  assert.match((await denied.message("enable")).error, /Allow access/);
  assert.equal(denied.created.length, 0);
});

test("manual sharing uses only the chosen tab and ends on close", async () => {
  const { api, message, send, calls, created } = fixture();
  const status = await message("start", 42);
  assert.ok(status.sharing && !status.automatic && status.expires > Date.now());
  assert.equal(status.last, undefined);
  await send("reddit_read");
  assert.equal(calls[0][0], 42);
  assert.equal(created.length, 0);
  await api.tabs.onRemoved.send(42);
  assert.equal((await message("status")).sharing, false);
});
