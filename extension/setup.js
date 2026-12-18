import { ask, bindCopy, describe, testPrompt } from "./agent-ui.js";

const $ = (selector) => document.querySelector(selector);
const id = chrome.runtime.id;
let state = {},
  config,
  busy = false,
  codex = true,
  issue = "";
const site = "https://www.reddit.com/*";

function showClient(useCodex) {
  codex = useCodex;
  $("#codex").setAttribute("aria-pressed", String(codex));
  $("#other").setAttribute("aria-pressed", String(!codex));
  $("#command").value = "node mcp/setup.mjs " + id + (codex ? " --codex" : "");
  $("#generic").hidden = codex;
  $("#client-hint").textContent = codex
    ? "Installs the helper for this user and registers reddit-markdown in the Codex CLI. Open a new thread to pick up the tools."
    : "Installs the helper and prints the stdio configuration. Your client needs to run on this computer.";
}

function display() {
  const [title, detail, tone] = describe(state);
  if (state.config) config = state.config;
  $("#state").textContent =
    state.sharing || state.connecting
      ? title
      : config
        ? "Helper installed · Access off"
        : "Agent access off";
  $("#detail").textContent =
    state.sharing || state.connecting
      ? detail
      : config
        ? "Chrome can reach the helper. Enable an access mode to let a client use it."
        : "Already installed? Check the local helper to verify the connection.";
  $("#signal").dataset.state = config && !state.sharing ? "ready" : tone;
  $("#issue").textContent = issue || state.error || "";
  $("#issue").hidden = !$("#issue").textContent;
  $("#automatic").textContent = state.automatic
    ? "Turn off automatic tabs"
    : "Enable automatic tabs";
  $("#automatic").disabled = busy || (!state.automatic && state.sharing);
  $("#stop").hidden = !state.sharing || state.automatic;
  $("#check").disabled = busy;
  $("#stop").disabled = busy;
  $("#config-block").hidden = !config;
  if (config)
    $("#config").value = JSON.stringify({ mcpServers: { "reddit-markdown": config } }, null, 2);
}

async function refresh() {
  if (busy) return;
  const next = await ask("status");
  if (!busy) {
    state = next;
    display();
  }
}

async function act(type) {
  if (busy) return;
  busy = true;
  issue = "";
  display();
  try {
    if (type === "enable" || type === "probe") {
      const required = { permissions: ["nativeMessaging"] };
      if (type === "enable") required.origins = [site];
      if (!(await chrome.permissions.request(required)))
        throw new Error("Chrome didn’t grant access. Manual export is still available.");
    }
    const reply = await ask(type);
    if (reply.error) throw new Error(reply.error);
    state = reply;
  } catch (e) {
    if (type === "probe") config = undefined;
    issue = e.message + " Check the setup command and try again.";
    state = await ask("status");
  } finally {
    busy = false;
    display();
  }
}

$("#codex").onclick = () => showClient(true);
$("#other").onclick = () => showClient(false);
$("#automatic").onclick = () => act(state.automatic ? "stop" : "enable");
$("#check").onclick = () => act("probe");
$("#stop").onclick = () => act("stop");
$("#extension-id").textContent = id;
$("#prompt").value = testPrompt;
bindCopy($("#copy-command"), () => $("#command").value);
bindCopy($("#copy-config"), () => $("#config").value);
bindCopy($("#copy-prompt"), () => testPrompt);
showClient(true);
await refresh();
setInterval(() => refresh().catch(() => {}), 1500);
