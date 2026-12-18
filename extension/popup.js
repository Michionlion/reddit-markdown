import { exportTab } from "./post.js";

const $ = (selector) => document.querySelector(selector);
const notice = $("#notice");
const preview = $("textarea");
const copy = $("#copy");
const save = $("#save");

async function load() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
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
