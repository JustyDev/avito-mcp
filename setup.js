import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  chmodSync,
  existsSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
process.chdir(import.meta.dirname);
const manifest = JSON.parse(readFileSync("extension/manifest.json"));
const localId = createHash("sha256")
  .update(Buffer.from(manifest.key, "base64"))
  .digest("hex")
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
const args = process.argv.slice(2);
const store = args.find(arg => arg.startsWith("--id="));
const id = store ? store.slice(5) : localId;
if (!/^[a-p]{32}$/.test(id)) throw Error("Неверный ID расширения Chrome");
const name = "local.avito_mcp.chrome";
const support = join(homedir(), "Library/Application Support");
const known = [
  "Google/Chrome",
  "Google/Chrome Beta",
  "Google/Chrome Dev",
  "Google/Chrome Canary",
  "Chromium",
  "Yandex/YandexBrowser",
  "BraveSoftware/Brave-Browser",
  "Microsoft Edge",
  "Microsoft Edge Beta",
  "Microsoft Edge Dev",
  "Vivaldi",
  "com.operasoftware.Opera",
  "com.operasoftware.OperaGX",
  "Arc/User Data",
  "company.thebrowser.Browser",
  "Sidekick",
  "Thorium",
  "ungoogled-chromium",
];
const bases = new Set(
  known
    .map((key) => join(support, key))
    .filter((base) => existsSync(base))
    .map((base) => join(base, "NativeMessagingHosts")),
);
for (const arg of args) {
  if (arg === store) continue;
  if (!arg.endsWith("/NativeMessagingHosts"))
    throw Error("Укажите полный путь к каталогу NativeMessagingHosts");
  bases.add(resolve(arg));
}
if (!bases.size)
  throw Error("Браузер не найден. Передайте путь к NativeMessagingHosts.");
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
// Browser-launched processes may have no access to macOS Documents.
const runtime = join(support, "avito-mcp", "runtime");
mkdirSync(runtime, { recursive: true, mode: 0o700 });
for (const file of ["bridge.js", "host.js"]) {
  writeFileSync(join(runtime, file), readFileSync(file), { mode: 0o600 });
}
writeFileSync(join(runtime, "package.json"), '{"type":"module"}\n', {mode:0o600});
const path = join(runtime, "launcher");
writeFileSync(
  path,
  "#!/bin/sh\nexec " +
    quote(process.execPath) +
    " " +
    quote(join(runtime, "host.js")) +
    "\n",
);
chmodSync(path, 0o700);
for (const base of bases) {
  mkdirSync(base, { recursive: true });
  console.log(base);
  writeFileSync(
    join(base, name + ".json"),
    JSON.stringify(
      {
        name,
        path,
        description: "Авито MCP",
        type: "stdio",
        allowed_origins: ["chrome-extension://" + id + "/"],
      },
      null,
      2,
    ),
  );
}
if (store) console.log("Chrome Web Store ID:", id);
else console.log("Load unpacked:", join(process.cwd(), "extension"), id);
