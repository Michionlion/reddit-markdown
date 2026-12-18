import { readPost } from "./post.js";
import { handleCommand, shareable } from "./reddit-pages.js";

const lifetime = 30 * 60 * 1000;
let session;

function stop() {
  const previous = session;
  session = undefined;
  if (previous) {
    clearTimeout(previous.timer);
    previous.port.disconnect();
  }
  chrome.action.setBadgeText({ text: "" });
}

async function start(tabId) {
  if (session) throw new Error("Stop sharing the other tab first.");
  const tab = await chrome.tabs.get(tabId);
  if (!tab.active || tab.incognito || !shareable(tab.url)) {
    throw new Error("Open a Reddit listing or post in a regular window.");
  }
  if (session) throw new Error("A tab is already shared.");
  const port = chrome.runtime.connectNative("com.reddit_markdown.bridge");
  const current = {
    tabId,
    port,
    origin: new URL(tab.url).origin,
    readPost,
    expires: Date.now() + lifetime,
  };
  session = current;
  const active = () => session === current && Date.now() < current.expires;
  current.timer = setTimeout(() => {
    if (session === current) stop();
  }, lifetime);
  return new Promise((resolve, reject) => {
    const waiting = setTimeout(() => {
      if (session === current) stop();
      reject(new Error("The local helper did not respond."));
    }, 6000);
    port.onDisconnect.addListener(() => {
      const message = chrome.runtime.lastError?.message;
      clearTimeout(waiting);
      if (session === current) stop();
      reject(new Error(message || "Local helper disconnected."));
    });
    port.onMessage.addListener(async ({ ready, id, command }) => {
      if (!active()) return;
      if (ready) {
        clearTimeout(waiting);
        chrome.action.setBadgeText({ text: "MCP" });
        resolve({ sharing: true });
        return;
      }
      if (current.busy) {
        port.postMessage({ id, error: "Another action is in progress. Wait for it to finish." });
        return;
      }
      current.busy = true;
      try {
        const data = await handleCommand(current, command, active);
        if (active()) port.postMessage({ id, data });
      } catch (error) {
        if (active()) port.postMessage({ id, error: error.message });
      } finally {
        current.busy = false;
      }
    });
  });
}

chrome.tabs.onRemoved.addListener((id) => {
  if (session?.tabId === id) stop();
});
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (session?.tabId !== id || (!change.url && change.status !== "complete")) return;
  if (!shareable(tab.url) || new URL(tab.url).origin !== session.origin) stop();
});

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.url !== chrome.runtime.getURL("popup.html")) return;
  if (msg.type === "start") {
    start(msg.tabId).then(respond, (error) => respond({ error: error.message }));
    return true;
  }
  if (msg.type === "stop") stop();
  respond({ sharing: Boolean(session), expires: session?.expires });
});
