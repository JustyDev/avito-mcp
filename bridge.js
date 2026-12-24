import net from "node:net";
import { homedir } from "node:os";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
export const dir = join(homedir(), "Library/Application Support/avito-mcp");
mkdirSync(dir, { recursive: true, mode: 0o700 });
export function request(method, args = {}) {
  const files = readdirSync(dir).filter(
    (f) => /^\d+\.sock$/.test(f) && alive(Number(f.split(".")[0])),
  );
  if (files.length !== 1)
    throw Error(
      files.length
        ? "Оставьте расширение включённым только в одном браузере и профиле"
        : "Откройте браузер и включите расширение Авито MCP",
    );
  return new Promise((resolve, reject) => {
    const conn = net.connect(join(dir, files[0]));
    conn.setTimeout(35000, () => conn.destroy(Error("Браузер не ответил")));
    conn.on("error", reject);
    conn.on("connect", () =>
      conn.write(JSON.stringify({ method, args }) + "\n"),
    );
    let body = "";
    conn.setEncoding("utf8").on("data", (s) => (body += s));
    conn.on("close", () => {
      try {
        const { error, result } = JSON.parse(body);
        if (error) throw Error(error);
        resolve(result);
      } catch (e) {
        reject(e);
      }
    });
  });
}
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
