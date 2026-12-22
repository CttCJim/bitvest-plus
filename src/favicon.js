// Bitvest Plus: swaps the tab's favicon for the Bitvest Plus icon so users
// can see the extension is active. Switchable under Settings.
(() => {
  "use strict";

  const { ext, settings, define, onChange, el, switchRow, addRow, onStart } = BVPlus;

  define("faviconSwap", true);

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

  onChange("faviconSwap", () => favicon.apply());
  onStart(() => favicon.apply());

  addRow("settings", () =>
    switchRow(
      "faviconSwap",
      "Bitvest Plus tab icon",
      "Show the Bitvest Plus icon in your browser tab instead of Bitvest's."
    )
  );
})();
