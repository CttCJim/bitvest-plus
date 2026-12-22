// Bitvest Toolkit: adds a "Toolkit" tab to bitvest.io's side menu.
//
// The site's side menu is `.side-tabs > .tab[data-tab=NAME]`, and each tab
// shows the panel `.tab-container > .section.NAME` (hidden ones carry
// `.closed`). The site binds its click handlers directly to the existing tab
// elements, so our injected tab does its own switching.
(() => {
  "use strict";

  const TAB = "bvx"; // data-tab name and section class for our panel
  const ext = globalThis.browser ?? globalThis.chrome;
  const iconUrl = ext.runtime.getURL("icons/icon.svg");

  function build(sideTabs, container) {
    if (sideTabs.querySelector(`.tab[data-tab="${TAB}"]`)) return;

    const tab = document.createElement("div");
    tab.className = "tab";
    tab.dataset.tab = TAB;
    tab.title = "Bitvest Toolkit";
    const img = document.createElement("img");
    img.className = "bvx-tab-icon";
    img.src = iconUrl;
    img.alt = "";
    tab.append(img, document.createTextNode("Toolkit"));

    // Sit just above Help, or at the end if Help ever moves.
    const help = sideTabs.querySelector('.tab[data-tab="help"]');
    help ? help.before(tab) : sideTabs.append(tab);

    const section = document.createElement("div");
    section.className = `closed section ${TAB}`;
    section.innerHTML = `
      <div class="title">Bitvest Toolkit</div>
      <div class="bvx-body">
        <img class="bvx-hero" src="${iconUrl}" alt="">
        <p>Toolkit features will live here.</p>
      </div>`;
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

  if (!tryInit()) {
    const obs = new MutationObserver(() => tryInit() && obs.disconnect());
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
