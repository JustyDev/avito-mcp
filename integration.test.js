import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { page, listingPage } from "./extension/page.js";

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
  const tools = (await client.listTools()).tools;
  for (const name of [
    "open_listing",
    "listing_page",
    "listing_scroll",
    "prepare_listing",
    "prepare_listing_click",
  ]) {
    assert.ok(tools.some((t) => t.name === "avito_" + name));
  }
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
  await popup.goto(new URL("popup.html", worker.url()).href);
  await popup.locator("#enable").waitFor({ timeout: 3000 });
  assert.equal(
    await worker.evaluate(() =>
      chrome.storage.local.get("enabled").then((v) => v.enabled),
    ),
    undefined,
  );
  await popup.locator("#enable").click();
  await popup.locator("#disable").waitFor({ timeout: 5000 });
  assert.equal(
    await worker.evaluate(() =>
      chrome.storage.local.get("enabled").then((v) => v.enabled),
    ),
    true,
  );
  await popup.locator("#disable").click();
  await popup.locator("#enable").waitFor({ timeout: 3000 });
  assert.equal(
    await worker.evaluate(() =>
      chrome.storage.local.get("enabled").then((v) => v.enabled),
    ),
    false,
  );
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

test("dynamic listings in the extension's isolated world", async (t) => {
  const ext = resolve("extension");
  const ctx = await chromium.launchPersistentContext("", {
    executablePath: process.env.CHROME || chromium.executablePath(),
    headless: true,
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  t.after(() => ctx.close());
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 5000 }));
  await ctx.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: "<html lang=ru></html>" }),
  );
  const tab = ctx.pages()[0];
  await tab.goto("https://www.avito.ru/additem");
  await tab.setContent(`<h1>Создание</h1>
    <button onclick="document.querySelector('form').hidden=false">Электроника</button>
    <div style="cursor:pointer"><span>Аренда</span></div><form hidden onsubmit="event.preventDefault();this.dataset.sent='yes'">
    <input type=hidden value=secret>
    <label>Мощность<input type=number min=1 required></label>
    <label for=kind>Тип</label><select id=kind><option value=a>Один</option><option value=b>Два</option></select>
    <label>Доставка<input type=checkbox></label>
    <div contenteditable=true aria-label="Описание"></div>
    <div role=option tabindex=0 onclick="this.setAttribute('aria-selected','true')">Вариант</div>
    <div role=alert>Укажите адрес</div>
    <button>Разместить</button></form>`);
  const call = (method = "listing_page", args = {}, preview = null) =>
    worker.evaluate(`(async payload=>{
      const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
      const [entry]=await chrome.scripting.executeScript({
        target:{tabId:tab.id}, func:${listingPage.toString()}, args:payload,
      });
      return entry.result;
    })(${JSON.stringify([method, args, preview])})`);
  const find = (snap, label) =>
    snap.controls.find((c) => c.label === label).ref;
  const click = "prepare_listing_click",
    fill = "prepare_listing";
  let snap = await call();
  assert.equal(snap.total, 2);
  assert.ok(find(snap, "Аренда"));
  const category = { ref: find(snap, "Электроника") };
  assert.equal((await call("listing_scroll", category)).scrollY, 0);
  const go = await call(click, category);
  assert.equal(await tab.isVisible("form"), false);
  assert.match(await call(click, category, go), /нажат/);
  snap = await call();
  assert.deepEqual(snap.errors, ["Укажите адрес"]);
  assert.ok(!JSON.stringify(snap).includes("secret"));
  assert.equal((await call("listing_page", { limit: 1 })).nextOffset, 1);
  const fields = [
    ["Мощность", "120"],
    ["Тип", "b"],
    ["Доставка", true],
    ["Описание", "Пара колонок"],
  ].map(([label, value]) => ({ ref: find(snap, label), value }));
  const diff = await call(fill, { fields });
  assert.equal(diff.changes[1].to, "Два");
  assert.equal(await tab.inputValue("select"), "a");
  assert.ok((await call(fill, { fields }, { ...diff, title: "other" })).error);
  assert.match(await call(fill, { fields }, diff), /заполнены/);
  assert.equal(await tab.inputValue("select"), "b");
  assert.ok(await tab.isChecked("input[type=checkbox]"));
  assert.equal(await tab.innerText("[contenteditable]"), "Пара колонок");
  assert.equal(await tab.getAttribute("form", "data-sent"), null);
  assert.ok((await call(fill, { fields })).error);
  snap = await call();
  const submit = { ref: find(snap, "Разместить") };
  const preview = await call(click, submit);
  await tab
    .locator("form button")
    .evaluate((e) => e.replaceWith(e.cloneNode(true)));
  assert.ok((await call(click, submit, preview)).error);
  assert.equal(await tab.getAttribute("form", "data-sent"), null);
  const next = { ref: find(await call(), "Разместить") };
  await call(click, next, await call(click, next));
  assert.equal(await tab.getAttribute("form", "data-sent"), "yes");
  await tab.goto("https://www.avito.ru/items/12345/edit");
  await tab.setContent(
    '<label>Порода<input value="А"></label><button>Сохранить</button>',
  );
  const edit = { fields: [{ ref: find(await call(), "Порода"), value: "Б" }] };
  const change = await call(fill, edit);
  await tab.fill("input", "В");
  assert.ok((await call(fill, edit, change)).error);
  assert.equal(await tab.inputValue("input"), "В");
  await tab.setContent("<input type=password>");
  assert.ok((await call()).error);
  await tab.goto("https://www.avito.ru/profile/messenger/42");
  assert.ok((await call()).error);
});

