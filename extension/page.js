// Serialized by chrome.scripting. Keep all DOM helpers inside this function.
export function page(method, args, approved) {
  try {
    if (!["https://www.avito.ru", "https://avito.ru"].includes(location.origin))
      throw Error("Требуется страница Авито");
    const all = (s) => Array.from(document.querySelectorAll(s));
    const first = (s, root = document) => root.querySelector(s);
    const text = (e) => (e?.innerText || e?.content || "").trim();
    const get = (s, root) => text(first(s, root));
    const visible = (e) =>
      e.getClientRects().length && getComputedStyle(e).visibility === "visible";
    function one(s) {
      const hits = all(s).filter(visible);
      if (hits.length !== 1)
        throw Error(
          "Не удалось однозначно определить элемент формы. Проверьте открытую страницу.",
        );
      return hits[0];
    }
    const url = location.origin + location.pathname;
    if (
      first('iframe[src*="captcha"],[data-marker="captcha"]') ||
      /доступ ограничен|пройдите проверку|вы не робот/i.test(
        document.title + " " + get("h1"),
      )
    )
      throw Error("Авито запросил проверку. Пройдите её вручную в Chrome.");
    if (method === "chat" || method === "prepare_message") {
      if (!/^\/(?:profile\/)?messenger\/[^/]+/.test(location.pathname))
        throw Error("Откройте отдельный диалог Авито");
      const recipient = text(
        one(
          '[data-marker="messenger/channel-header/title"],[data-marker="channel-header/title"],[data-marker="chat-header/title"],[data-marker="messenger/channel-header"]',
        ),
      ).slice(0, 500);
      if (!recipient) throw Error("Нет заголовка диалога");
      if (method === "chat") {
        const messages = all(
          '[data-marker="message/text"],[data-marker="messenger/message/text"],[data-marker="message-content"]',
        )
          .filter(visible)
          .slice(-args.limit)
          .map((e) => text(e).slice(0, 3000));
        if (!messages.length) throw Error("Нет доступных сообщений");
        return { url, recipient, messages };
      }
      const input = one(
        'textarea[data-marker*="message"],[data-marker*="messenger"] textarea,textarea[placeholder*="сообщение" i],textarea[placeholder*="Сообщение"]',
      );
      if (input.value) throw Error("В чате уже есть черновик");
      const preview = { url, recipient, text: args.text };
      if (!approved) return preview;
      verify(preview);
      setValue(input, args.text);
      const button = one(
        'button[data-marker="messenger/send-button"],button[data-marker="send-button"],button[aria-label="Отправить"],button[data-marker="message/send"]',
      );
      if (
        button.form !== input.form ||
        button.disabled ||
        input.value !== args.text
      )
        throw Error("Проверьте черновик вручную");
      button.click();
      return "Нажата кнопка отправки. Доставку проверьте в чате.";
    }
    if (method === "prepare_edit") {
      if (!/(?:\/edit(?:\/|$)|\/edit_item\/)/.test(location.pathname))
        throw Error("Откройте форму редактирования объявления");
      const selectors = {
        title: 'input[name="title"],input[data-marker="title/input"]',
        price: 'input[name="price"],input[data-marker="price/input"]',
        description:
          'textarea[name="description"],textarea[data-marker="description/input"]',
      };
      const fields = Object.keys(selectors).filter(
        (k) => args[k] !== undefined,
      );
      if (!fields.length) throw Error("Укажите правки");
      const inputs = fields.map((k) => one(selectors[k]));
      const preview = {
        url,
        title: one(selectors.title).value,
        changes: fields.map((field, i) => ({
          field,
          from: inputs[i].value,
          to: String(args[field]),
        })),
      };
      if (!approved) return preview;
      verify(preview);
      const form = inputs[0].form;
      if (inputs.some((e) => e.form !== form))
        throw Error("Поля относятся к разным формам");
      const button = all("button").filter(
        (e) =>
          e.form === form &&
          visible(e) &&
          /^(Сохранить|Сохранить изменения)$/.test(text(e)),
      );
      if (button.length !== 1) throw Error("Нет однозначной кнопки сохранения");
      fields.forEach((k, i) => setValue(inputs[i], String(args[k])));
      if (
        button[0].disabled ||
        !button[0].isConnected ||
        inputs.some(
          (e, i) => !e.isConnected || e.value !== String(args[fields[i]]),
        )
      )
        throw Error("Проверьте заполненную форму вручную");
      button[0].click();
      return "Нажата кнопка сохранения. Проверьте результат на Авито.";
    }
    function verify(now) {
      if (
        JSON.stringify(now) !== JSON.stringify(approved) ||
        document.visibilityState !== "visible"
      )
        throw Error("Страница изменилась. Создайте запрос заново.");
    }
    function setValue(e, value) {
      if (e.disabled || e.readOnly) throw Error("Поле недоступно");
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(e),
        "value",
      ).set.call(e, value);
      e.dispatchEvent(new Event("input", { bubbles: true }));
      e.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (
      method === "my_listings" &&
      !/^\/profile\/(?:items|listings|ads)(?:\/|$)/.test(location.pathname)
    )
      throw Error("Откройте «Мои объявления»");
    const price =
      '[itemprop="price"],[data-marker="item-price"],[data-marker="item-view/item-price"]';
    if (
      method === "item" ||
      (method === "current" && /_\d{6,}\/?$/.test(location.pathname))
    ) {
      const title = get("h1");
      const description = get(
        '[data-marker="item-view/item-description"],[itemprop="description"]',
      );
      if (!title || !description)
        throw Error("Карточка недоступна или разметка изменилась");
      return {
        url,
        title,
        price: get(price),
        description: description.slice(0, 12000),
        address: get('[data-marker="item-view/item-address"]'),
        seller: get('[data-marker="seller-info/name"]'),
      };
    }
    const items = [];
    for (const card of all(
      '[data-marker="item"],[data-marker="profile-item"],[data-marker="item-card"],[data-item-id]',
    )) {
      const link = first(
        'a[data-marker="item-title"],a[itemprop="url"],a[href*="_"]',
        card,
      );
      if (
        !link ||
        link.origin !== location.origin ||
        items.some((x) => x.url === link.origin + link.pathname)
      )
        continue;
      items.push({
        title: (
          get('[data-marker="item-title"],h2,h3', card) || text(link)
        ).slice(0, 250),
        url: link.origin + link.pathname,
        price: get(price, card),
        location: get(
          '[data-marker="item-address"],[data-marker="item-location"]',
          card,
        ),
        status: get('[data-marker="item-status"]', card),
      });
      if (items.length >= args.limit) break;
    }
    if (!items.length && !/ничего не найдено|нет объявлений/i.test(get("h1")))
      throw Error(
        "Карточки не найдены. Проверьте страницу, авторизацию или разметку Авито.",
      );
    return { url, items };
  } catch (e) {
    return { error: e.message };
  }
}
