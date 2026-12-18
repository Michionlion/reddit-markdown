import { exportTab } from "./post.js";
import { shareable } from "./reddit-pages.js";

const $ = (selector) => document.querySelector(selector);
const notice = $("#notice");
const preview = $("textarea");
const copy = $("#copy");
const save = $("#save");

async function load() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  setupSharing(tab).catch(() => {
    $("#agent").hidden = true;
  });
  const result = await exportTab(tab);
  if (result.error) {
    notice.textContent = result.error;
    return;
  }
  $("h1").textContent = result.title;
  $("h1").title = result.title;
  const byline = [result.sub && "r/" + result.sub, result.author && "u/" + result.author];
  $("#byline").textContent = byline.filter(Boolean).join("  ·  ");
  preview.value = result.markdown;
  save.download = result.filename;
  save.href = URL.createObjectURL(
    new Blob([result.markdown], { type: "text/markdown;charset=utf-8" }),
  );

  notice.hidden = true;
  $("main").hidden = false;
  setupCopy(result.markdown);
}

async function setupSharing(tab) {
  const button = $("#share");
  const info = $("#agent-info");
  let state = await chrome.runtime.sendMessage({ type: "status" });
  const eligible = !tab?.incognito && shareable(tab?.url);
  function display() {
    $("#agent").hidden = !eligible && !state.sharing;
    $("#setup").hidden = state.sharing;
    $("#extension-id").textContent = chrome.runtime.id;
    button.textContent = state.sharing ? "Stop sharing" : "Share this tab";
    info.textContent = state.sharing
      ? "One Reddit tab is shared until " +
        new Date(state.expires).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) +
        "."
      : "Local MCP clients can read and navigate this Reddit tab for 30 minutes. Posts and comments may be sent to your agent.";
  }
  display();
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (state.sharing) {
        await chrome.runtime.sendMessage({ type: "stop" });
      } else {
        const ok = await chrome.permissions.request({ permissions: ["nativeMessaging"] });
        if (!ok) throw new Error("Sharing needs permission to connect to the local helper.");
        const reply = await chrome.runtime.sendMessage({ type: "start", tabId: tab.id });
        if (reply.error) throw new Error(reply.error);
      }
      state = await chrome.runtime.sendMessage({ type: "status" });
      display();
    } catch (error) {
      info.textContent = error.message;
      $("#setup").open = true;
    } finally {
      button.disabled = false;
    }
  };
}

function setupCopy(markdown) {
  let reset;
  copy.addEventListener("click", async () => {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(markdown);
      notice.hidden = true;
      $("#copy span").textContent = "Copied!";
      reset = setTimeout(() => {
        $("#copy span").textContent = "Copy Markdown";
      }, 1700);
    } catch {
      $("#copy span").textContent = "Copy Markdown";
      $("details").open = true;
      preview.focus();
      preview.select();
      const shortcut = navigator.platform.startsWith("Mac") ? "⌘C" : "Ctrl+C";
      notice.textContent = `Press ${shortcut} to copy the selected Markdown.`;
      notice.hidden = false;
    }
  });
}

load().catch(() => {
  notice.textContent = "Couldn’t read this tab. Reload the Reddit post and try again.";
});
