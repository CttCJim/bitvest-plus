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
    listeners.forEach((fn) => fn(key, value));
    ext.storage.local.set({ [key]: value }).catch((err) =>
      console.warn("[Bitvest Plus] could not save settings", err)
    );
  }

  // Run fn(value) whenever `key` changes, here or in another bitvest tab.
  function onChange(key, fn) {
    listeners.push((k, v) => k === key && fn(v));
  }

  // Keep other open bitvest tabs in step when a setting changes in one.
  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (!(key in defaults) || settings[key] === newValue) continue;
      settings[key] = newValue ?? defaults[key];
      listeners.forEach((fn) => fn(key, settings[key]));
    }
  });

  // ---------------------------------------------------------------- helpers

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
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

  // ---------------------------------------------------------------- features
  // Each feature adds rows to a panel group and an optional start function.

  const groups = { utilities: [], settings: [] }; // arrays of () => Node
  const starters = [];

  function addRow(group, buildRow) {
    groups[group].push(buildRow);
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

  globalThis.BVPlus = {
    ext,
    settings,
    define,
    set,
    onChange,
    el,
    switchRow,
    groups,
    addRow,
    onStart,
    start,
  };
})();
