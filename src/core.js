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

  // An icon from one of our own SVG strings, as an element to append.
  const icon = (svg) => new DOMParser().parseFromString(svg, "text/html").body.firstElementChild;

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

  // A row's label and its description. `hint` is a line of text, or
  // { short, full }: the short line, with a ? by the label that shows the full
  // text when you point at it.
  function rowText(label, hintText) {
    const { short, full } = typeof hintText === "string" ? { short: hintText } : hintText;
    const head = el("span", { className: "bvplus-setting-head" }, el("span", { className: "bvplus-setting-label", textContent: label }));
    if (full) {
      const more = el("span", { className: "bvplus-more", textContent: "?", tabIndex: 0 });
      more.setAttribute("role", "note");
      more.setAttribute("aria-label", full);
      more.addEventListener("click", (e) => e.preventDefault()); // inside the row's <label>: don't flip the switch
      hint(more, full);
      head.append(more);
    }
    return [head, el("span", { className: "bvplus-setting-hint", textContent: short })];
  }

  // An on/off switch row bound to a boolean setting. Extra nodes (a status
  // line, say) go under the label and hint.
  function switchRow(key, label, hintText, ...extra) {
    const input = el("input", { type: "checkbox", className: "bvplus-switch" });
    input.setAttribute("role", "switch");
    input.dataset.setting = key;
    input.checked = settings[key];
    input.addEventListener("change", () => set(key, input.checked));
    onChange(key, (v) => (input.checked = v));

    return el(
      "label",
      { className: "bvplus-setting" },
      el(
        "span",
        { className: "bvplus-setting-text" },
        ...rowText(label, hintText),
        ...extra,
        warning(key, label)
      ),
      input
    );
  }

  // A row with a button instead of a switch: something you open.
  function actionRow(label, hintText, buttonText, onClick) {
    const button = el("button", { type: "button", className: "side-input blue input-sm bvplus-row-btn", textContent: buttonText });
    button.addEventListener("click", onClick);
    return el("div", { className: "bvplus-setting" }, el("span", { className: "bvplus-setting-text" }, ...rowText(label, hintText), button));
  }

  // A row with a number box; empty or 0 is off (stored as 0). `label` may be a
  // function, for one that follows another setting: call row.refresh().
  function numberRow(key, label, hintText, { step = 1 } = {}) {
    const text = () => (typeof label === "function" ? label() : label);
    const input = el("input", { type: "number", min: "0", step: String(step), placeholder: "Off", className: "side-input input-sm bvplus-number" });
    const show = () => (input.value = settings[key] > 0 ? String(settings[key]) : "");
    show();
    input.addEventListener("change", () => {
      set(key, Math.max(0, Number(input.value) || 0));
      show();
    });
    onChange(key, () => document.activeElement !== input && show());
    const row = el("label", { className: "bvplus-setting bvplus-setting-select" }, el("span", { className: "bvplus-setting-text" }, ...rowText(text(), hintText)), input);
    row.refresh = () => (row.querySelector(".bvplus-setting-label").textContent = text());
    return row;
  }

  // ------------------------------------------------------- "Bitvest changed"
  // Each feature lists the parts of Bitvest's page it relies on. While a
  // feature is on and one of its parts can't be found, its row says so, with
  // a Report a bug link. Checked when the Plus panel opens and every minute,
  // not in the first seconds after load (Bitvest is still building the page).

  const BUG_REPORTS_TO = "DarkneSS"; // Bitvest account that takes bug reports
  const needs = {}; // setting key -> { parts: [[selector, what]], loggedIn }
  const warnings = []; // [{ key, label, node }]
  const checked = []; // run after each check
  const SETTLE_MS = 15 * 1000;
  const loadedAt = Date.now();

  // parts: [[selector, "what it is, in words"], ...]. loggedIn: only check
  // while logged in (the part only exists then).
  // Today's quests, one element each with class quest-N and complete or
  // incomplete: <details> since Bitvest's redesign of 2026-12-27, table rows
  // before it (a tab left open keeps the old page). Empty ones are hidden.
  const QUEST_ROW = '.quest-section :is(details, tr)[class*="quest-"]';
  const questRows = () => [...document.querySelectorAll(QUEST_ROW)].filter((r) => !r.hidden);

  function requires(key, parts, { loggedIn = true } = {}) {
    needs[key] = { parts, loggedIn };
  }

  function missingParts(key) {
    const need = needs[key];
    if (!need || !settings[key]) return [];
    if (need.loggedIn && !document.body.classList.contains("logged-in")) return [];
    return need.parts.filter(([sel]) => !document.querySelector(sel)).map(([, what]) => what);
  }

  function checkParts() {
    if (Date.now() - loadedAt < SETTLE_MS) return;
    for (const w of warnings) {
      const missing = missingParts(w.key);
      w.node.hidden = !missing.length;
      if (!missing.length) continue;
      const list = missing.join(", ");
      w.text.textContent = `Bitvest changed its page (${list} not found), so this may not work right now. `;
      w.report = `Bitvest Plus ${ext.runtime.getManifest().version}: ${w.label} can't find ${list}. `;
    }
    checked.forEach((fn) => fn());
  }

  function warning(key, label) {
    const text = el("span");
    const w = { key, label, text, report: "" };
    const button = el("button", { type: "button", className: "bvplus-link-button", textContent: "Report a bug" });
    button.addEventListener("click", (e) => {
      e.preventDefault(); // inside the row's <label>: don't flip the switch
      startBugReport(w.report);
    });
    w.node = el("span", { className: "bvplus-warning", hidden: true }, text, button);
    warnings.push(w);
    onChange(key, checkParts);
    return w.node;
  }

  // Opens Bitvest's chat and starts a PM to the author in the chat box, with
  // `text` after it. The user writes the rest and sends it; nothing is sent.
  function startBugReport(text = "") {
    document.querySelector('.side-tabs .tab[data-tab="chat"]')?.click();
    const box =
      document.querySelector(".chat-section:not(.inactive) .chat-message-box") ||
      [...document.querySelectorAll(".chat-message-box")].find((b) => b.offsetParent);
    if (!box) return;
    box.value = `/pm ${BUG_REPORTS_TO} ${text}`;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
    box.setSelectionRange?.(box.value.length, box.value.length);
  }

  // A switch with its related options under it, indented, behind an "Options ▸"
  // link (or another word: `what`).
  // `parent` is the switch's row (from switchRow, so the feature list script
  // still finds its label); `children` are rows or row builders. The options
  // fade while the switch is off, and open by themselves when it's turned on.
  // Which groups are open is remembered.
  define("panelOpen", {});
  function nest(key, parent, children, what = "Options") {
    const isOpen = () => !!settings.panelOpen?.[key];
    const setOpen = (open) => set("panelOpen", { ...settings.panelOpen, [key]: open });
    const caret = el("button", { type: "button", className: "bvplus-link-button bvplus-caret", textContent: what });
    parent.querySelector(".bvplus-setting-text").append(caret);
    const kids = el("div", { className: "bvplus-group-children" }, ...children.map((c) => (typeof c === "function" ? c() : c)));
    const wrap = el("div", { className: "bvplus-group" }, el("div", { className: "bvplus-group-head" }, parent), kids);
    const paint = () => {
      const open = isOpen();
      wrap.classList.toggle("bvplus-open", open);
      wrap.classList.toggle("bvplus-group-off", !settings[key]);
      kids.hidden = !open;
      caret.setAttribute("aria-expanded", String(open));
      caret.setAttribute("aria-label", `${what} for ${parent.querySelector(".bvplus-setting-label")?.textContent || "this"}`);
    };
    caret.addEventListener("click", (e) => {
      e.preventDefault(); // inside the row's <label>: don't flip the switch
      setOpen(!isOpen());
    });
    onChange("panelOpen", paint);
    onChange(key, (on) => (on && !isOpen() ? setOpen(true) : paint()));
    paint();
    return wrap;
  }

  // ------------------------------------------------------------------ sounds
  // Short tones made on the spot (no sound files). Browsers only allow page
  // audio after you've clicked or typed on the page, so the audio is set up on
  // your first click and a sound before that is skipped.
  const SOUNDS = [
    { value: "none", label: "No sound" },
    { value: "chime", label: "Chime" },
    { value: "bell", label: "Bell" },
    { value: "coin", label: "Coin" },
  ];
  const TONES = {
    chime: [[880, 0, 0.35, "sine"], [1318.5, 0.14, 0.5, "sine"]],
    bell: [[660, 0, 1.2, "sine"], [1320, 0, 0.6, "sine"], [1980, 0, 0.3, "sine"]],
    coin: [[987.8, 0, 0.09, "square"], [1318.5, 0.08, 0.35, "square"]],
  };
  let audio = null;
  const unlock = () => {
    try {
      audio ??= new AudioContext();
      if (audio.state === "suspended") audio.resume();
    } catch {}
  };
  window.addEventListener("pointerdown", unlock, { capture: true, passive: true });
  window.addEventListener("keydown", unlock, { capture: true, passive: true });
  function playSound(name) {
    const tones = TONES[name];
    if (!tones || !audio || audio.state === "closed") return false;
    if (audio.state !== "running") {
      audio.resume().then(() => audio.state === "running" && playTones(tones), () => {});
      return true;
    }
    playTones(tones);
    return true;
  }
  function playTones(tones) {
    const t0 = audio.currentTime + 0.02;
    for (const [freq, at, length, type] of tones) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      const peak = type === "square" ? 0.06 : 0.18;
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + length);
      osc.connect(gain).connect(audio.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + length + 0.05);
    }
  }

  // True in just one Bitvest tab for each key (the background keeps track),
  // so a sound for one event plays once however many tabs are open.
  async function once(key) {
    try {
      return !!(await ext.runtime.sendMessage({ type: "once", key }));
    } catch {
      return false;
    }
  }

  // Play a sound for one event, in one tab. A tab you haven't clicked in yet
  // can't make sound, so it leaves the event to a tab that can.
  function playOnce(key, name) {
    if (!TONES[name] || !audio) return;
    once(key).then((mine) => mine && playSound(name));
  }

  // A dropdown row bound to a string setting. `options` is
  // [{ value, label, disabled }] or a function returning it, so the list can
  // depend on other settings; call row.refresh() to rebuild it. Disabled
  // options stay listed (greyed out); a saved value that's now disabled stays
  // selected so the feature can say why, rather than being swapped silently.
  function selectRow(key, label, hintText, options) {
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
        ...rowText(label, hintText)
      ),
      select
    );
    row.refresh = fill;
    return row;
  }

  // A dropdown of the alert sounds, with a play button beside it.
  function soundRow(key, label, hintText) {
    const row = selectRow(key, label, hintText, SOUNDS);
    const play = hint(el("button", { type: "button", className: "side-input blue bvplus-play" }), "Play it");
    play.setAttribute("aria-label", `Play the ${label.toLowerCase()}`);
    play.addEventListener("click", () => playSound(settings[key]));
    const show = () => (play.hidden = settings[key] === "none");
    show();
    onChange(key, show);
    row.append(play);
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
  // groups alerts that should replace each other (e.g. per sender). An
  // `urgent` alert shows even while Bitvest is in focus.
  // `feature` (its panel label) and `sound` (a SOUNDS value we'll play with
  // it, if any) go into the Recent alerts list.
  function notify({ key, slot, title, message, urgent = false, feature = "", sound = "" }) {
    if (!urgent && !settings.alertWhenFocused && isFocused()) return;
    ext.runtime.sendMessage({ type: "notify", key, slot, title, message, feature, sound }).catch(() => {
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

  // With `cancelLabel`, a second button closes it without `onOk`. `extra`: a
  // popup's own buttons, beside an OK that then only closes it.
  function modal({ title, body, okLabel = "OK", onClose, onOk, cancelLabel, extra }) {
    const close = () => {
      back.remove();
      window.removeEventListener("keydown", onKey, true);
      onClose?.();
    };
    const onKey = (e) => {
      // With one popup over another, only the top one closes.
      if (e.key === "Escape" && back === [...document.querySelectorAll(".bvplus-modal-back")].at(-1)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
      }
    };

    // No hover text, like Bitvest's own popup close button.
    const closeBtn = el("div", { className: "bvplus-modal-close" });
    closeBtn.setAttribute("role", "button");
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.innerHTML = '<i class="icon-x"></i>';
    closeBtn.addEventListener("click", close);
    const ok = el("button", { type: "button", className: `btn bvplus-modal-ok ${extra ? "bvplus-modal-quiet" : "blue"}`, textContent: okLabel });
    ok.addEventListener("click", () => {
      close();
      onOk?.();
    });
    const cancel = cancelLabel
      ? el("button", { type: "button", className: "btn bvplus-modal-cancel bvplus-modal-quiet", textContent: cancelLabel })
      : null;
    cancel?.addEventListener("click", close);

    const box = el(
      "div",
      { className: "bvplus-modal-box" },
      el("div", { className: "bvplus-modal-title" }, el("span", { textContent: title }), closeBtn),
      el("div", { className: "bvplus-modal-content" }, body),
      el("div", { className: "bvplus-modal-buttons" }, ...(cancel ? [cancel] : []), ok, ...(extra ? [extra] : []))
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
    const main = extra ? extra.querySelector(".blue") : ok;
    if (main) Object.assign(main.style, themeFrom("#info-box .info-ok", ["background-color", "color", "border"]));

    document.body.append(back);
    // Bitvest's dark themes need lighter greens and reds.
    const [r, g, b] = (getComputedStyle(box).backgroundColor.match(/[\d.]+/g) || [255, 255, 255]).map(Number);
    box.classList.toggle("bvplus-modal-dark", r * 0.299 + g * 0.587 + b * 0.114 < 110);
    // On window, so it runs before Bitvest's own Escape handlers on document.
    window.addEventListener("keydown", onKey, true);
    return { close, box };
  }

  // The parts popups are made of. A card: a grey bar with a name, a line under
  // it if there's one (`sum`), and a box of things below. With `fold`, the bar
  // opens and closes the box, like the Plus panel's sections.
  const cardTitle = (name, sum) =>
    el("span", { className: "bvplus-cat-title" }, el("span", { className: "bvplus-card-name" }, name), ...(sum ? [sum instanceof Node ? sum : el("span", { className: "bvplus-card-sum", textContent: sum })] : []));
  function card({ name, sum, fold, before, className = "" }, ...inside) {
    const body = el("div", { className: "bvplus-card-body", hidden: !!fold }, ...inside);
    const node = el("div", { className: `bvplus-card ${fold ? "bvplus-cat" : "bvplus-card-fixed"} ${className}` });
    let bar = cardTitle(name, sum);
    if (fold) {
      const title = bar;
      bar = el("button", { type: "button", className: "bvplus-cat-head" }, title, el("span", { className: "bvplus-cat-arrow" }));
      bar.setAttribute("aria-expanded", "false");
      bar.addEventListener("click", () => {
        body.hidden = !body.hidden;
        node.classList.toggle("bvplus-open", !body.hidden);
        bar.setAttribute("aria-expanded", String(!body.hidden));
      });
    }
    node.append(el("div", { className: "bvplus-card-head" }, ...(before ? [before] : []), bar), ...(inside.length ? [body] : []));
    return node;
  }

  // A line or two set apart by a stripe: a total, or a short message.
  const callout = (...inside) => el("div", { className: "bvplus-card-total" }, ...inside);

  const howMany = (n, one) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

  // "Are you sure?" in our own popup.
  const askFirst = ({ title, text, okLabel, onOk }) => modal({ title, body: callout(text), okLabel, cancelLabel: "Cancel", onOk });

  // ---------------------------------------------------------------- features
  // Each feature adds rows to a panel category and an optional start function.

  // The panel's folding categories, in order. scripts/sync-features.mjs reads
  // the titles, which docs/features.json (and so the README) must match.
  const CATEGORIES = [
    { id: "quests", title: "Quests & faucet", icon: "M12 2.5S5.5 10 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10 12 2.5 12 2.5z" },
    { id: "money", title: "Bets & money", icon: "M4 20V10h3v10zm6.5 0V4h3v16zM17 20v-7h3v7z" },
    { id: "chat", title: "Friends & chat", icon: "M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" },
    { id: "alerts", title: "Alerts", icon: "M12 22a2.2 2.2 0 0 0 2.2-2H9.8A2.2 2.2 0 0 0 12 22zm7-6v-5.5c0-3.2-1.9-5.8-5-6.5v-.7a2 2 0 0 0-4 0V4c-3.1.7-5 3.3-5 6.5V16l-2 2v1h18v-1z" },
    { id: "general", title: "General", icon: "M3 6h10v2H3zm14-2h2v2h2v2h-2v2h-2zM3 16h4v2H3zm6-2h2v2h10v2H11v2H9z" },
  ];
  const groups = Object.fromEntries(CATEGORIES.map((c) => [c.id, []])); // rows: () => Node, in order
  const corner = []; // extra title-bar buttons: () => Node, after the website, GitHub and Patreon
  const top = []; // notices above the categories: () => Node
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
    setInterval(checkParts, 60 * 1000);
    setTimeout(checkParts, SETTLE_MS + 100);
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

  addRow("alerts", silentRow, 20);
  addRow(
    "alerts",
    () => switchRow("alertWhenFocused", "Alert even when Bitvest is in focus", "Also while you're looking at the Bitvest tab."),
    10
  );

  globalThis.BVPlus = {
    QUEST_ROW,
    questRows,
    requires,
    checkParts,
    onChecked: (fn) => checked.push(fn),
    startBugReport,
    ext,
    settings,
    define,
    set,
    onChange,
    el,
    icon,
    hint,
    switchRow,
    selectRow,
    soundRow,
    actionRow,
    numberRow,
    nest,
    SOUNDS,
    playSound,
    playOnce,
    once,
    isFocused,
    notify,
    hasName,
    setName,
    cleanName,
    EYE_OPEN_SVG,
    EYE_CLOSED_SVG,
    modal,
    card,
    callout,
    askFirst,
    howMany,
    CATEGORIES,
    groups,
    corner,
    top,
    addRow,
    onStart,
    start,
  };
})();
