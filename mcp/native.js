import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { directory, endpoint, marker } from "./ipc.js";
import { fileURLToPath } from "node:url";

// Chrome checks allowed_origins in the installed native host manifest.
if (!/^chrome-extension:\/\/[a-p]{32}\/$/.test(process.argv[2] ?? "")) process.exit(1);

const nonce = randomBytes(24).toString("hex");
const key = randomBytes(24).toString("hex");
const clients = new Map();
const config = {
  command: process.execPath,
  args: [fileURLToPath(new URL("./server.js", import.meta.url))],
};
const server = createServer((socket) => {
  const id = randomUUID();
  let input = "";
  socket.setTimeout(30000, () => socket.destroy());
  socket.setEncoding("utf8");
  socket.on("error", () => socket.destroy());
  socket.on("close", () => clients.delete(id));
  socket.on("data", (chunk) => {
    input += chunk;
    if (input.length > 8192 || clients.size >= 8) return socket.destroy();
    if (!input.endsWith("\n")) return;
    if (clients.has(id)) return socket.destroy();
    try {
      const request = JSON.parse(input);
      if (request.key !== key) return socket.destroy();
      clients.set(id, socket);
      send({ id, command: request.command });
    } catch {
      socket.destroy();
    }
  });
});

// Native Messaging frames are length-prefixed, unlike MCP's line-delimited stdio.
function send(value) {
  const bytes = Buffer.from(JSON.stringify(value));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(bytes.length);
  process.stdout.write(Buffer.concat([length, bytes]));
}

let buffer = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const size = buffer.readUInt32LE(0);
    if (size > 1024 * 1024) process.exit(1);
    if (buffer.length < size + 4) return;
    const reply = JSON.parse(buffer.subarray(4, size + 4).toString("utf8"));
    buffer = buffer.subarray(size + 4);
    if (reply.type === "probe" && !server.listening) {
      send({ config });
      continue;
    }
    if (reply.type === "start" && !server.listening) {
      server.listen(endpoint(nonce), () => {
        mkdirSync(directory, { recursive: true, mode: 0o700 });
        writeFileSync(marker, nonce + key, { mode: 0o600 });
        send({ ready: true, config });
      });
      continue;
    }
    clients.get(reply.id)?.end(JSON.stringify(reply));
    clients.delete(reply.id);
  }
});

process.stdin.on("end", () => process.exit(0));
process.stdout.on("error", () => process.exit(0));
process.on("exit", () => {
  try {
    if (readFileSync(marker, "utf8") === nonce + key) unlinkSync(marker);
  } catch {
    /* Already closed. */
  }
  if (process.platform !== "win32") {
    try {
      unlinkSync(endpoint(nonce));
    } catch {
      /* No socket left. */
    }
  }
});
