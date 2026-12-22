// Bitvest Plus: the tab's favicon.
// - Swap: show the Bitvest Plus icon instead of Bitvest's (switchable under
//   Settings), so users can see the extension is active.
// - Alert: show the icon with a red unread-count badge; the PM code sets this.
(() => {
  "use strict";

  const B = BVPlus;
  const { ext, settings, define, onChange, el, switchRow, addRow, onStart } = B;

  define("faviconSwap", true);

  let ours = null; // <link rel=icon> for the Bitvest Plus icon
  let svgText = ""; // the icon's SVG, for drawing count badges on
  let alertLink = null; // the icon with a red count badge
  let alertCount = 0; // 0 = no badge
  let removed = []; // the site's own icon links, kept so they can be put back
  let observer = null;

  // Icons are data: URLs because browsers won't reliably show a
  // chrome-extension:// or moz-extension:// URL as a page's favicon.
  const iconLink = (text) =>
    el("link", { rel: "icon", type: "image/svg+xml", href: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(text) });

  async function load() {
    if (ours) return;
    svgText = await (await fetch(ext.runtime.getURL("icons/icon.svg"))).text();
    ours = iconLink(svgText);
  }

  // A red badge with the count in its top-right corner, like an app's unread
  // badge. Big enough to read at 16px.
  function badgeLink(count) {
    const label = count > 9 ? "9+" : String(count);
    const badge =
      '<circle cx="80" cy="48" r="47" fill="#e53935" stroke="#fff" stroke-width="5"/>' +
      `<text x="80" y="48" dy="0.36em" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="${label.length > 1 ? 58 : 76}" fill="#fff">${label}</text>`;
    return iconLink(svgText.replace(/<\/svg>\s*$/, badge + "</svg>"));
  }

  const isOurs = (l) => l === ours || l === alertLink || l.dataset.bvplusFallback;

  // Make the page show whichever icon it should right now.
  function render() {
    const wanted = alertCount ? alertLink : settings.faviconSwap ? ours : null;
    if (wanted) {
      document.head.querySelectorAll('link[rel~="icon"]').forEach((l) => {
        if (l === wanted) return;
        if (!isOurs(l)) removed.push(l);
        l.remove();
      });
      if (!wanted.isConnected) document.head.append(wanted);
      // Re-apply if the site adds its own icon link later.
      observer ??= new MutationObserver(render);
      observer.observe(document.head, { childList: true });
      return;
    }
    observer?.disconnect();
    ours?.remove();
    alertLink?.remove();
    if (removed.length) {
      document.head.append(...removed);
      removed = [];
    } else if (!document.head.querySelector('link[rel~="icon"]')) {
      // Bitvest has no icon link, just /favicon.ico. Point at it explicitly
      // so the browser swaps back straight away.
      const fallback = el("link", { rel: "icon", href: "/favicon.ico" });
      fallback.dataset.bvplusFallback = "1";
      document.head.append(fallback);
    }
  }

  async function apply() {
    try {
      await load();
    } catch (err) {
      console.warn("[Bitvest Plus] could not load favicon", err);
      return;
    }
    render();
  }

  onChange("faviconSwap", apply);
  onStart(apply);

  B.favicon = {
    // Show a red badge with `count` on the icon; 0 clears it.
    alert(count) {
      count = Math.max(0, count | 0);
      if (count === alertCount || !ours) return;
      alertLink?.remove();
      alertCount = count;
      alertLink = count ? badgeLink(count) : null;
      render();
    },
  };

  addRow("settings", () =>
    switchRow(
      "faviconSwap",
      "Bitvest Plus tab icon",
      "Show the Bitvest Plus icon in your browser tab instead of Bitvest's."
    )
  );
})();