test("worker restricts editor navigation and binds approval to the active tab", async (t) => {
  let receive, popup;
  const opened = [],
    executed = [],
    sent = [];
  let active = { id: 42, url: "https://www.avito.ru/additem" };
  const port = {
    onDisconnect: { addListener() {} },
    onMessage: {
      addListener(fn) {
        receive = fn;
      },
    },
    postMessage(data) {
      sent.push(data);
    },
  };
  globalThis.chrome = {
    storage: {
      local: { get: async () => ({ enabled: true, listingConsent: true }) },
    },
    runtime: {
      connectNative: () => port,
      getManifest: () => ({ version: "0.3.0" }),
      getURL: (path) => "chrome-extension://test/" + path,
      onMessage: {
        addListener(fn) {
          popup = fn;
        },
      },
      onStartup: { addListener() {} },
      onInstalled: { addListener() {} },
    },
    tabs: {
      create: async (opts) => opened.push(opts),
      query: async () => [active],
    },
    scripting: {
      executeScript: async (opts) => {
        executed.push(opts);
        return [
          {
            documentId: "doc",
            result: { operation: "click", target: "Далее" },
          },
        ];
      },
    },
    alarms: { create() {}, onAlarm: { addListener() {} } },
    action: { setBadgeText() {} },
  };
  t.after(() => delete globalThis.chrome);
  await import("./extension/worker.js");
  const call = async (method, args) => {
    await receive({ id: 1, method, args });
    return sent.at(-1);
  };
  await call("open_listing", { mode: "create" });
  await call("open_listing", {
    mode: "edit",
    url: "https://www.avito.ru/items/123/edit",
  });
  assert.ok(
    (
      await call("open_listing", {
        mode: "edit",
        url: "https://avito.ru.example.org/edit/123",
      })
    ).error,
  );
  assert.equal(opened.length, 2);
  assert.equal(opened[0].url, "https://www.avito.ru/additem");
  const prepare = async () =>
    (await call("prepare_listing_click", { ref: "test" })).result.pending.id;
  const approve = (id) =>
    new Promise((resolve) =>
      popup(
        { action: "approve", id },
        { url: chrome.runtime.getURL("popup.html") },
        resolve,
      ),
    );
  const pending = await prepare();
  active = { ...active, id: 43 };
  assert.match((await approve(pending)).last, /Вкладка изменилась/);
  assert.equal(executed.length, 1);
  await approve(await prepare());
  assert.equal(executed.at(-1).func.name, "listingPage");
  assert.deepEqual(executed.at(-1).target, { tabId: 43, documentIds: ["doc"] });
});
