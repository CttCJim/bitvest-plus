// Bitvest Plus core: shared settings and UI helpers for the feature files.
//
// Content scripts listed in the manifest share one global scope, so each
// feature file (favicon.js, quests.js, ...) registers itself on BVPlus and
// panel.js, loaded last, builds the Plus panel and starts everything.
(() => {
  "use strict";

  const ext = globalThis.browser ?? globalThis.chrome;

  // ---------------------------------------------------------------- settings
  // Saved in extension storage, so they persist and apply to every bitvest tab.

  const defaults = {};
  const settings = {};
  const listeners = []; // (key, value) => void

  // Declare a setting and its default. Call before BVPlus.start().
  function define(key, defaultValue) {
    defaults[key] = defaultValue;
    settings[key] = defaultValue;
  }

  async function loadSettings() {
    try {
      Object.assign(settings, await ext.storage.local.get(defaults));
    } catch (err) {
      console.warn("[Bitvest Plus] could not load settings", err);
    }
  }

  function set(key, value) {
    settings[key] = value;
    listeners.slice().forEach((fn) => fn(key, value));
    ext.storage.local.set({ [key]: value }).catch((err) =>
      console.warn("[Bitvest Plus] could not save settings", err)
    );
  }

  // Run fn(value) whenever `key` changes, here or in another bitvest tab.
  // Returns a function that stops listening.
  function onChange(key, fn) {
    const listener = (k, v) => k === key && fn(v);
    listeners.push(listener);
    return () => {
      const i = listeners.indexOf(listener);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  // Keep other open bitvest tabs in step when a setting changes in one.
  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (!(key in defaults) || settings[key] === newValue) continue;
      settings[key] = newValue ?? defaults[key];
      listeners.slice().forEach((fn) => fn(key, settings[key]));
    }
  });

  // ---------------------------------------------------------------- helpers

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  // Hover text in Bitvest's own tooltip style. The page helper turns any
  // [data-bvplus-tooltip] element into one of Bitvest's (Bootstrap) tooltips
  // the first time the pointer reaches it, the way Bitvest does, and Bootstrap
  // then keeps the text in data-original-title. Without Bitvest's tooltips
  // the text stays a plain title, so it still shows.
  function hint(node, text) {
    node.setAttribute("data-bvplus-tooltip", "");
    if (node.hasAttribute("data-original-title")) {
      node.setAttribute("data-original-title", text || "");
      node.removeAttribute("title");
    } else if (text) node.setAttribute("title", text);
    else node.removeAttribute("title");
    return node;
  }

  // An on/off switch row bound to a boolean setting. Extra nodes (a status
  // line, say) go under the label and hint.
  function switchRow(key, label, hint, ...extra) {
    const input = el("input", { type: "checkbox", className: "bvplus-switch" });
    input.setAttribute("role", "switch");
    input.checked = settings[key];
    input.addEventListener("change", () => set(key, input.checked));
    onChange(key, (v) => (input.checked = v));

    return el(
      "label",
      { className: "bvplus-setting" },
      el(
        "span",
        { className: "bvplus-setting-text" },
        el("span", { className: "bvplus-setting-label", textContent: label }),
        el("span", { className: "bvplus-setting-hint", textContent: hint }),
        ...extra
      ),
      input
    );
  }

  // A dropdown row bound to a string setting. `options` is
  // [{ value, label, disabled }] or a function returning it, so the list can
  // depend on other settings; call row.refresh() to rebuild it. Disabled
  // options stay listed (greyed out); a saved value that's now disabled stays
  // selected so the feature can say why, rather than being swapped silently.
  function selectRow(key, label, hint, options) {
    const select = el("select", { className: "side-input input-sm bvplus-select" });
    const fill = () => {
      const list = typeof options === "function" ? options() : options;
      select.replaceChildren(
        ...list.map((o) => el("option", { value: o.value, textContent: o.label, disabled: !!o.disabled }))
      );
      if (!list.some((o) => o.value === settings[key]) && list.length) set(key, list[0].value);
      select.value = settings[key];
    };
    fill();
    select.addEventListener("change", () => set(key, select.value));
    onChange(key, (v) => (select.value = v));

    const row = el(
      "div",
      { className: "bvplus-setting bvplus-setting-select" },
      el(
        "span",
        { className: "bvplus-setting-text" },
        el("span", { className: "bvplus-setting-label", textContent: label }),
        el("span", { className: "bvplus-setting-hint", textContent: hint })
      ),
      select
    );
    row.refresh = fill;
    return row;
  }

  // ------------------------------------------------------------------ alerts

  define("alertWhenFocused", false);
  define("alertSilent", false); // read by the background script

  function isFocused() {
    return !document.hidden && document.hasFocus();
  }

  // Show a desktop alert through the background script. `key` identifies the
  // event, so several bitvest tabs reporting it produce one alert; `slot`
  // groups alerts that should replace each other (e.g. per sender).
  function notify({ key, slot, title, message }) {
    if (!settings.alertWhenFocused && isFocused()) return;
    ext.runtime.sendMessage({ type: "notify", key, slot, title, message }).catch(() => {
      // Extension reloaded or updated; this page's copy is orphaned.
    });
  }

  // --------------------------------------------------------------- name lists
  // Settings that hold usernames. Names keep their case for display and are
  // compared case-insensitively.

  const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

  function hasName(key, name) {
    return settings[key].some((n) => sameName(n, name));
  }

  function setName(key, name, on) {
    const list = settings[key].filter((n) => !sameName(n, name));
    if (on) list.push(name);
    list.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    set(key, list);
  }

  // Strips the "[TIP] " prefix Bitvest puts on tip senders.
  const cleanName = (name) => (name || "").replace(/^\[TIP\]\s*/i, "").trim();

  // ------------------------------------------------------------------- icons

  const EYE_OPEN_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.1 1.2 11.4a1.1 1.1 0 0 0 0 1.2C2.7 14.9 6.5 19 12 19s9.3-4.1 10.8-6.4a1.1 1.1 0 0 0 0-1.2C21.3 9.1 17.5 5 12 5zm0 11.2A4.2 4.2 0 1 1 12 7.8a4.2 4.2 0 0 1 0 8.4zm0-6.4a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z"/></svg>';
  const EYE_CLOSED_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.1 3.5 3.5 2.1l18.4 18.4-1.4 1.4-3.3-3.3A11.5 11.5 0 0 1 12 19C6.5 19 2.7 14.9 1.2 12.6a1.1 1.1 0 0 1 0-1.2 18 18 0 0 1 4.3-4.6zm5 5A4.2 4.2 0 0 0 12.5 16l-1.7-1.7a2.2 2.2 0 0 1-1.1-1.1zM12 5c5.5 0 9.3 4.1 10.8 6.4a1.1 1.1 0 0 1 0 1.2 18.4 18.4 0 0 1-3.1 3.6l-3.5-3.5A4.2 4.2 0 0 0 11.3 7.9L8.9 5.5A11 11 0 0 1 12 5z"/></svg>';

  // ------------------------------------------------------------------- modal
  // A popup that looks like Bitvest's own (#modal-back / #info-box). We don't
  // reuse the site's element, since it resets it on close; instead the
  // current theme's colours are copied from it each time ours opens.

  function themeFrom(selector, props) {
    const node = document.querySelector(selector);
    if (!node) return {};
    const cs = getComputedStyle(node);
    return Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)]));
  }

  function modal({ title, body, okLabel = "OK", onClose }) {
    const close = () => {
      back.remove();
      window.removeEventListener("keydown", onKey, true);
      onClose?.();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };

    // No hover text, like Bitvest's own popup close button.
    const closeBtn = el("div", { className: "bvplus-modal-close" });
    closeBtn.setAttribute("role", "button");
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.innerHTML = '<i class="icon-x"></i>';
    closeBtn.addEventListener("click", close);
    const ok = el("button", { type: "button", className: "btn blue bvplus-modal-ok", textContent: okLabel });
    ok.addEventListener("click", close);

    const box = el(
      "div",
      { className: "bvplus-modal-box" },
      el("div", { className: "bvplus-modal-title" }, el("span", { textContent: title }), closeBtn),
      el("div", { className: "bvplus-modal-content" }, body),
      el("div", { className: "bvplus-modal-buttons" }, ok)
    );
    // role=dialog also makes Bitvest pause its keyboard shortcuts while open.
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", title);
    const back = el("div", { className: "bvplus-modal-back" }, box);
    back.addEventListener("mousedown", (e) => e.target === back && close());

    Object.assign(box.style, themeFrom("#info-box", ["background-color", "color", "box-shadow"]));
    Object.assign(
      box.querySelector(".bvplus-modal-title").style,
      themeFrom("#info-box .info-title", ["background-color", "color"])
    );
    Object.assign(ok.style, themeFrom("#info-box .info-ok", ["background-color", "color", "border"]));

    document.body.append(back);
    // On window, so it runs before Bitvest's own Escape handlers on document.
    window.addEventListener("keydown", onKey, true);
    return { close, box };
  }

  // ---------------------------------------------------------------- features
  // Each feature adds rows to a panel group and an optional start function.

  const groups = { utilities: [], settings: [] }; // rows: () => Node, in order
  const corner = []; // extra title-bar buttons: () => Node, after GitHub and Patreon
  const top = []; // notices above the Utilities heading: () => Node
  const starters = [];

  // Rows show in `order`, then in the order they were added.
  function addRow(group, buildRow, order = 50) {
    buildRow.order = order;
    const rows = groups[group];
    rows.push(buildRow);
    rows.sort((a, b) => a.order - b.order);
  }

  function onStart(fn) {
    starters.push(fn);
  }

  async function start() {
    await loadSettings();
    for (const fn of starters) {
      try {
        fn();
      } catch (err) {
        console.warn("[Bitvest Plus] feature failed to start", err);
      }
    }
  }

  // Firefox can't silence a single alert (its notifications API has no
  // "silent" option), so there the switch is greyed out with a note.
  // Content scripts can't ask Firefox for browser info, hence the UA check.
  const IS_FIREFOX = /\bFirefox\//.test(navigator.userAgent);

  function silentRow() {
    const row = switchRow("alertSilent", "Silent alerts", "Desktop alerts without the Windows sound.");
    if (IS_FIREFOX) {
      row.classList.add("bvplus-setting-unavailable");
      row.querySelector(".bvplus-switch").disabled = true;
      row.querySelector(".bvplus-setting-hint").textContent =
        "Not available in Firefox, which can't silence a single alert. To mute them, turn off sounds for Firefox in Windows Settings → System → Notifications.";
    }
    return row;
  }

  addRow(
    "settings",
    () =>
      silentRow(),
    91
  );
  addRow("settings", () =>
    switchRow(
      "alertWhenFocused",
      "Alert even when Bitvest is in focus",
      "Show desktop alerts while you're looking at the Bitvest tab, too."
    ),
    90
  );

  globalThis.BVPlus = {
    ext,
    settings,
    define,
    set,
    onChange,
    el,
    hint,
    switchRow,
    selectRow,
    isFocused,
    notify,
    hasName,
    setName,
    cleanName,
    EYE_OPEN_SVG,
    EYE_CLOSED_SVG,
    modal,
    groups,
    corner,
    top,
    addRow,
    onStart,
    start,
  };
})();
