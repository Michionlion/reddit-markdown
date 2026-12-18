import { ask, describe, bindCopy, testPrompt } from "./agent-ui.js";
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
  const eligible = !tab?.incognito && shareable(tab?.url);
  $("#setup").onclick = () => chrome.runtime.openOptionsPage();
  bindCopy($("#test"), () => testPrompt);
  let state, issue;
  async function refresh() {
    if (button.disabled) return;
    state = await ask("status");
    const [label, detail, tone] = describe(state);
    $("#agent").hidden = false;
    $("#state").textContent = label;
    $("#state").dataset.state = tone;
    button.hidden = !state.automatic && !state.sharing && !eligible;
    button.textContent = state.automatic
      ? "Turn off auto"
      : state.sharing
        ? "Stop sharing"
        : "Share this tab";
    $("#test").hidden = !state.sharing;
    info.textContent = issue || detail;
  }
  await refresh();
  setInterval(() => refresh().catch(() => {}), 1500);
  button.onclick = async () => {
    button.disabled = true;
    issue = "";
    try {
      let result;
      if (state.sharing || state.automatic) result = await ask("stop");
      else {
        const granted = await chrome.permissions.request({ permissions: ["nativeMessaging"] });
        if (!granted) throw new Error("Chrome needs your approval to connect to the helper.");
        result = await ask("start", { tabId: tab.id });
      }
      if (result.error) throw new Error(result.error);
    } catch (e) {
      issue = e.message + " Open Connect an agent to check setup.";
    } finally {
      button.disabled = false;
      await refresh();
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
