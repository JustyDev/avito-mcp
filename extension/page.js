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
    // Chrome can reorder object keys across the scripting boundary.
    function canonical(value) {
      return JSON.stringify(value, (_, v) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, v[k]]),
            )
          : v,
      );
    }
    function verify(now) {
      if (
        canonical(now) !== canonical(approved) ||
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
      const edit =
        method === "my_listings" &&
        Array.from(card.querySelectorAll("a[href]")).find(
          (a) =>
            a.origin === location.origin &&
            visible(a) &&
            /\/(?:edit|edit_item)(?:\/|$)/.test(a.pathname),
        );
      items.push({
        editUrl: edit ? edit.origin + edit.pathname : undefined,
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

// chrome.scripting runs this in the extension's isolated world. References
// never enter the page DOM and cannot be supplied by a listing's HTML.
export function listingPage(method, args, approved) {
  try {
    const { origin, pathname, href } = location;
    if (
      !["https://www.avito.ru", "https://avito.ru"].includes(origin) ||
      !/^\/(?:profile\/)?(?:additem|add_item|(?:items?\/)?(?:add|edit|edit_item)|items?\/\d+\/edit)(?:\/|$)/.test(
        pathname,
      )
    )
      throw Error("Откройте создание или редактирование объявления на Авито");
    const url = origin + pathname;
    const visible = (e) =>
      e.getClientRects().length &&
      getComputedStyle(e).visibility === "visible" &&
      !e.closest('[inert],[hidden],[aria-hidden="true"]');
    const text = (e) => (e?.innerText || "").trim();
    if (
      document.querySelector(
        'iframe[src*="captcha"],[data-marker="captcha"]',
      ) ||
      /доступ ограничен|пройдите проверку|вы не робот/i.test(
        document.title + " " + text(document.querySelector("h1")),
      )
    )
      throw Error("Пройдите проверку в Chrome вручную");
    const query = (s) =>
      Array.from(document.querySelectorAll(s)).filter(visible);
    const title = text(query("h1,[role=dialog] h2,h2")[0]) || document.title;
    const sensitive =
      'input[type=password],input[autocomplete*=password],input[autocomplete=one-time-code],input[autocomplete^="cc-"]';
    if (query(sensitive).length)
      throw Error("Завершите авторизацию или оплату вручную");
    const selector = [
      "input:not([type=hidden])",
      "textarea",
      "select",
      "button",
      "a[href]",
      "summary",
      "[contenteditable=true]",
      "[contenteditable='']",
      "[tabindex='0']",
      "label",
      "[onclick]",
      ...[
        "button",
        "option",
        "tab",
        "combobox",
        "radio",
        "checkbox",
        "switch",
        "menuitem",
        "treeitem",
        "link",
      ].map((r) => '[role="' + r + '"]'),
      '[data-marker*="category"]',
      '[data-marker*="suggestion"]',
      '[data-marker*="option"]',
    ].join(",");
    const controls = query(selector).filter((e) => {
      if (!(e instanceof HTMLElement) || e.matches(sensitive)) return false;
      if (
        e.matches("label") &&
        (!e.control || visible(e.control) || e.control.matches(sensitive))
      )
        return false;
      if (
        e.matches("a") &&
        !["https://www.avito.ru", "https://avito.ru"].includes(e.origin)
      )
        return false;
      return (
        e.matches(
          "input,textarea,select,button,a,summary,label,[role],[contenteditable]",
        ) || !e.querySelector(selector)
      );
    });
    // Category tiles can be plain React containers without roles or markers.
    // Keep only the outer pointer boundary, never descendants of another control.
    for (const e of document.querySelectorAll("div,li,span")) {
      if (
        e.closest(selector) ||
        getComputedStyle(e).cursor !== "pointer" ||
        getComputedStyle(e.parentElement).cursor === "pointer" ||
        e.querySelector(selector) ||
        !visible(e) ||
        !text(e)
      )
        continue;
      controls.push(e);
    }
    function describe(e) {
      const type = e.isContentEditable
        ? "contenteditable"
        : e.matches("input,textarea,select")
          ? e.type
          : e.getAttribute("role") || e.localName;
      const label =
        e.getAttribute("aria-label") ||
        (e.getAttribute("aria-labelledby") || "")
          .split(/\s+/)
          .map((id) => text(document.getElementById(id)))
          .join(" ")
          .trim() ||
        Array.from(e.labels || [], text).join(" ") ||
        (e.matches("input[type=submit],input[type=button]") ? e.value : "") ||
        (!e.matches("input,textarea,select,[contenteditable]") && text(e)) ||
        e.placeholder ||
        e.title ||
        e.getAttribute("name") ||
        e.dataset.marker ||
        e.parentElement?.closest("[data-marker]")?.dataset.marker ||
        "";
      const toggle = e.matches("input[type=checkbox],input[type=radio]");
      const field =
        toggle ||
        e.isContentEditable ||
        e.matches("select,textarea") ||
        (e.matches("input") &&
          !["submit", "reset", "file", "button", "image"].includes(type));
      const option = (o) => ({
        label: o.label,
        value: o.value,
        disabled: o.matches(":disabled"),
      });
      const disabled =
        e.matches(":disabled") ||
        !!e.closest("[aria-disabled=true]") ||
        !!e.readOnly;
      const manual = type === "file" || e.control?.type === "file" || !label;
      return {
        label,
        type,
        role: e.getAttribute("role") || undefined,
        name: e.getAttribute("name") || undefined,
        group:
          text(e.closest("fieldset")?.querySelector("legend")) || undefined,
        action:
          disabled || manual || e.multiple
            ? "manual"
            : field
              ? "fill"
              : "click",
        disabled,
        required: !!e.required || e.getAttribute("aria-required") === "true",
        value: toggle
          ? e.checked
          : e.isContentEditable
            ? e.innerText
            : field
              ? e.value
              : undefined,
        placeholder: e.placeholder || undefined,
        min: e.min || undefined,
        max: e.max || undefined,
        maxLength: e.maxLength >= 0 ? e.maxLength : undefined,
        options: e.options ? Array.from(e.options, option) : undefined,
        selected:
          e.getAttribute("aria-selected") ??
          e.getAttribute("aria-checked") ??
          e.control?.checked,
        expanded: e.getAttribute("aria-expanded") || undefined,
        error: e.validationMessage || undefined,
        path: e.matches("a") ? e.pathname : undefined,
      };
    }
    const items = controls.map(describe);
    const state = JSON.stringify([
      title,
      items,
      controls.map((e) => [
        e.href,
        e.form?.action,
        e.formAction,
        e.control?.value && e.control?.type !== "file" ? e.control.value : null,
      ]),
    ]);
    const stale = () => {
      throw Error("Форма изменилась. Повторите avito_listing_page.");
    };
    let snapshot = globalThis.__avitoListing;
    const same =
      snapshot?.href === href &&
      snapshot.state === state &&
      controls.every((e, i) => snapshot.controls[i] === e);
    if (method === "listing_page") {
      if (!same)
        snapshot = globalThis.__avitoListing = {
          id: crypto.randomUUID(),
          href,
          state,
          controls,
        };
      const offset = args.offset ?? 0;
      const end = Math.min(items.length, offset + (args.limit ?? 60));
      const content = document.body.innerText;
      const start = args.textOffset ?? 0;
      return {
        url,
        title,
        text: content.slice(start, start + 24000),
        nextTextOffset: start + 24000 < content.length ? start + 24000 : null,
        errors: query(
          '[role=alert],[aria-live=assertive],[data-marker*="error"]',
        )
          .map(text)
          .filter(Boolean)
          .slice(0, 30),
        total: items.length,
        nextOffset: end < items.length ? end : null,
        controls: items.slice(offset, end).map((item, i) => ({
          ref: snapshot.id + ":" + (offset + i),
          ...item,
        })),
      };
    }
    if (!same) stale();
    function lookup(ref) {
      const i = Number(ref.split(":")[1]);
      if (ref !== snapshot.id + ":" + i || !controls[i]) stale();
      return { e: controls[i], item: items[i], ref };
    }
    if (method === "listing_scroll") {
      if (args.ref)
        lookup(args.ref).e.scrollIntoView({
          block: "center",
          behavior: "instant",
        });
      else
        window.scrollBy({
          top: (args.direction === "up" ? -1 : 1) * innerHeight * 0.8,
          behavior: "instant",
        });
      return {
        scrollY: window.scrollY,
        instruction: "Повторите avito_listing_page",
      };
    }
    const context = query(
      '[role=dialog] h2, [aria-current=step], [data-marker*="total-price"]',
    )
      .map(text)
      .join("\n")
      .slice(0, 500);
    // Chrome can reorder object keys across the scripting boundary.
    function canonical(value) {
      return JSON.stringify(value, (_, v) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, v[k]]),
            )
          : v,
      );
    }
    function confirm(preview) {
      if (
        document.visibilityState !== "visible" ||
        canonical(preview) !== canonical(approved)
      )
        stale();
      delete globalThis.__avitoListing;
    }
    if (method === "prepare_listing_click") {
      const { e, item, ref } = lookup(args.ref);
      if (
        item.action !== "click" &&
        !(item.action === "fill" && item.role === "combobox")
      )
        throw Error("Не кнопка или элемент недоступен");
      const preview = {
        operation: "click",
        url,
        title,
        context,
        ref,
        target: [item.group, item.label, item.path].filter(Boolean).join(" · "),
      };
      if (!approved) return preview;
      confirm(preview);
      e.click();
      return "Элемент нажат. Проверьте результат на странице перед следующим действием.";
    }
    if (method !== "prepare_listing" || !args.fields?.length)
      throw Error("Укажите поля");
    const plan = args.fields.map(({ ref, value }) => {
      const { e, item } = lookup(ref);
      if (
        item.action !== "fill" ||
        typeof item.value !== typeof value ||
        (item.type === "radio" && !value) ||
        (item.maxLength != null && value.length > item.maxLength)
      )
        throw Error("Недопустимое значение поля " + item.label);
      const option = item.options?.find(
        (o) => o.value === value && !o.disabled,
      );
      if (item.options && !option) throw Error("Выберите доступный вариант");
      return { e, item, value, ref, option };
    });
    if (new Set(plan.map((p) => p.e)).size !== plan.length)
      throw Error("Поле указано дважды");
    const preview = {
      operation: "fill",
      url,
      title,
      context,
      changes: plan.map(({ item, value, ref, option }) => ({
        field: [item.group, item.label].filter(Boolean).join(" · "),
        ref,
        from:
          item.options?.find((o) => o.value === item.value)?.label ??
          String(item.value),
        to: option?.label ?? String(value),
      })),
    };
    if (!approved) return preview;
    confirm(preview);
    for (const { e, item, value } of plan) {
      if (
        !e.isConnected ||
        !visible(e) ||
        location.href !== href ||
        JSON.stringify(describe(e)) !== JSON.stringify(item)
      )
        stale();
      if (item.value === value) continue;
      if (typeof value === "boolean") e.click();
      else if (e.isContentEditable) {
        e.innerText = value;
        e.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            inputType: "insertText",
            data: value,
          }),
        );
      } else {
        const proto = e.matches("select")
          ? HTMLSelectElement.prototype
          : e.matches("textarea")
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(e, value);
        e.dispatchEvent(new Event("input", { bubbles: true }));
        e.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    if (
      plan.some(({ e, value }) => !e.isConnected || describe(e).value !== value)
    )
      throw Error(
        "Часть полей могла измениться. Проверьте форму через avito_listing_page.",
      );
    return "Поля заполнены. Проверьте форму перед следующим действием.";
  } catch (e) {
    return { error: e.message };
  }
}
