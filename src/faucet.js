// Bitvest Plus: faucet alerts. Three switches, all off by default:
// - a desktop alert when the faucet can be claimed,
// - a desktop alert when the faucet is back to 100% size,
// - a highlight on the Rewards tab icon while the faucet can be claimed.
//
// We only watch what Bitvest already shows on the Rewards tab's Faucet Stats:
// "Next Faucet" (.faucet-available: "45 Seconds" counting down, then "Now!")
// and "Faucet Size" (.faucet-next-full: "62% ..." or "100%"; a Super Faucet
// shows .faucet-super-size instead). Bitvest keeps both up to date in every
// tab, so this sends no requests. Alerts fire on a change seen in this tab,
// never just because a page loaded with the faucet already ready.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, onChange, switchRow, addRow, onStart, notify } = B;

  define("faucetReadyAlert", false);
  define("faucetFullAlert", false);
  define("faucetTabGlow", false);

  const available = () => document.querySelector(".faucet-available");
  const size = () => document.querySelector(".faucet-next-full");
  const rewardsTab = () => document.querySelector('.side-tabs .tab[data-tab="faucet"]');
  const visible = (n) => !!n && !n.hidden && n.style.display !== "none" && getComputedStyle(n).display !== "none";

  // null when Bitvest shows nothing (logged out, or the stats aren't loaded).
  function isReady() {
    const text = available()?.textContent.trim() || "";
    if (!text) return null;
    return /^now\b/i.test(text);
  }
  function isFull() {
    if (visible(document.querySelector(".faucet-super-size"))) return true;
    const m = /(\d+(?:\.\d+)?)\s*%/.exec(size()?.textContent || "");
    return m ? Number(m[1]) >= 100 : null;
  }

  let ready = null;
  let full = null;
  const bucket = () => Math.floor(Date.now() / 120000); // several tabs, one alert

  function paintTab() {
    rewardsTab()?.classList.toggle("bvplus-faucet-ready", !!(settings.faucetTabGlow && ready));
  }

  function check() {
    const nowReady = isReady();
    const nowFull = isFull();
    if (nowReady !== null) {
      if (ready === false && nowReady && settings.faucetReadyAlert) {
        notify({ key: `faucet:ready:${bucket()}`, slot: "faucet", title: "Faucet ready", message: "Your Bitvest faucet can be claimed now." });
      }
      ready = nowReady;
    }
    if (nowFull !== null) {
      if (full === false && nowFull && settings.faucetFullAlert) {
        notify({ key: `faucet:full:${bucket()}`, slot: "faucet", title: "Faucet at 100%", message: "Your Bitvest faucet is back to full size." });
      }
      full = nowFull;
    }
    paintTab();
  }

  onStart(() => {
    const targets = [available(), size(), document.querySelector(".faucet-super-size")].filter(Boolean);
    if (!targets.length) return; // Bitvest changed its Rewards tab; stay out of the way
    const observer = new MutationObserver(check);
    for (const t of targets) observer.observe(t, { childList: true, characterData: true, subtree: true, attributes: true });
    check();
    onChange("faucetTabGlow", paintTab);
  });

  addRow("utilities", () => switchRow("faucetReadyAlert", "Faucet ready alert", "A desktop alert when your faucet can be claimed."));
  addRow("utilities", () => switchRow("faucetFullAlert", "Faucet full-size alert", "A desktop alert when your faucet is back to 100% size."));
  addRow("utilities", () => switchRow("faucetTabGlow", "Highlight Rewards tab", "Make the Rewards tab icon glow while your faucet can be claimed."));
})();
