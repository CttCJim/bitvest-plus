// Bitvest Plus: adds a "Plus" tab to bitvest.io's side menu.
//
// The site's side menu is `.side-tabs > .tab[data-tab=NAME]`, and each tab
// shows the panel `.tab-container > .section.NAME` (hidden ones carry
// `.closed`). The site binds its click handlers directly to the existing tab
// elements, so our injected tab does its own switching.
(() => {
  "use strict";

  const ext = globalThis.browser ?? globalThis.chrome;

  const TAB = "bvplus"; // data-tab name and section class for our panel
  const REPO_URL = "https://github.com/CttCJim/bitvest-plus";
  const PATREON_URL = ""; // TODO: fill in once the Patreon page is ready

  // Plus glyph drawn in currentColor so it follows the site theme like the
  // other menu icons (which come from an icon font).
  const PLUS_SVG =
    '<svg class="bvplus-tab-icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="9.5" y="2" width="5" height="20" rx="1.5"/>' +
    '<rect x="2" y="9.5" width="20" height="5" rx="1.5"/></svg>';

  // ---------------------------------------------------------------- settings

  // Saved in extension storage, so they persist and apply to every bitvest tab.
  const DEFAULTS = {
    faviconSwap: true,
  };
  const settings = { ...DEFAULTS };
  const settingListeners = []; // (key, value) => void

  async function loadSettings() {
    try {
      Object.assign(settings, await ext.storage.local.get(DEFAULTS));
    } catch (err) {
      console.warn("[Bitvest Plus] could not load settings", err);
    }
  }

  function setSetting(key, value) {
    settings[key] = value;
    settingListeners.forEach((fn) => fn(key, value));
    ext.storage.local.set({ [key]: value }).catch((err) =>
      console.warn("[Bitvest Plus] could not save settings", err)
    );
  }

  // Keep other open bitvest tabs in step when a setting changes in one.
  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (!(key in DEFAULTS) || settings[key] === newValue) continue;
      settings[key] = newValue ?? DEFAULTS[key];
      settingListeners.forEach((fn) => fn(key, settings[key]));
    }
  });

  // ----------------------------------------------------------------- favicon

  // Swaps the tab's favicon for ours so users can see the extension is active.
  // The icon is read into a data: URL because browsers won't reliably show a
  // chrome-extension:// or moz-extension:// URL as a page's favicon.
  const favicon = {
    ours: null, // our <link rel="icon">
    removed: [], // the site's own icon links, kept so they can be put back
    observer: null,

    async load() {
      if (this.ours) return this.ours;
      const blob = await (await fetch(ext.runtime.getURL("icons/icon.svg"))).blob();
      const href = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      this.ours = el("link", { rel: "icon", type: "image/svg+xml", href });
      return this.ours;
    },

    claim() {
      document.head.querySelectorAll('link[rel~="icon"]').forEach((l) => {
        if (l === this.ours) return;
        if (!l.dataset.bvplusFallback) this.removed.push(l);
        l.remove();
      });
      if (!this.ours.isConnected) document.head.append(this.ours);
    },

    async enable() {
      try {
        await this.load();
      } catch (err) {
        console.warn("[Bitvest Plus] could not load favicon", err);
        return;
      }
      if (!settings.faviconSwap) return; // switched off while loading
      this.claim();
      // Re-apply if the site adds its own icon link later.
      this.observer ??= new MutationObserver(() => this.claim());
      this.observer.observe(document.head, { childList: true });
    },

    disable() {
      this.observer?.disconnect();
      this.ours?.remove();
      if (this.removed.length) {
        document.head.append(...this.removed);
        this.removed = [];
      } else if (!document.head.querySelector('link[rel~="icon"]')) {
        // Bitvest has no icon link, just /favicon.ico. Point at it explicitly
        // so the browser swaps back straight away.
        const fallback = el("link", { rel: "icon", href: "/favicon.ico" });
        fallback.dataset.bvplusFallback = "1";
        document.head.append(fallback);
      }
    },

    apply() {
      settings.faviconSwap ? this.enable() : this.disable();
    },
  };

  settingListeners.push((key) => key === "faviconSwap" && favicon.apply());

  // --------------------------------------------------------------------- UI

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function linkButton(label, url, extraClass) {
    const a = el("a", { className: `bvplus-link ${extraClass}`, textContent: label });
    if (url) {
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    } else {
      a.classList.add("bvplus-link-pending");
      a.title = "Coming soon";
      a.setAttribute("aria-disabled", "true");
    }
    return a;
  }

  // An on/off switch row bound to a boolean setting.
  function switchRow(key, label, hint) {
    const input = el("input", { type: "checkbox", className: "bvplus-switch" });
    input.setAttribute("role", "switch");
    input.checked = settings[key];
    input.addEventListener("change", () => setSetting(key, input.checked));
    settingListeners.push((k, v) => k === key && (input.checked = v));

    return el(
      "label",
      { className: "bvplus-setting" },
      el(
        "span",
        { className: "bvplus-setting-text" },
        el("span", { className: "bvplus-setting-label", textContent: label }),
        el("span", { className: "bvplus-setting-hint", textContent: hint })
      ),
      input
    );
  }

  function build(sideTabs, container) {
    if (sideTabs.querySelector(`.tab[data-tab="${TAB}"]`)) return;

    const tab = el("div", { className: "tab", title: "Bitvest Plus" });
    tab.dataset.tab = TAB;
    tab.innerHTML = PLUS_SVG;
    tab.append("Plus");

    // Sit just above Help, or at the end if Help ever moves.
    const help = sideTabs.querySelector('.tab[data-tab="help"]');
    help ? help.before(tab) : sideTabs.append(tab);

    const section = el(
      "div",
      { className: `closed section ${TAB}` },
      el("div", { className: "title", textContent: "Bitvest Plus" }),
      el(
        "div",
        { className: "bvplus-body" },
        linkButton("GitHub Repository", REPO_URL, "bvplus-github"),
        linkButton("Support on Patreon", PATREON_URL, "bvplus-patreon")
      ),
      el("div", { className: "bvplus-heading", textContent: "Settings" }),
      el(
        "div",
        { className: "bvplus-settings" },
        switchRow(
          "faviconSwap",
          "Bitvest Plus tab icon",
          "Show the Bitvest Plus icon in your browser tab instead of Bitvest's."
        )
      )
    );
    container.append(section);

    tab.addEventListener("click", (e) => {
      e.stopPropagation();
      open(sideTabs, container, tab, section);
    });

    // When any native tab is clicked, hand control back to the site. Capture
    // phase so we tidy up before the site's own handler runs.
    sideTabs.addEventListener(
      "click",
      (e) => {
        const other = e.target.closest(".tab");
        if (!other || other === tab || !other.dataset.tab) return;
        tab.classList.remove("active");
        section.classList.add("closed");
      },
      true
    );
  }

  function open(sideTabs, container, tab, section) {
    sideTabs.querySelectorAll(".tab.active").forEach((t) => t.classList.remove("active"));
    container.querySelectorAll(":scope > .section").forEach((s) => s.classList.add("closed"));
    tab.classList.add("active");
    section.classList.remove("closed");
  }

  function tryInit() {
    const sideTabs = document.querySelector(".side-tabs");
    const container = document.querySelector(".tab-container");
    if (!sideTabs || !container) return false;
    build(sideTabs, container);
    return true;
  }

  // ------------------------------------------------------------------ start

  loadSettings().then(() => {
    favicon.apply();
    if (!tryInit()) {
      const obs = new MutationObserver(() => tryInit() && obs.disconnect());
      obs.observe(document.documentElement, { childList: true, subtree: true });
    }
  });
})();
