import { readPost } from "./post.js";
import { destination, handleCommand, shareable } from "./reddit-pages.js";

const host = "com.reddit_markdown.bridge";
const origin = "https://www.reddit.com";
const site = { origins: [origin + "/*"] };
const lifetime = 30 * 60 * 1000;
const retry = "reconnect-reddit";
const commands = new Set([
  "reddit_status",
  "reddit_browse",
  "reddit_open_post",
  "reddit_read",
  "reddit_more",
]);

// Keep the only usable tab ID in memory. Never enumerate or adopt existing
// Reddit tabs in automatic mode, including after Chrome restarts.
export function installSharing(api, run = handleCommand) {
  let session;
  let failure;
  let connecting;
  let generation = 0;
  const enabled = async () => (await api.storage.local.get("automatic")).automatic === true;
  const allowed = () => api.permissions.contains({ ...site, permissions: ["nativeMessaging"] });

  function stop() {
    generation++;
    const old = session;
    session = undefined;
    connecting = undefined;
    failure = undefined;
    if (old) {
      clearTimeout(old.timer);
      old.port.disconnect();
    }
    api.action.setBadgeText({ text: "" });
  }

  function detach(id) {
    if (!id || session?.tabId !== id) return;
    if (!session.automatic) return stop();
    session.tabId = undefined;
    session.cursor = undefined;
  }

  async function route(s, command) {
    const active = () => session === s && (!s.expires || Date.now() < s.expires);
    if (!active()) throw new Error("Sharing ended.");
    if (!commands.has(command?.name)) throw new Error("Unsupported tool.");
    if (command.name === "reddit_status") {
      return {
        available: true,
        shared: !!s.tabId,
        mode: s.automatic ? "automatic" : "manual",
        tabOpen: !!s.tabId,
        origin: s.origin,
        expires: s.expires ? new Date(s.expires).toISOString() : null,
        ...(!s.tabId
          ? { help: "Call reddit_browse or reddit_open_post to open an agent tab." }
          : {}),
      };
    }
    let opened = false;
    if (!s.tabId) {
      if (!s.automatic || !["reddit_browse", "reddit_open_post"].includes(command.name)) {
        throw new Error("Call reddit_browse or reddit_open_post to open a Reddit tab first.");
      }
      const url = destination(command.name, command.args, origin);
      // Explicitly select a normal, non-incognito window for automatic browsing.
      const windows = await api.windows.getAll({ windowTypes: ["normal"] });
      const regular = windows.filter((w) => !w.incognito);
      const win = regular.find((w) => w.focused) || regular[0];
      if (!win) throw new Error("Open a regular Chrome window first.");
      if (!active()) throw new Error("Sharing ended.");
      const tab = await api.tabs.create({ url: url.href, active: false, windowId: win.id });
      if (!active() || !tab.id) throw new Error("Sharing ended.");
      s.tabId = tab.id;
      s.cursor = undefined;
      opened = true;
    }
    const tabId = s.tabId;
    const valid = () => active() && s.tabId === tabId;
    const result = await run(s, command, valid, opened);
    if (!valid()) throw new Error("The Reddit tab was closed or left Reddit.");
    return result;
  }

  function connect(automatic, tab, token) {
    if (token !== generation || session) throw new Error("Access mode changed.");
    const port = api.runtime.connectNative(host);
    const s = {
      port,
      automatic,
      origin: automatic ? origin : new URL(tab.url).origin,
      tabId: tab?.id,
      expires: automatic ? null : Date.now() + lifetime,
      readPost,
      ready: false,
    };
    session = s;
    if (!automatic)
      s.timer = setTimeout(() => {
        if (session === s) stop();
      }, lifetime);
    return new Promise((resolve, reject) => {
      const error = (message) => {
        clearTimeout(waiting);
        if (session === s) {
          stop();
          failure = message;
          if (automatic) api.alarms.create(retry, { delayInMinutes: 1 });
        }
        reject(new Error(message));
      };
      const waiting = setTimeout(() => error("The helper did not respond. Run setup again."), 7000);
      port.onDisconnect.addListener(() =>
        error(api.runtime.lastError?.message || "Local helper disconnected."),
      );
      port.onMessage.addListener(async ({ ready, config, id, command }) => {
        if (session !== s) return;
        if (ready) {
          clearTimeout(waiting);
          s.ready = true;
          s.config = config;
          failure = undefined;
          api.alarms.clear(retry);
          api.action.setBadgeText({ text: automatic ? "AUTO" : "MCP" });
          resolve();
          return;
        }
        if (!s.ready) return;
        if (s.busy) {
          port.postMessage({ id, error: "Another Reddit request is running. Retry shortly." });
          return;
        }
        s.busy = true;
        try {
          const data = await route(s, command);
          if (session !== s) return;
          const reported = String(command.client || "MCP client")
            .replace(/[^a-z0-9_. -]/gi, "")
            .slice(0, 48);
          s.last = { client: reported || "MCP client", tool: command.name, at: Date.now() };
          port.postMessage({ id, data });
        } catch (e) {
          if (session === s) port.postMessage({ id, error: e.message });
        } finally {
          s.busy = false;
        }
      });
      port.postMessage({ type: "start" });
    });
  }

  async function start(automatic, tabId) {
    if (connecting) return connecting;
    if (session) throw new Error("Stop the current session first.");
    const token = generation;
    const job = (async () => {
      if (automatic) {
        if (!(await allowed()))
          throw new Error("Allow access to www.reddit.com to enable agent tabs.");
        if (token !== generation) throw new Error("Access mode changed.");
        await api.storage.local.set({ automatic: true });
        return connect(true, null, token);
      }
      if (await enabled())
        throw new Error("Turn off automatic tabs before sharing a tab manually.");
      const tab = await api.tabs.get(tabId);
      if (!tab.active || tab.incognito || !shareable(tab.url))
        throw new Error("Open a post or listing in a regular Chrome window.");
      return connect(false, tab, token);
    })();
    connecting = job;
    try {
      await job;
    } finally {
      if (connecting === job) connecting = undefined;
    }
  }

  async function restore() {
    const token = generation;
    if (session || connecting || !(await enabled()) || generation !== token) return;
    if (!(await allowed())) {
      await api.storage.local.remove("automatic");
      return;
    }
    if (!session && !connecting && token === generation) await start(true);
  }
  const reconnect = () =>
    restore().catch((e) => {
      failure = e.message;
    });
  async function disable() {
    stop();
    await api.storage.local.remove("automatic");
    await api.alarms.clear(retry);
    if (await api.permissions.contains(site)) await api.permissions.remove(site);
  }
  async function status() {
    const automatic = await enabled();
    return {
      automatic,
      sharing: !!session?.ready,
      tabOpen: !!session?.tabId,
      expires: session?.expires,
      last: session?.last,
      config: session?.config,
      connecting: !!connecting,
      error: failure,
    };
  }
  async function message(msg) {
    switch (msg.type) {
      case "start":
        await start(false, msg.tabId);
        break;
      case "enable":
        await start(true);
        break;
      case "stop":
        if (session?.automatic || (await enabled())) await disable();
        else stop();
        break;
      case "probe": {
        if (session?.ready) return status();
        if (connecting) await connecting;
        else if (await enabled()) await start(true);
        else {
          const reply = await api.runtime.sendNativeMessage(host, { type: "probe" });
          if (!reply?.config)
            throw new Error("Update the local helper. Run the setup command below.");
          failure = undefined;
          return { ...(await status()), config: reply.config };
        }
        break;
      }
      case "status":
        break;
      default:
        throw new Error("Unknown message.");
    }
    return status();
  }

  api.tabs.onRemoved.addListener(detach);
  api.tabs.onUpdated.addListener((id, change, tab) => {
    if (session?.tabId !== id || (!change.url && change.status !== "complete")) return;
    const url = change.url || tab.url;
    if (!shareable(url) || new URL(url).origin !== session.origin) detach(id);
  });
  api.permissions.onRemoved.addListener(({ origins = [], permissions = [] }) => {
    if (permissions.includes("nativeMessaging") || origins.includes(site.origins[0])) {
      if (session?.automatic || permissions.includes("nativeMessaging")) stop();
      api.storage.local.remove("automatic");
      api.alarms.clear(retry);
    }
  });
  api.runtime.onStartup.addListener(reconnect);
  api.runtime.onInstalled.addListener(reconnect);
  api.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === retry) reconnect();
  });
  api.runtime.onMessage.addListener((msg, sender, respond) => {
    if (
      sender.id !== api.runtime.id ||
      !["popup.html", "setup.html"].some((p) => sender.url === api.runtime.getURL(p))
    )
      return;
    if (msg.type === "enable" && sender.url !== api.runtime.getURL("setup.html")) return;
    message(msg).then(respond, (e) => respond({ error: e.message }));
    return true;
  });
  reconnect();
}
