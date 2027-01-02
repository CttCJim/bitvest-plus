// Bitvest Plus: how long your quests have left, for every feature that needs it.
//
// Bitvest's regular update (about every 30 seconds) carries the exact seconds:
// "quest-seconds", [left to finish the set, left to start the next one].
// page-bridge.js passes them on, and we count down from there.
//
// The page's own timers (.quest-time-remaining and .quest-time-break, H:MM) are
// only the fallback. Their "0:00" can mean the time is up, but it's also what
// the page says before your quests have loaded, and again when your login drops
// for a moment. So both at 0:00 counts as "not known" for the first minute.
(() => {
  "use strict";

  const B = BVPlus;
  const FRESH_MS = 3 * 60 * 1000; // no update for this long: back to the page's timers
  const LOADING_MS = 60 * 1000;

  let exact = null; // { at, finish, chain }: when it came, and both deadlines
  let bothZeroSince = 0;

  // "H:MM" or "H:MM:SS" (hours can exceed 24) -> seconds, or null if unreadable.
  function seconds(sel) {
    const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec((document.querySelector(`.quest-section ${sel}`)?.textContent || "").trim());
    return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0) : null;
  }

  // { finish, chain } in seconds: left to finish this set (0: the next one can
  // be started), and left to start the next one before the chain is lost (null
  // if the page doesn't say). Null while Bitvest hasn't told us.
  const loggedIn = () =>
    document.body.classList.contains("logged-in") && !document.documentElement.classList.contains("bv-fast-login");

  B.questTimes = () => {
    if (!loggedIn()) return null;
    const now = Date.now();
    if (exact && now - exact.at < FRESH_MS) {
      bothZeroSince = 0;
      const left = (deadline) => Math.max(0, Math.ceil((deadline - now) / 1000));
      return { finish: left(exact.finish), chain: left(exact.chain) };
    }
    const finish = seconds(".quest-time-remaining");
    const chain = seconds(".quest-time-break");
    if (finish === 0 && chain === 0) {
      bothZeroSince ||= now;
      if (now - bothZeroSince < LOADING_MS) return null;
    } else bothZeroSince = 0;
    return finish === null ? null : { finish, chain };
  };

  // Calls fn whenever Bitvest sent new times.
  const listeners = [];
  B.onQuestTimes = (fn) => listeners.push(fn);

  document.addEventListener("bvplus:quest-times", (e) => {
    let t = null;
    try {
      t = JSON.parse(e.detail);
    } catch {}
    const now = Date.now();
    exact = t ? { at: now, finish: now + t[0] * 1000, chain: now + t[1] * 1000 } : null;
    listeners.forEach((fn) => fn());
  });

  B.onStart(() => {
    document.dispatchEvent(new CustomEvent("bvplus:quest-times-watch"));
    // Logging in loads your quests again, so the wait starts over.
    const login = new MutationObserver(() => {
      if (!loggedIn()) bothZeroSince = 0;
    });
    for (const n of [document.body, document.documentElement]) login.observe(n, { attributes: true, attributeFilter: ["class"] });
  });
})();
