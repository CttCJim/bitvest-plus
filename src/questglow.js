// Bitvest Plus: Highlight quests to do. The Rewards tab icon glows gold while
// today's quests aren't all finished, or a new set is ready to start. Its own
// switch, apart from the faucet's green glow; when both apply the icon
// alternates between the two, and the Quest chain alarm's red beats both.
//
// It reads the quest panel through chainalarm.js (B.questState), which Bitvest
// keeps current in every tab, so this sends no requests.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, onChange, switchRow, addRow, onStart } = B;

  const KEY = "questTabGlow";
  const POLL_MS = 30 * 1000;

  define(KEY, true);
  B.requires(KEY, [
    [".quest-section .quest-time-remaining", "the quest Remaining timer"],
    [B.QUEST_ROW, "the list of today's quests"],
    ['.side-tabs .tab[data-tab="faucet"]', "the Rewards tab"],
  ]);

  let timer = 0;
  let observer = null;
  let watched = null;

  function toDo() {
    // Logged out, or Bitvest hasn't filled in the timer yet.
    if (!document.body.classList.contains("logged-in")) return false;
    if (document.documentElement.classList.contains("bv-fast-login")) return false;
    const q = B.questState();
    return !!q && (q.kind === "start" || q.open > 0);
  }

  function check() {
    if (settings[KEY]) watch();
    document
      .querySelector('.side-tabs .tab[data-tab="faucet"]')
      ?.classList.toggle("bvplus-quests-todo", !!settings[KEY] && toDo());
  }

  // Watch the quest panel; found again if Bitvest replaces it.
  function watch() {
    const section = document.querySelector(".quest-section");
    if (!section || section === watched) return;
    observer?.disconnect();
    watched = section;
    observer = new MutationObserver(check);
    observer.observe(section, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  }

  function apply() {
    clearInterval(timer);
    if (settings[KEY]) {
      timer = setInterval(check, POLL_MS);
    } else {
      observer?.disconnect();
      observer = watched = null;
    }
    check();
  }

  onStart(() => {
    apply();
    onChange(KEY, apply);
    B.onQuestTimes(check);
    // Bitvest marks the page logged in a moment after it loads.
    const login = new MutationObserver(() => settings[KEY] && check());
    for (const n of [document.body, document.documentElement]) login.observe(n, { attributes: true, attributeFilter: ["class"] });
  });

  addRow("quests", () =>
    switchRow(KEY, "Highlight quests to do", { short: "Rewards tab glows gold while quests are left.", full: "Make the Rewards tab icon glow gold while you have quests to finish, or a new set to start." }),
    40
  );
})();
