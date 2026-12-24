import { dir } from "./bridge.js";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { unlinkSync } from "node:fs";
const path = join(dir, process.pid + ".sock");
process.umask(0o077);
const pending = new Map();
createServer((socket) => {
  const id = randomUUID();
  socket.setTimeout(34000, () => socket.destroy());
  socket.on("error", () => socket.destroy());
  socket.on("close", () => pending.delete(id));
  let body = "";
  socket.setEncoding("utf8").on("data", (chunk) => {
    body += chunk;
    if (body.length > 32000) return socket.destroy();
    if (!body.includes("\n")) return;
    socket.pause();
    try {
      const { method, args } = JSON.parse(body);
      const msg = Buffer.from(JSON.stringify({ id, method, args }));
      const header = Buffer.alloc(4);
      header.writeUInt32LE(msg.length);
      pending.set(id, socket);
      process.stdout.write(Buffer.concat([header, msg]));
    } catch {
      socket.destroy();
    }
  });
}).listen(path);
let buf = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= 4) {
    const len = buf.readUInt32LE();
    if (len > 2000000) process.exit(1);
    if (buf.length < 4 + len) return;
    const msg = JSON.parse(buf.subarray(4, 4 + len));
    buf = buf.subarray(4 + len);
    if (msg.type === "ping") {
      const body = Buffer.from(JSON.stringify({ type: "ready" }));
      const header = Buffer.alloc(4);
      header.writeUInt32LE(body.length);
      process.stdout.write(Buffer.concat([header, body]));
      continue;
    }
    pending.get(msg.id)?.end(JSON.stringify(msg));
  }
});
process.stdin.on("end", () => process.exit());
process.on("exit", () => {
  try {
    unlinkSync(path);
  } catch {}
});
