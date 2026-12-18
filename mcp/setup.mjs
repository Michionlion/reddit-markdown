#!/usr/bin/env node
// Run from the downloaded folder. Only this helper needs Node.js.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const source = dirname(fileURLToPath(import.meta.url));
const home = homedir();
const windows = process.platform === "win32";
const mac = process.platform === "darwin";
const local = process.env.LOCALAPPDATA || join(home, "AppData", "Local");
const config = mac
  ? join(home, "Library", "Application Support")
  : process.env.XDG_CONFIG_HOME || join(home, ".config");
const destination = windows
  ? join(local, "Programs", "RedditMarkdownMCP")
  : join(home, ".local", "share", "reddit-markdown-mcp");
const hostName = "com.reddit_markdown.bridge";
const hostKey = "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\" + hostName;
const args = process.argv.slice(2);
const browser = args.includes("--chromium")
  ? mac
    ? "Chromium"
    : "chromium"
  : mac
    ? "Google/Chrome"
    : "google-chrome";
const manifest = windows
  ? join(destination, "host.json")
  : join(config, browser, "NativeMessagingHosts", hostName + ".json");
const launcher = join(destination, windows ? "launch.cmd" : "launch.sh");
const server = join(destination, "server.js");
const node = process.execPath;
const json = (obj) => JSON.stringify(obj, null, 2) + "\n";
const run = (exe, params, options = {}) =>
  execFileSync(exe, params, { windowsHide: true, stdio: "inherit", ...options });

function registerCodex() {
  try {
    run("codex", ["mcp", "add", "reddit-markdown", "--", node, server]);
  } catch (error) {
    // npm can expose only a .cmd launcher on Windows. Keep paths out of the
    // command text, including spaces and shell characters in the user folder.
    if (!windows || error.code !== "ENOENT") throw error;
    run(
      "cmd.exe",
      ["/d", "/v:off", "/c", 'codex.cmd mcp add reddit-markdown -- "%RM_NODE%" "%RM_SERVER%"'],
      {
        windowsVerbatimArguments: true,
        env: { ...process.env, RM_NODE: node, RM_SERVER: server },
      },
    );
  }
}

function checkRegistration() {
  if (windows) {
    let output;
    try {
      output = run("reg.exe", ["query", hostKey, "/ve"], { stdio: "pipe", encoding: "utf8" });
    } catch (e) {
      if (e.status === 1) return false;
      throw e;
    }
    if (!output.toLowerCase().includes(manifest.toLowerCase()))
      throw Error("Another installation owns this native host.");
    return true;
  }
  if (!existsSync(manifest)) return false;
  if (JSON.parse(readFileSync(manifest, "utf8")).path !== launcher)
    throw Error("Another installation owns this native host.");
  return true;
}
function setup() {
  if (Number(process.versions.node.split(".")[0]) < 22) throw Error("Install Node.js 22 or newer.");
  if (args.includes("--unregister")) {
    if (checkRegistration()) {
      if (windows) run("reg.exe", ["delete", hostKey, "/ve", "/f"]);
      else unlinkSync(manifest);
    }
    console.log(
      "Native messaging registration removed. You can remove the helper folder after closing your clients.",
      destination,
    );
    return;
  }
  const id = args[0];
  if (!/^[a-p]{32}$/.test(id) || args.slice(1).some((a) => !["--codex", "--chromium"].includes(a)))
    throw Error("Usage: node mcp/setup.mjs EXTENSION_ID [--codex] [--chromium]");
  checkRegistration();
  mkdirSync(destination, { recursive: true, mode: 0o700 });
  if (realpathSync(destination) === realpathSync(source))
    throw Error("Run setup from the extracted download.");
  for (const name of ["package.json", "package-lock.json", "native.js", "server.js", "ipc.js"]) {
    copyFileSync(join(source, name), join(destination, name));
  }
  copyFileSync(join(source, "..", "LICENSE"), join(destination, "LICENSE"));
  const flags = ["ci", "--omit=dev", "--no-fund", "--no-audit", "--ignore-scripts"];
  if (windows) {
    const cli = join(dirname(node), "node_modules", "npm", "bin", "npm-cli.js");
    if (existsSync(cli)) run(node, [cli, ...flags], { cwd: destination });
    else run("cmd.exe", ["/d", "/c", "npm.cmd", ...flags], { cwd: destination });
  } else run("npm", flags, { cwd: destination });

  const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
  const script = windows
    ? '@echo off\r\n"' + node.replaceAll("%", "%%") + '" "%~dp0native.js" %*\r\n'
    : "#!/bin/sh\nexec " + quote(node) + " " + quote(join(destination, "native.js")) + ' "$@"\n';
  writeFileSync(launcher, script, { mode: 0o700 });
  mkdirSync(dirname(manifest), { recursive: true, mode: 0o700 });
  writeFileSync(
    manifest,
    json({
      name: hostName,
      description: "Reddit Markdown local agent bridge",
      path: launcher,
      type: "stdio",
      allowed_origins: ["chrome-extension://" + id + "/"],
    }),
    { mode: 0o600 },
  );
  if (windows) run("reg.exe", ["add", hostKey, "/ve", "/t", "REG_SZ", "/d", manifest, "/f"]);
  console.log("Reddit Markdown helper installed for extension", id);
  console.log(
    "For clients that use mcpServers JSON:\n" +
      json({ mcpServers: { "reddit-markdown": { command: node, args: [server] } } }),
  );
  if (args.includes("--codex")) {
    try {
      registerCodex();
    } catch {
      throw Error(
        'Helper installed. Register it with Codex from your terminal:\ncodex mcp add reddit-markdown -- "' +
          node +
          '" "' +
          server +
          '"',
      );
    }
    console.log("Open a new Codex thread and ask it to call reddit_status.");
  }
}
try {
  setup();
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
