const el = (id) => document.getElementById(id);
const labels = {
  price: "Цена, ₽",
  title: "Заголовок",
  description: "Описание",
};
async function show(action = "status", id) {
  el("actions").hidden = true;
  const { disabled, connected, pending, last, error, reason } =
    await chrome.runtime
      .sendMessage({ action, id })
      .catch((e) => ({ error: e.message }));
  el("intro").hidden = !disabled;
  el("main").hidden = !!disabled;
  if (disabled) return;
  el("state").className = connected ? "ok" : "";
  el("state").textContent =
    error ||
    (connected ? "Локальный мост подключён" : "Нет соединения с мостом");
  el("setup").hidden = !!(connected || error || pending);
  el("command").textContent = "npm run setup -- --id=" + chrome.runtime.id;
  el("heading").textContent = error
    ? "Ошибка"
    : connected
      ? "Статус"
      : "Настройка моста";
  el("details").textContent =
    error ||
    last ||
    (connected ? "Нет запросов на подтверждение" : reason || "");
  if (!pending) return;
  const { operation, target, context } = pending.preview;
  const { url, recipient, text, title, changes } = pending.preview;
  const click = operation === "click";
  const fill = operation === "fill";
  el("heading").textContent = click
    ? "Нажатие на Авито"
    : changes
      ? "Правки объявления"
      : "Получатель · " + recipient;
  const diff = changes
    ?.map(
      (c) =>
        (fill ? c.field : labels[c.field] || c.field) +
        "\nБыло: " +
        c.from +
        "\nБудет: " +
        c.to,
    )
    .join("\n\n");
  el("details").textContent = [
    title,
    context,
    click ? "Нажать «" + target + "»" : diff || text,
    url,
  ]
    .filter(Boolean)
    .join("\n\n");
  el("warning").textContent = click
    ? "Проверьте действие, все введённые данные и стоимость на странице. Кнопка может сразу опубликовать объявление или подключить услугу."
    : changes
      ? "Проверьте все поля формы. Авито может сохранить и другие правки."
      : "Проверьте получателя и текст сообщения.";
  el("yes").textContent = click
    ? "Подтвердить нажатие"
    : fill
      ? "Заполнить поля"
      : changes
        ? "Сохранить изменения"
        : "Отправить сообщение";
  el("yes").onclick = () => show("approve", pending.id);
  el("no").onclick = () => show("cancel", pending.id);
  el("actions").hidden = false;
}
el("enable").onclick = () => show("enable");
el("disable").onclick = () => show("disable");
show();
