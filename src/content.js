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
  const PATREON_URL = "https://www.patreon.com/CttCJim";

  // Plus glyph drawn in currentColor so it follows the site theme like the
  // other menu icons (which come from an icon font).
  const PLUS_SVG =
    '<svg class="bvplus-tab-icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="9.5" y="2" width="5" height="20" rx="1.5"/>' +
    '<rect x="2" y="9.5" width="20" height="5" rx="1.5"/></svg>';

  // Brand marks for the corner links, drawn in currentColor.
  // GitHub: the Octicons "mark-github" glyph.
  const GITHUB_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';
  // Patreon: the symbol from Patreon's official brand kit (PATREON_SYMBOL_1).
  const PATREON_SVG =
    '<svg viewBox="0 0 1080 1080" aria-hidden="true"><path d="M1033.05,324.45c-0.19-137.9-107.59-250.92-233.6-291.7c-156.48-50.64-362.86-43.3-512.28,27.2C106.07,145.41,49.18,332.61,47.06,519.31c-1.74,153.5,13.58,557.79,241.62,560.67c169.44,2.15,194.67-216.18,273.07-321.33c55.78-74.81,127.6-95.94,216.01-117.82C929.71,603.22,1033.27,483.3,1033.05,324.45z"/></svg>';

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

  // A small brand icon link for the panel's title-bar corner. Opens in a new tab.
  function iconLink(label, url, svg, extraClass) {
    const a = el("a", {
      className: `bvplus-icon-link ${extraClass}`,
      href: url,
      target: "_blank",
      rel: "noopener noreferrer",
      title: label,
    });
    a.setAttribute("aria-label", label);
    a.innerHTML = svg;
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
      el(
        "div",
        { className: "title" },
        "Bitvest Plus",
        el(
          "span",
          { className: "bvplus-corner" },
          iconLink("Bitvest Plus on GitHub", REPO_URL, GITHUB_SVG, "bvplus-github"),
          iconLink("Support CttCJim on Patreon", PATREON_URL, PATREON_SVG, "bvplus-patreon")
        )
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
