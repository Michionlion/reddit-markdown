export const ask = (type, extra = {}) => chrome.runtime.sendMessage({ type, ...extra });

export function describe(state) {
  if (state.connecting) return ["Connecting…", "Waiting for the local helper.", "idle"];
  if (state.error) return ["Check the helper", state.error, "error"];
  if (!state.sharing)
    return ["Off", "Share one tab for 30 minutes or set up automatic agent tabs.", "idle"];
  const label = state.automatic
    ? state.tabOpen
      ? "Agent tab open"
      : "Automatic tabs ready"
    : "Sharing until " +
      new Date(state.expires).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (!state.last) return [label, "Helper ready. Waiting for an agent to call a tool.", "ready"];
  const { client, tool, at } = state.last;
  const time = new Date(at).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
  const name = /^codex(?:$|[_ -])/i.test(client) ? "Codex" : client;
  return [label, `Last call from ${name} · ${tool} · ${time}`, "used"];
}

export function bindCopy(button, getText) {
  const caption = button.textContent;
  let timer;
  button.addEventListener("click", async () => {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(getText());
      button.textContent = "Copied!";
    } catch {
      button.textContent = "Copy failed";
      const field = button.parentElement.querySelector("textarea,input");
      field?.select();
    }
    timer = setTimeout(() => (button.textContent = caption), 1700);
  });
}

export const testPrompt =
  "Use the reddit-markdown MCP server to call reddit_status. Tell me whether Chrome is reachable and which access mode is enabled. Do not open a page.";
