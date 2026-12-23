// Bitvest Plus: adds a "Plus" tab to bitvest.io's side menu and builds its
// panel from the rows the feature files registered. Loaded last.
//
// The site's side menu is `.side-tabs > .tab[data-tab=NAME]`, and each tab
// shows the panel `.tab-container > .section.NAME` (hidden ones carry
// `.closed`). The site binds its click handlers directly to the existing tab
// elements, so our injected tab does its own switching.
(() => {
  "use strict";

  const { el, groups, corner, top, start } = BVPlus;

  const TAB = "bvplus"; // data-tab name and section class for our panel
  const REPO_URL = "https://github.com/CttCJim/bitvest-plus";
  const PATREON_URL = "https://www.patreon.com/CttCJim";
  const BUG_REPORTS_TO = "DarkneSS"; // Bitvest account that takes bug reports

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

  // A small brand icon link for the panel's title-bar corner. Opens in a new tab.
  function iconLink(label, url, svg, extraClass) {
    const a = el("a", {
      className: `bvplus-icon-link ${extraClass}`,
      href: url,
      target: "_blank",
      rel: "noopener noreferrer",
    });
    BVPlus.hint(a, label);
    a.setAttribute("aria-label", label);
    a.innerHTML = svg;
    return a;
  }

  // Opens Bitvest's chat and starts a PM to the author in the chat box. You
  // write the report and send it yourself; nothing is sent for you.
  function startBugReport() {
    document.querySelector('.side-tabs .tab[data-tab="chat"]')?.click();
    const box =
      document.querySelector(".chat-section:not(.inactive) .chat-message-box") ||
      [...document.querySelectorAll(".chat-message-box")].find((b) => b.offsetParent);
    if (!box) return;
    box.value = `/pm ${BUG_REPORTS_TO} `;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
    box.setSelectionRange?.(box.value.length, box.value.length);
  }

  // Top of the panel: these features are early, and where to report bugs.
  function alphaNotice() {
    const button = el("button", {
      type: "button",
      className: "bvplus-link-button bvplus-bug-report",
      textContent: "Report a bug",
      onclick: startBugReport,
    });
    BVPlus.hint(button, `Starts a PM to ${BUG_REPORTS_TO} in chat. You write it and send it.`);
    return el(
      "div",
      { className: "bvplus-alpha" },
      el("b", { textContent: "Alpha: " }),
      "these features are new and not guaranteed to work. ",
      button
    );
  }

  // A headed group of rows, e.g. Utilities or Settings. Empty groups are skipped.
  function group(title, rows) {
    if (!rows.length) return [];
    return [
      el("div", { className: "bvplus-heading", textContent: title }),
      el("div", { className: "bvplus-settings" }, ...rows.map((build) => build())),
    ];
  }

  function build(sideTabs, container) {
    if (sideTabs.querySelector(`.tab[data-tab="${TAB}"]`)) return;

    // No hover text, like Bitvest's own side-menu tabs.
    const tab = el("div", { className: "tab" });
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
          iconLink("Support CttCJim on Patreon", PATREON_URL, PATREON_SVG, "bvplus-patreon"),
          ...corner.map((build) => build())
        )
      ),
      alphaNotice(),
      ...top.map((build) => build()),
      ...group("Utilities", groups.utilities),
      ...group("Settings", groups.settings)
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

  // Load settings first so the switches render in their saved state, then
  // build the panel and start the features.
  start().then(() => {
    if (!tryInit()) {
      const obs = new MutationObserver(() => tryInit() && obs.disconnect());
      obs.observe(document.documentElement, { childList: true, subtree: true });
    }
  });
})();
