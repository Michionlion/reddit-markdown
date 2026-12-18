import { createConnection } from "node:net";
import { readFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

// A fresh, unguessable local pipe is created on each explicit share.
// Neither the agent nor the browser listens on a network port.
const base =
  process.platform === "win32"
    ? process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local")
    : homedir();
export const directory =
  process.env.REDDIT_MARKDOWN_STATE_DIR || join(base, ".reddit-markdown-mcp");
export const marker = join(directory, "session");
export const endpoint = (nonce) =>
  process.platform === "win32"
    ? "\\\\.\\pipe\\reddit-markdown-" + nonce
    : join(tmpdir(), "reddit-markdown-" + nonce + ".sock");

export const disconnected =
  "No shared Reddit tab. Open Reddit in Chrome, click Reddit Markdown and choose Share this tab.";

export async function request(command) {
  const session = await readFile(marker, "utf8").catch(() => "");
  if (!/^[a-f0-9]{96}$/.test(session)) throw new Error(disconnected);
  const nonce = session.slice(0, 48);
  return new Promise((resolve, reject) => {
    const socket = createConnection(endpoint(nonce));
    let response = "";
    socket.setEncoding("utf8");
    socket.setTimeout(30000, () => socket.destroy(new Error("Chrome timed out.")));
    socket.on("connect", () =>
      socket.write(JSON.stringify({ key: session.slice(48), command }) + "\n"),
    );
    socket.on("data", (chunk) => {
      response += chunk;
      if (response.length > 1000000) socket.destroy(new Error("Response too long."));
    });
    socket.on("error", () => reject(new Error(disconnected)));
    socket.on("end", () => {
      try {
        const result = JSON.parse(response);
        if (result.error) reject(new Error(result.error));
        else resolve(result.data);
      } catch {
        reject(new Error(disconnected));
      }
    });
  });
}
