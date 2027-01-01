// Bitvest Plus: adds a "Plus" tab to bitvest.io's side menu and builds its
// panel from the rows the feature files registered. Loaded last.
//
// The site's side menu is `.side-tabs > .tab[data-tab=NAME]`, and each tab
// shows the panel `.tab-container > .section.NAME` (hidden ones carry
// `.closed`). The site binds its click handlers directly to the existing tab
// elements, so our injected tab does its own switching.
(() => {
  "use strict";

  const { el, settings, define, set, onChange, CATEGORIES, groups, corner, top, start } = BVPlus;

  const TAB = "bvplus"; // data-tab name and section class for our panel
  const REPO_URL = "https://github.com/CttCJim/bitvest-plus";
  const SITE_URL = "https://cttcjim.github.io/bitvest-plus/";
  const PATREON_URL = "https://www.patreon.com/CttCJim";

  // Plus glyph drawn in currentColor so it follows the site theme like the
  // other menu icons (which come from an icon font).
  const PLUS_SVG =
    '<svg class="bvplus-tab-icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="9.5" y="2" width="5" height="20" rx="1.5"/>' +
    '<rect x="2" y="9.5" width="20" height="5" rx="1.5"/></svg>';

  // A house, for the website.
  const HOME_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 1.5 12H5v9.5h5.2V15h3.6v6.5H19V12h3.5z"/></svg>';

  // Brand marks for the corner links, drawn in currentColor.
  // GitHub: the Octicons "mark-github" glyph.
  const GITHUB_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';
  // Patreon: the symbol from Patreon's official brand kit (PATREON_SYMBOL_1).
  const PATREON_SVG =
    '<svg viewBox="0 0 1080 1080" aria-hidden="true"><path d="M1033.05,324.45c-0.19-137.9-107.59-250.92-233.6-291.7c-156.48-50.64-362.86-43.3-512.28,27.2C106.07,145.41,49.18,332.61,47.06,519.31c-1.74,153.5,13.58,557.79,241.62,560.67c169.44,2.15,194.67-216.18,273.07-321.33c55.78-74.81,127.6-95.94,216.01-117.82C929.71,603.22,1033.27,483.3,1033.05,324.45z"/></svg>';

  // A small brand icon link for the panel's title-bar corner. Opens in a new tab.
  function iconLink(label, url, svg, extraClass) {
    const a = el("a", {
      className: `bvplus-icon-link ${extraClass}`,
      href: url,
      target: "_blank",
      rel: "noopener noreferrer",
    });
    BVPlus.hint(a, label);
    // The title bar is at the very top of the page, where a tooltip above it
    // would be off screen: open it below (Bootstrap reads data-placement).
    a.dataset.placement = "bottom";
    a.setAttribute("aria-label", label);
    a.append(BVPlus.icon(svg));
    return a;
  }

  // Top of the panel: where to report bugs, that this isn't Bitvest's own, and
  // how to support it.
  function notice() {
    const tip = el("button", { type: "button", className: "bvplus-link-button", textContent: "tip the author" });
    tip.addEventListener("click", () => BVPlus.openTip());
    const patreon = el("a", { href: PATREON_URL, target: "_blank", rel: "noopener noreferrer", textContent: "join the Patreon" });
    return el(
      "div",
      { className: "bvplus-notice" },
      "If you encounter a bug, use the report button above to let the dev know. Bitvest Plus is presented as-is and its developer takes no responsibility for losses incurred.",
      el("p", { className: "bvplus-disclaimer", textContent: "Bitvest Plus is an unofficial, fan-made extension. It isn't made by, endorsed by or affiliated with Bitvest." }),
      el("p", { className: "bvplus-support" }, "Bitvest Plus is free. If it's useful to you, you can ", tip, " or ", patreon, ".")
    );
  }

  // Report a bug, first in the title bar: starts a PM to the author in chat.
  // A bug glyph drawn in currentColor, like the other title-bar icons.
  const BUG_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 8h-2.81a5.99 5.99 0 0 0-1.82-1.96L17 4.41 15.59 3l-2.17 2.17a6 6 0 0 0-2.83 0L8.41 3 7 4.41l1.62 1.63C7.88 6.55 7.26 7.22 6.81 8H4v2h2.09c-.05.33-.09.66-.09 1v1H4v2h2v1c0 .34.04.67.09 1H4v2h2.81A5.99 5.99 0 0 0 12 21a5.99 5.99 0 0 0 5.19-3H20v-2h-2.09c.05-.33.09-.66.09-1v-1h2v-2h-2v-1c0-.34-.04-.67-.09-1H20zm-6 8h-4v-2h4zm0-4h-4v-2h4z"/></svg>';
  function bugButton() {
    const button = el("button", { type: "button", className: "bvplus-icon-link bvplus-bug-report" });
    button.append(BVPlus.icon(BUG_SVG));
    BVPlus.hint(button, "Report a bug (starts a PM to DarkneSS in chat; you write it and send it)");
    button.dataset.placement = "bottom"; // title bar: tooltip below, not off screen
    button.setAttribute("aria-label", "Report a bug");
    button.addEventListener("click", () => BVPlus.startBugReport());
    return button;
  }

  // A folding category: its heading (icon, title, how many features are on)
  // and its rows. Which ones are open is remembered; Quests starts open.
  define("panelCats", { quests: true });
  const inView = []; // run when the panel comes into view
  function category({ id, title, icon }) {
    const count = el("span", { className: "bvplus-cat-count" });
    const warn = el("span", { className: "bvplus-cat-warn", textContent: "!", hidden: true });
    warn.setAttribute("role", "img");
    warn.setAttribute("aria-label", "Something in here isn't working right now");
    BVPlus.hint(warn, "Something in here isn't working right now. Open it to see what.");
    const svg = el("span", { className: "bvplus-cat-icon" });
    svg.append(BVPlus.icon(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg>`));
    const head = el(
      "button",
      { type: "button", className: "bvplus-cat-head" },
      svg,
      el("span", { className: "bvplus-cat-title", textContent: title }),
      warn,
      count,
      el("span", { className: "bvplus-cat-arrow" })
    );
    const rows = el("div", { className: "bvplus-settings" }, ...groups[id].map((build) => build()));
    const node = el("div", { className: "bvplus-cat" }, head, rows);
    node.dataset.cat = id;

    // Features only, not the options under them.
    const switches = [...rows.querySelectorAll(".bvplus-switch")].filter((s) => !s.closest(".bvplus-group-children"));
    const isOpen = () => !!settings.panelCats?.[id];
    const paintCount = () => {
      const fresh = id === "alerts" ? BVPlus.alertLog.fresh() : 0;
      count.textContent = fresh ? `${fresh} new` : `${switches.filter((s) => settings[s.dataset.setting]).length} on`;
      count.classList.toggle("bvplus-cat-new", !!fresh);
    };
    const paint = () => {
      rows.hidden = !isOpen();
      node.classList.toggle("bvplus-open", isOpen());
      head.setAttribute("aria-expanded", String(isOpen()));
    };
    head.addEventListener("click", () => {
      set("panelCats", { ...settings.panelCats, [id]: !isOpen() });
      if (isOpen()) inView.forEach((fn) => fn());
    });
    onChange("panelCats", paint);
    for (const s of switches) onChange(s.dataset.setting, paintCount);
    BVPlus.onChecked(() => (warn.hidden = ![...rows.querySelectorAll(".bvplus-warning")].some((w) => !w.hidden)));
    if (id === "alerts") {
      // Alerts on screen are seen; the rest count as new.
      const look = () => {
        if (!document.hidden && rows.offsetParent) BVPlus.alertLog.seen();
        paintCount();
      };
      BVPlus.alertLog.onUpdate(look);
      onChange("alertsSeenAt", paintCount);
      document.addEventListener("visibilitychange", look);
      inView.push(look);
    }
    paint();
    paintCount();
    return node;
  }

  function build(sideTabs, container) {
    if (sideTabs.querySelector(`.tab[data-tab="${TAB}"]`)) return;

    // No hover text, like Bitvest's own side-menu tabs.
    const tab = el("div", { className: "tab" });
    tab.dataset.tab = TAB;
    tab.append(BVPlus.icon(PLUS_SVG), "Plus");

    // Sit just above Help, or at the end if Help ever moves.
    const help = sideTabs.querySelector('.tab[data-tab="help"]');
    help ? help.before(tab) : sideTabs.append(tab);

    const section = el(
      "div",
      { className: `closed section ${TAB}` },
      el(
        "div",
        { className: "title" },
        el("span", { className: "bvplus-title-text", textContent: "Bitvest Plus" }),
        el(
          "span",
          { className: "bvplus-corner" },
          bugButton(),
          iconLink("Bitvest Plus website", SITE_URL, HOME_SVG, "bvplus-home"),
          iconLink("Bitvest Plus on GitHub", REPO_URL, GITHUB_SVG, "bvplus-github"),
          iconLink("Support CttCJim on Patreon", PATREON_URL, PATREON_SVG, "bvplus-patreon"),
          ...corner.map((build) => build())
        )
      ),
      notice(),
      ...top.map((build) => build()),
      ...CATEGORIES.map(category)
    );
    container.append(section);

    // Like Bitvest's own tabs, clicking the open tab slides the sidebar away,
    // and clicking any tab brings it back. The click goes on to Bitvest, whose
    // menu closes itself on small screens.
    tab.addEventListener("click", () => {
      if (tab.classList.contains("active")) {
        tab.classList.remove("active");
        document.body.classList.add("hide-sidebar");
      } else {
        document.body.classList.remove("hide-sidebar");
        open(sideTabs, container, tab, section);
      }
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
    container.classList.remove("closed");
    tab.classList.add("active");
    section.classList.remove("closed");
    BVPlus.checkParts();
    inView.forEach((fn) => fn());
  }

  function tryInit() {
    const sideTabs = document.querySelector(".side-tabs");
    const container = document.querySelector(".tab-container");
    if (!sideTabs || !container) return false;
    build(sideTabs, container);
    return true;
  }

  // Load settings first so the switches render in their saved state, then
  // build the panel and start the features.
  start().then(() => {
    if (!tryInit()) {
      const obs = new MutationObserver(() => tryInit() && obs.disconnect());
      obs.observe(document.documentElement, { childList: true, subtree: true });
    }
  });
})();
