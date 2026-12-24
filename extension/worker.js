import { page } from "./page.js";
let ready = false,
  reason = "",
  port,
  pending,
  last,
  busy = false;
let enabled = false;
const loaded = chrome.storage.local.get("enabled").then(data => {
  enabled = data.enabled === true;
});
async function connect() {
  await loaded;
  if (!enabled) return;
  if (port) return;
  reason = "";
  port = chrome.runtime.connectNative("local.avito_mcp.chrome");
  const channelPort = port;
  port.onDisconnect.addListener(() => {
    if (port !== channelPort) return;
    ready = false;
    reason = chrome.runtime.lastError?.message || "Disconnected";
    port = null;
    badge();
  });
  port.onMessage.addListener(async ({ id, method, args, type }) => {
    if (!enabled || channelPort !== port) return;
    if (type === "ready") {
      ready = true;
      badge();
      return;
    }
    const channel = port;
    try {
      channel.postMessage({ id, result: await run(method, args) });
    } catch (e) {
      if (port === channel) channel.postMessage({ id, error: e.message });
    }
  });
  port.postMessage({ type: "ping" });
  badge();
}
function badge() {
  chrome.action.setBadgeText({ text: pending ? "1" : ready ? "" : "!" });
}
function status() {
  if (pending && Date.now() > pending.expires) {
    pending = null;
    last = "Срок подтверждения истёк";
    badge();
  }
  return {
    connected: ready,
    reason,
    pending: pending
      ? { id: pending.id, preview: pending.preview, expires: pending.expires }
      : null,
    last,
  };
}
async function active() {
  const [tab] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  if (!tab?.url || !/^https:\/\/(www\.)?avito\.ru\//.test(tab.url))
    throw Error("Откройте вкладку Авито на переднем плане");
  return tab;
}
async function execute(tabId, method, args, approval) {
  const [entry] = await chrome.scripting.executeScript({
    target: approval
      ? { tabId, documentIds: [approval.documentId] }
      : { tabId },
    func: page,
    args: [method, args, approval?.preview || null],
  });
  if (!entry?.result || entry.result.error)
    throw Error(entry?.result?.error || "Страница недоступна");
  return entry;
}
async function read(url, method, args) {
  const tab = await chrome.tabs.create({ url, active: false });
  let error,
    keep = false;
  try {
    for (let i = 0; i < 32; i++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const state = await chrome.tabs.get(tab.id);
      if (state.active) keep = true;
      if (state.status !== "complete") continue;
      if (
        !state.url ||
        (method === "item"
          ? new URL(state.url).pathname.split("_").at(-1) !==
            new URL(url).pathname.split("_").at(-1)
          : new URL(state.url).searchParams.get("q") !== args.query)
      ) {
        keep = true;
        throw Error("Авито перенаправил запрос. Проверьте вкладку.");
      }
      try {
        return (await execute(tab.id, method, args)).result;
      } catch (e) {
        error = e;
        if (e.message.includes("проверку")) break;
      }
    }
    keep = true;
    throw error || Error("Страница не загрузилась");
  } finally {
    const state = await chrome.tabs.get(tab.id).catch(() => null);
    if (
      !keep &&
      state &&
      !state.active &&
      state.url?.startsWith("https://www.avito.ru/") &&
      (method === "item"
        ? new URL(state.url).pathname === new URL(url).pathname
        : new URL(state.url).searchParams.get("q") === args.query)
    )
      await chrome.tabs.remove(tab.id);
  }
}
async function run(method, args) {
  status();
  if (method === "status") return status();
  if (method === "search") {
    const url = new URL("https://www.avito.ru/" + args.city);
    url.searchParams.set("q", args.query);
    url.searchParams.set("p", args.page);
    return read(url.href, method, args);
  }
  if (method === "item") {
    const url = new URL(args.url);
    if (
      !["https://www.avito.ru", "https://avito.ru"].includes(url.origin) ||
      url.username ||
      url.password ||
      !/^\/[\w-]+\/[\w-]+\/[\w-]+_\d{6,}\/?$/.test(url.pathname)
    )
      throw Error("Нужна прямая ссылка на объявление Авито");
    return read("https://www.avito.ru" + url.pathname, method, args);
  }
  const tab = await active();
  if (["current", "chat", "my_listings"].includes(method))
    return (await execute(tab.id, method, args)).result;
  if (!["prepare_message", "prepare_edit"].includes(method))
    throw Error("Неизвестный метод");
  if (pending || busy) throw Error("Сначала завершите предыдущий запрос");
  busy = true;
  try {
    const { result, documentId } = await execute(tab.id, method, args);
    pending = {
      id: crypto.randomUUID(),
      tabId: tab.id,
      href: tab.url,
      documentId,
      method,
      args,
      preview: result,
      expires: Date.now() + 120000,
    };
    last = null;
    badge();
    return {
      ...status(),
      instruction:
        "Нажмите значок расширения Авито MCP и проверьте действие. Пока ничего не отправлено.",
    };
  } finally {
    busy = false;
  }
}
async function popup(msg) {
  await loaded;
  if (msg.action === "enable" || msg.action === "disable") {
    enabled = msg.action === "enable";
    if (!enabled) {
      port?.disconnect();
      port = pending = last = null;
      ready = false;
      badge();
    }
    await chrome.storage.local.set({ enabled });
    msg.action = "status";
  }
  if (!enabled) return { disabled: true };
  status();
  if (msg.action === "status") {
    await connect();
    for (let i = 0; i < 30 && port && !ready; i++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    return status();
  }
  if (!pending || pending.id !== msg.id) throw Error("Запрос устарел");
  const task = pending;
  pending = null;
  badge();
  if (msg.action !== "approve") {
    last = "Отменено";
    return status();
  }
  busy = true;
  try {
    const tab = await active();
    if (tab.id !== task.tabId || tab.url !== task.href)
      throw Error("Вкладка изменилась");
    last = (await execute(tab.id, task.method, task.args, task)).result;
  } catch (e) {
    last = "Проверьте страницу. " + e.message;
  } finally {
    busy = false;
  }
  return status();
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL("popup.html")) return;
  popup(msg).then(reply, (e) => reply({ error: e.message }));
  return true;
});
chrome.alarms.onAlarm.addListener(() => {
  status();
  connect();
});
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.alarms.create("reconnect", { periodInMinutes: 1 });
connect();
