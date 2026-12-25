// Bitvest Plus: remember which bet-feed tab (page footer) you last picked, and
// open it again when Bitvest loads. Switchable under Settings.
//
// The feed's tabs are .bet-select .filter[data-filter=...] ("all", "self" for
// My Bets, "high", ...). Bitvest switches tabs on a click, and doesn't
// remember the choice. We note the tab you pick in extension storage, and open
// it again when the page loads. A mouse click is real (isTrusted); the keyboard
// and Bitvest's narrow-screen dropdown make Bitvest click the tab by script,
// so a scripted click counts as yours only right after a real key press or
// dropdown change, never when Bitvest switches tabs by itself.
//
// When the page loads, Bitvest's handlers may not be bound yet, and you may
// not be logged in yet (My Bets needs that, and Bitvest marks the page logged
// in a moment later, which may also reset the feed). So for the first 20
// seconds we keep putting the tab back whenever it isn't the active one,
// unless you pick a tab yourself in that time.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, set, switchRow, addRow, onStart } = B;

  const WINDOW_MS = 20 * 1000;
  const EVERY_MS = 250;

  define("feedRemember", true);
  BVPlus.requires("feedRemember", [[".bet-select .filter[data-filter]", "the bet feed tabs"]], { loggedIn: false });
  define("feedTab", ""); // "" until you pick a tab

  onStart(() => {
    const tabs = document.querySelector(".bet-select");
    if (!tabs) return; // Bitvest changed its footer; stay out of the way

    let userPicked = false;
    let restoring = false; // our own click, not yours
    let lastInput = 0; // when you last pressed a key or changed the dropdown
    const noteInput = (e) => e.isTrusted && (lastInput = Date.now());
    document.addEventListener("keydown", noteInput, true);
    document.addEventListener("change", noteInput, true);
    tabs.addEventListener(
      "click",
      (e) => {
        if (restoring) return;
        const tab = e.target.closest(".filter[data-filter]");
        if (!tab || !(e.isTrusted || Date.now() - lastInput < 1000)) return;
        userPicked = true;
        if (settings.feedRemember && tab.dataset.filter !== settings.feedTab) set("feedTab", tab.dataset.filter);
      },
      { capture: true }
    );

    const want = settings.feedTab;
    if (!settings.feedRemember || !want) return;

    const until = Date.now() + WINDOW_MS;
    const attempt = () => {
      if (userPicked || !settings.feedRemember || Date.now() > until) return;
      const tab = [...tabs.querySelectorAll(".filter[data-filter]")].find((t) => t.dataset.filter === want);
      if (!tab) return; // that tab is gone
      const ready = want !== "self" || document.body.classList.contains("logged-in"); // My Bets needs an account
      if (ready && !tab.classList.contains("active")) {
        restoring = true;
        try {
          tab.click();
        } finally {
          restoring = false;
        }
      }
      setTimeout(attempt, EVERY_MS);
    };
    attempt();
  });

  addRow("money", () =>
    switchRow("feedRemember", "Remember bet feed tab", { short: "Opens the bet feed on the tab you last picked.", full: "Open the bet feed on the tab you last picked (All Bets, My Bets, …) when Bitvest loads." }), 60
  );
})();
