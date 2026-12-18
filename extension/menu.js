import { exportTab } from "./post.js";
import { installSharing } from "./share.js";

installSharing(chrome);

const menuId = "save-reddit-markdown";
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: menuId,
    title: "Save Reddit post as Markdown",
    contexts: ["page", "selection", "link", "image", "video"],
    documentUrlPatterns: ["*://*.reddit.com/*/comments/*", "*://*.reddit.com/comments/*"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== menuId || !tab?.id) return;
  const page = { id: tab.id, url: info.pageUrl || tab.url };
  const result = await exportTab(page, { download: true });
  if (result.saved) return;

  // Show the popup's error message only if the user is still on this tab.
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (active?.id === tab.id) await chrome.action.openPopup().catch(() => {});
});
