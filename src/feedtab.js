// Bitvest Plus: remember which bet-feed tab (page footer) you last picked, and
// open it again when Bitvest loads. Switchable under Settings.
//
// The feed's tabs are .bet-select .filter[data-filter=...] ("all", "self" for
// My Bets, "high", ...). Bitvest binds a click handler straight to each tab and
// doesn't remember the choice. We note the tab you click (real clicks only) in
// extension storage and click it once per page load. The site's handler may not
// be bound yet when we run, so we retry for a few seconds until the tab turns
// active, and a tab you pick yourself in the meantime wins.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, set, switchRow, addRow, onStart } = B;

  const TRIES = 20;
  const EVERY_MS = 250;

  define("feedRemember", true);
  define("feedTab", ""); // "" until you pick a tab

  onStart(() => {
    const tabs = document.querySelector(".bet-select");
    if (!tabs) return; // Bitvest changed its footer; stay out of the way

    let userPicked = false;
    tabs.addEventListener(
      "click",
      (e) => {
        if (!e.isTrusted) return; // our own restore click, not yours
        const tab = e.target.closest(".filter[data-filter]");
        if (!tab) return;
        userPicked = true;
        if (settings.feedRemember && tab.dataset.filter !== settings.feedTab) set("feedTab", tab.dataset.filter);
      },
      { capture: true }
    );

    const want = settings.feedTab;
    if (!settings.feedRemember || !want) return;
    if (want === "self" && !document.body.classList.contains("logged-in")) return; // My Bets needs an account

    let tries = 0;
    const attempt = () => {
      const tab = [...tabs.querySelectorAll(".filter[data-filter]")].find((t) => t.dataset.filter === want);
      if (!tab || userPicked || tab.classList.contains("active")) return;
      if (tries++ >= TRIES) return;
      tab.click();
      setTimeout(attempt, EVERY_MS); // check it took; if not, the handler wasn't bound yet
    };
    attempt();
  });

  addRow("settings", () =>
    switchRow("feedRemember", "Remember bet feed tab", "Open the bet feed on the tab you last picked (All Bets, My Bets, …) when Bitvest loads."), 60
  );
})();
