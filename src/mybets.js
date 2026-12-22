// Bitvest Plus: open the "My Bets" tab of the bet feed (page footer) instead
// of "All Bets" when the page loads. Switchable under Settings.
//
// The feed's tabs are .bet-select .filter[data-filter=...]; "self" is My Bets.
// Bitvest binds a click handler straight to each tab and doesn't remember
// the choice, so we click My Bets once per page load. The handler may not be
// bound yet when we run, so we retry for a few seconds until the tab turns
// active, and we never override a tab you picked yourself.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, switchRow, addRow, onStart } = B;

  const TRIES = 20;
  const EVERY_MS = 250;

  define("feedMyBets", true);

  onStart(() => {
    if (!settings.feedMyBets) return;
    if (!document.body.classList.contains("logged-in")) return; // My Bets needs an account
    const tabs = document.querySelector(".bet-select");
    if (!tabs) return; // Bitvest changed its footer; stay out of the way

    let userPicked = false;
    tabs.addEventListener("click", (e) => e.isTrusted && (userPicked = true), { capture: true, once: true });

    let tries = 0;
    const attempt = () => {
      const mine = tabs.querySelector('.filter[data-filter="self"]');
      if (!mine || userPicked || mine.classList.contains("active")) return;
      if (tries++ >= TRIES) return;
      mine.click();
      setTimeout(attempt, EVERY_MS); // check it took; if not, the handler wasn't bound yet
    };
    attempt();
  });

  addRow("settings", () =>
    switchRow("feedMyBets", "Open My Bets by default", "Show My Bets instead of All Bets in the bet feed when Bitvest loads."), 60
  );
})();
