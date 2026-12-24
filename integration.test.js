import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { page } from "./extension/page.js";

test("MCP stdio → Unix socket → native messaging", async (t) => {
  const HOME = mkdtempSync("/tmp/avtest-");
  const host = spawn(process.execPath, ["host.js"], {
    env: { ...process.env, HOME },
  });
  const client = new Client({ name: "test", version: "1" });
  t.after(async () => {
    await client.close();
    host.kill();
    rmSync(HOME, { recursive: true, force: true });
  });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["server.js"],
      env: { HOME },
    }),
  );
  assert.equal((await client.listTools()).tools.length, 8);
  const hello = once(host.stdout, "data");
  const ping = Buffer.from('{"type":"ping"}');
  const size = Buffer.alloc(4);
  size.writeUInt32LE(ping.length);
  host.stdin.write(Buffer.concat([size, ping]));
  const [reply] = await hello;
  assert.equal(JSON.parse(reply.subarray(4)).type, "ready");
  const data = once(host.stdout, "data");
  const response = client.callTool({ name: "avito_status", arguments: {} });
  const [buf] = await data;
  assert.equal(buf.readUInt32LE(), buf.length - 4);
  const { id, method } = JSON.parse(buf.subarray(4));
  assert.equal(method, "status");
  const body = Buffer.from(JSON.stringify({ id, result: { connected: true } }));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length);
  host.stdin.write(header);
  host.stdin.write(body);
  assert.equal(JSON.parse((await response).content[0].text).connected, true);
});
test("Chrome extension and simulated Avito pages", async (t) => {
  const ext = resolve("extension");
  const context = await chromium.launchPersistentContext("", {
    executablePath: process.env.CHROME || chromium.executablePath(),
    headless: true,
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  t.after(() => context.close());
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker", { timeout: 5000 }));
  assert.match(worker.url(), /worker.js/);
  const popup = await context.newPage();
  await popup.goto(new URL("popup.html",worker.url()).href);
  await popup.locator("#enable").waitFor({timeout:3000});
  assert.equal(await worker.evaluate(() => chrome.storage.local.get("enabled").then(v => v.enabled)), undefined);
  await popup.locator("#enable").click();
  await popup.locator("#disable").waitFor({timeout:5000});
  assert.equal(await worker.evaluate(() => chrome.storage.local.get("enabled").then(v => v.enabled)), true);
  await popup.locator("#disable").click();
  await popup.locator("#enable").waitFor({timeout:3000});
  assert.equal(await worker.evaluate(() => chrome.storage.local.get("enabled").then(v => v.enabled)), false);
  await popup.close();
  const tab = context.pages()[0];
  await context.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<html lang="ru"><body></body></html>',
    }),
  );
  const load = async (path, body) => {
    await tab.goto("https://www.avito.ru/" + path);
    await tab.setContent(body);
  };
  const invoke = (method, args = {}, preview = null) =>
    tab.evaluate(
      "(" +
        page.toString() +
        ")(..." +
        JSON.stringify([method, args, preview]) +
        ")",
    );
  await load(
    "moskva",
    '<section data-marker="item"><a data-marker="item-title" href="/moskva/audio/test_1234567">Колонка</a><span data-marker="item-price">500 ₽</span></section>',
  );
  assert.equal((await invoke("search", { limit: 5 })).items[0].price, "500 ₽");
  await load(
    "moskva/audio/test_1234567",
    '<h1>Колонка</h1><div itemprop="description">Описание</div>',
  );
  assert.equal((await invoke("item")).description, "Описание");
  await load(
    "profile/messenger/42",
    '<h1 data-marker="chat-header/title">Иван</h1><textarea placeholder="Сообщение"></textarea><button aria-label="Отправить" onclick="this.textContent=1">0</button>',
  );
  const msg = { text: "Привет" };
  const preview = await invoke("prepare_message", msg);
  assert.equal(preview.recipient, "Иван");
  assert.equal(await tab.inputValue("textarea"), "");
  assert.ok(
    (await invoke("prepare_message", msg, { ...preview, recipient: "Мария" }))
      .error,
  );
  assert.equal(await tab.innerText("button"), "0");
  await invoke("prepare_message", msg, preview);
  assert.equal(await tab.innerText("button"), "1");
  assert.ok((await invoke("prepare_message", msg)).error);
  await load(
    "edit/1234567",
    '<input name="title" value="Тест"><input name="price" value="100"><button onclick="this.textContent=1">Сохранить</button>',
  );
  const edit = await invoke("prepare_edit", { price: 200 });
  assert.equal(await tab.inputValue("[name=price]"), "100");
  await invoke("prepare_edit", { price: 200 }, edit);
  assert.equal(await tab.innerText("button"), "1");
  assert.equal(await tab.inputValue("[name=price]"), "200");
});
