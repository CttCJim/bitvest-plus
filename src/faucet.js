// Bitvest Plus: faucet alerts. One switch, "Faucet alerts" (off by default),
// with its options under it:
// - a desktop alert when the faucet can be claimed (on),
// - a desktop alert when the faucet is back to 100% size (off),
// - a glow on the Rewards tab icon while the faucet can be claimed (on),
// - a sound with those alerts (none by default),
// - quiet while you hold over 200 TOK, which Bitvest won't let you claim with (on).
//
// We only watch what Bitvest already shows: on the Rewards tab's Faucet Stats,
// "Next Faucet" (.faucet-available: "45 Seconds" counting down, then "Now!")
// and "Faucet Size" (.faucet-next-full: "62% ..." or "100%"; a Super Faucet
// shows .faucet-super-size instead), and your TOK balance (.token-balance).
// Bitvest keeps them up to date in every tab, so this sends no requests.
// Alerts fire when something changes in this tab, never just because a page
// loaded with the faucet already ready.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, onChange, switchRow, selectRow, nest, el, addRow, onStart, notify, SOUNDS, playSound, playOnce, isFocused } = B;

  const TOKEN_LIMIT = 200;

  define("faucetAlerts", false);
  BVPlus.requires("faucetAlerts", [
    [".faucet-available", "the Next Faucet countdown"],
    [".faucet-next-full", "the Faucet Size"],
    [".token-balance", "your TOK balance"],
    ['.side-tabs .tab[data-tab="faucet"]', "the Rewards tab"],
  ]);
  define("faucetReadyAlert", true);
  define("faucetFullAlert", false);
  define("faucetTabGlow", true);
  define("faucetSound", "none");
  define("faucetSkipTokens", true);

  const available = () => document.querySelector(".faucet-available");
  const size = () => document.querySelector(".faucet-next-full");
  const rewardsTab = () => document.querySelector('.side-tabs .tab[data-tab="faucet"]');
  const visible = (n) => !!n && !n.hidden && getComputedStyle(n).display !== "none";

  // Each is null when Bitvest shows nothing (logged out, or not loaded yet).
  function isReady() {
    const text = available()?.textContent.trim() || "";
    return text ? /^now\b/i.test(text) : null;
  }
  function isFull() {
    if (visible(document.querySelector(".faucet-super-size"))) return true;
    const m = /(\d+(?:\.\d+)?)\s*%/.exec(size()?.textContent || "");
    return m ? Number(m[1]) >= 100 : null;
  }
  function tokens() {
    const m = /([\d,]+(?:\.\d+)?)\s*([KMB])?/i.exec(document.querySelector(".token-balance")?.textContent || "");
    if (!m) return null;
    const n = Number(m[1].replace(/,/g, ""));
    return n * ({ K: 1e3, M: 1e6, B: 1e9 }[(m[2] || "").toUpperCase()] || 1);
  }
  // Can you claim with your current balance? Unknown balance counts as yes.
  const balanceOk = () => !settings.faucetSkipTokens || !(tokens() > TOKEN_LIMIT);

  let ready = null; // claimable now (ready and balance allows it)
  let full = null;
  const bucket = () => Math.floor(Date.now() / 120000); // several tabs, one alert

  function paintTab() {
    rewardsTab()?.classList.toggle("bvplus-faucet-ready", !!(settings.faucetAlerts && settings.faucetTabGlow && ready));
  }

  function alert(kind, title, message) {
    const key = `faucet:${kind}:${bucket()}`;
    notify({ key, slot: "faucet", title, message, feature: "Faucet alerts", sound: settings.faucetSound });
    if (settings.faucetSound !== "none" && (settings.alertWhenFocused || !isFocused())) {
      playOnce(key, settings.faucetSound);
    }
  }

  function check() {
    const r = isReady();
    const f = isFull();
    const ok = balanceOk();
    if (r !== null) {
      const now = r && ok;
      if (ready === false && now && settings.faucetAlerts && settings.faucetReadyAlert) {
        alert("ready", "Faucet ready", "Your Bitvest faucet can be claimed now.");
      }
      ready = now;
    }
    if (f !== null) {
      const now = f && ok;
      if (full === false && now && settings.faucetAlerts && settings.faucetFullAlert) {
        alert("full", "Faucet at 100%", "Your Bitvest faucet is back to full size.");
      }
      full = now;
    }
    paintTab();
  }

  onStart(() => {
    const targets = [available(), size(), document.querySelector(".faucet-super-size")].filter(Boolean);
    if (!targets.length) return; // Bitvest changed its Rewards tab; stay out of the way
    const observer = new MutationObserver(check);
    const watch = { childList: true, characterData: true, subtree: true, attributes: true };
    for (const t of targets) observer.observe(t, watch);
    const balance = document.querySelector(".token-balance");
    if (balance) observer.observe(balance, { childList: true, characterData: true, subtree: true });
    check();
    for (const k of ["faucetAlerts", "faucetTabGlow", "faucetSkipTokens"]) onChange(k, check);
  });

  addRow("quests", () => {
    const test = el("button", { type: "button", className: "bvplus-link-button", textContent: "Play it" });
    test.addEventListener("click", (e) => {
      e.preventDefault();
      playSound(settings.faucetSound);
    });
    const soundRow = selectRow("faucetSound", "Alert sound", "Played with faucet alerts, in one Bitvest tab.", SOUNDS);
    soundRow.querySelector(".bvplus-setting-text")?.append(test);
    const showTest = () => (test.hidden = settings.faucetSound === "none");
    showTest();
    onChange("faucetSound", showTest);
    return nest(
      "faucetAlerts",
      switchRow("faucetAlerts", "Faucet alerts", "Know when your faucet can be claimed."),
      [
        () => switchRow("faucetReadyAlert", "Faucet ready alert", "A desktop alert when your faucet can be claimed."),
        () => switchRow("faucetFullAlert", "Faucet full-size alert", "A desktop alert when your faucet is back to 100% size."),
        () => switchRow("faucetTabGlow", "Highlight Rewards tab", "Make the Rewards tab icon glow while your faucet can be claimed."),
        soundRow,
        () =>
          switchRow(
            "faucetSkipTokens",
            "Not while over 200 TOK",
            { short: "No alerts or glow while you have too much to claim.", full: "Bitvest won't let you claim the faucet with more than 200 TOK, so no alerts or glow until you're at 200 or less." }
          ),
      ]
    );
  }, 50);
})();
