// Bitvest Plus: tells you when a newer version is on GitHub. Bitvest Plus isn't
// in an extension store, so nothing updates it for you. The exception is the
// signed Firefox version (scripts/firefox.mjs), which has an update_url in its
// manifest: Firefox updates that one by itself, so none of this runs there.
//
// The background script reads the version from manifest.json on GitHub at most
// every 6 hours and keeps the answer in extension storage. Each Bitvest tab
// shows it at once from storage, then asks for a fresh check a little after
// the page has loaded. A newer version puts a dot on the Plus tab and a notice
// at the top of the Plus panel with a download link. The background script puts
// a dot on the toolbar button too, and popup.js a notice in the dashboard.
(() => {
  "use strict";

  const B = BVPlus;
  const { ext, settings, define, onChange, el, switchRow, addRow, top, onStart } = B;

  if (ext.runtime.getManifest().browser_specific_settings?.gecko?.update_url) return;

  const REPO = "https://github.com/CttCJim/bitvest-plus";
  const ZIP = `${REPO}/archive/refs/heads/main.zip`;
  const CHANGES = `${REPO}/commits/main`;
  const FIRST_CHECK_MS = 20 * 1000; // let Bitvest load first
  const RECHECK_MS = 30 * 60 * 1000; // the background still waits 6 hours between requests

  define("updateCheck", true);

  let info = null; // the background's answer
  let checking = false;
  const status = el("span", { className: "bvplus-status" });
  const latestText = el("b");
  const currentText = el("span");
  const notice = el(
    "div",
    { className: "bvplus-update", hidden: true },
    el("div", {}, "Update available: Bitvest Plus ", latestText, currentText),
    el(
      "div",
      { className: "bvplus-update-links" },
      el("a", { href: ZIP, target: "_blank", rel: "noopener noreferrer", className: "bvplus-update-download", textContent: "Download" }),
      " · ",
      el("a", { href: CHANGES, target: "_blank", rel: "noopener noreferrer", textContent: "What's new" })
    ),
    el("small", {
      textContent:
        "Unzip it over your Bitvest Plus folder, press reload on Bitvest Plus in your browser's extensions page, then refresh Bitvest.",
    })
  );
  const checkNow = el("button", { type: "button", className: "bvplus-link-button", textContent: "Check now" });
  checkNow.addEventListener("click", (e) => {
    e.preventDefault(); // inside the switch's label
    ask({ force: true });
  });

  const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  function render() {
    const on = settings.updateCheck;
    const available = on && !!info?.available;
    notice.hidden = !available;
    latestText.textContent = info?.latest || "";
    currentText.textContent = info ? ` (you have ${info.current})` : "";
    document.querySelector('.side-tabs .tab[data-tab="bvplus"]')?.classList.toggle("bvplus-update-dot", available);
    checkNow.hidden = !on;

    status.removeAttribute("data-kind");
    if (!on) status.textContent = "";
    else if (checking) status.textContent = "Checking GitHub…";
    else if (info?.error) {
      status.dataset.kind = "error";
      status.textContent = `Couldn't check for updates: ${info.error}.`;
    } else if (available) {
      status.dataset.kind = "ok";
      status.textContent = `Version ${info.latest} is available (you have ${info.current}).`;
    } else if (info?.checkedAt) status.textContent = `Up to date (${info.current}), checked ${time(info.checkedAt)}.`;
    else status.textContent = "";
  }

  async function ask(opts = {}) {
    if (!settings.updateCheck) return render();
    if (!opts.cachedOnly) {
      checking = true;
      render();
    }
    try {
      info = (await ext.runtime.sendMessage({ type: "update", ...opts })) || info;
    } catch (err) {
      info = { ...(info || {}), error: String(err.message || err) };
    }
    checking = false;
    render();
  }

  // Another tab's check lands in storage; show it here too.
  ext.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.updateInfo && settings.updateCheck) ask({ cachedOnly: true });
  });

  let timers = [];
  function schedule() {
    timers.forEach(clearTimeout);
    timers = [];
    render();
    if (!settings.updateCheck) return;
    ask({ cachedOnly: true });
    timers.push(setTimeout(() => ask(), FIRST_CHECK_MS));
    timers.push(setInterval(() => ask(), RECHECK_MS));
  }

  onStart(() => {
    schedule();
    onChange("updateCheck", schedule);
    // The Plus tab may be built after our first answer.
    setTimeout(render, 1000);
  });

  top.push(() => notice);
  addRow("general", () =>
    switchRow("updateCheck", "Check for updates", "Looks on GitHub every few hours.", status, checkNow), 85
  );
})();
