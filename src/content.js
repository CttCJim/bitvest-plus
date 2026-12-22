// Bitvest Plus: adds a "Plus" tab to bitvest.io's side menu.
//
// The site's side menu is `.side-tabs > .tab[data-tab=NAME]`, and each tab
// shows the panel `.tab-container > .section.NAME` (hidden ones carry
// `.closed`). The site binds its click handlers directly to the existing tab
// elements, so our injected tab does its own switching.
(() => {
  "use strict";

  const TAB = "bvplus"; // data-tab name and section class for our panel
  const REPO_URL = "https://github.com/CttCJim/bitvest-plus";
  const PATREON_URL = ""; // TODO: fill in once the Patreon page is ready

  // Plus glyph drawn in currentColor so it follows the site theme like the
  // other menu icons (which come from an icon font).
  const PLUS_SVG =
    '<svg class="bvplus-tab-icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="9.5" y="2" width="5" height="20" rx="1.5"/>' +
    '<rect x="2" y="9.5" width="20" height="5" rx="1.5"/></svg>';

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

  // Swap the tab's favicon for ours so users can see the extension is active.
  // The icon is read into a data: URL because browsers won't reliably show a
  // chrome-extension:// or moz-extension:// URL as a page's favicon.
  async function replaceFavicon() {
    const ext = globalThis.browser ?? globalThis.chrome;
    let href;
    try {
      const blob = await (await fetch(ext.runtime.getURL("icons/icon.svg"))).blob();
      href = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } catch (err) {
      console.warn("[Bitvest Plus] could not load favicon", err);
      return;
    }

    const ours = el("link", { rel: "icon", type: "image/svg+xml", href });
    ours.dataset.bvplus = "";
    const apply = () => {
      document.head
        .querySelectorAll('link[rel~="icon"]:not([data-bvplus])')
        .forEach((l) => l.remove());
      if (!ours.isConnected) document.head.append(ours);
    };
    apply();
    // Re-apply if the site ever adds its own icon link later.
    new MutationObserver(apply).observe(document.head, { childList: true });
  }

  replaceFavicon();

  function tryInit() {
    const sideTabs = document.querySelector(".side-tabs");
    const container = document.querySelector(".tab-container");
    if (!sideTabs || !container) return false;
    build(sideTabs, container);
    return true;
  }

  if (!tryInit()) {
    const obs = new MutationObserver(() => tryInit() && obs.disconnect());
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
