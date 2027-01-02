// Bitvest Plus: Quest Auto-Start. Starts the user's daily quests as soon as
// Bitvest allows it.
//
// When: BVPlus.questTimes() (questtimes.js) says how long is left, from the
// exact seconds in Bitvest's updates. Quests can be started once that is 0. The
// Start button lives in the form that posts act=start_quest; the site's own
// click handler sends it, and we click exactly that form's button.
//
// We look whenever new times come in, when the time is up, every 30 seconds,
// and when the tab comes back into view. Every open Bitvest tab may click
// Start: a second start is only wasted effort, while a missed one can cost the
// quest chain, so nothing holds a start back. Bitvest's answer comes back
// through page-bridge.js; a failed start is retried after a minute, and from
// the third failure on every few minutes.
(() => {
  "use strict";

  const B = BVPlus;
  const { ext, settings, define, onChange, el, switchRow, addRow, onStart } = B;

  const KEY = "questAutoStart";
  const SETTLE_MS = 2 * 60 * 1000; // after Bitvest said yes, give its timer this long to reset
  const SOON_MS = 60 * 1000; // wait after the first two failed starts in a row
  const RETRY_MS = 5 * 60 * 1000; // and after any more
  const OUTCOME_MS = 45 * 1000; // how long to wait for the timer to reset after clicking
  const LAST_STARTED_SHOWN_MS = 36 * 60 * 60 * 1000;
  const POLL_MS = 30 * 1000;

  define(KEY, false);
  BVPlus.requires(KEY, [
    [".quest-section .quest-time-remaining", "the quest Remaining timer"],
    ['.quest-section input[name="act"][value="start_quest"]', "the quest Start button"],
  ]);

  const status = el("span", { className: "bvplus-status" });
  let remainingEl = null;
  let observer = null;
  let inFlight = false; // clicked Start, waiting to see the timer reset
  let retryAt = 0;
  let retryReason = "";
  let failures = 0; // in a row
  let lastStartedAt = 0;
  let outcomeTimer = 0;
  let recheckTimer = 0;
  let pollTimer = 0;
  let loginObserver = null; // Bitvest marks the page logged in after it loads

  // ------------------------------------------------------------- helpers

  function setStatus(text, kind = "") {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  // Seconds -> "H:MM", rounded up as Bitvest does.
  function clock(secs) {
    const mins = Math.ceil(secs / 60);
    return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}`;
  }

  // Finds the timer (again, if Bitvest replaced it) and watches it.
  function watchTimer() {
    if (remainingEl?.isConnected && observer) return;
    observer?.disconnect();
    observer = null;
    remainingEl = document.querySelector(".quest-section .quest-time-remaining");
    if (!remainingEl) return;
    observer = new MutationObserver(check);
    observer.observe(remainingEl, { childList: true, characterData: true, subtree: true });
  }

  function formatTime(ts) {
    const d = new Date(ts);
    const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return d.toDateString() === new Date().toDateString()
      ? time
      : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
  }

  function findStartButton() {
    const form = document.querySelector('form input[name="act"][value="start_quest"]')?.form;
    const button = form?.querySelector("button");
    if (!button || button.disabled || button.classList.contains("disabled")) return null;
    return button;
  }

  function recheckIn(ms) {
    clearTimeout(recheckTimer);
    recheckTimer = setTimeout(check, ms);
  }

  // ---------------------------------------------------------------- logic

  function check() {
    if (!settings[KEY]) {
      setStatus("");
      return;
    }
    if (!document.body.classList.contains("logged-in")) {
      setStatus("Log in to Bitvest to use this.");
      return;
    }

    // While Bitvest is still finishing its quick login at page load, it
    // ignores form clicks, and the timer may not be filled in yet.
    if (document.documentElement.classList.contains("bv-fast-login")) {
      setStatus("Waiting for Bitvest to finish logging in…");
      return;
    }

    watchTimer();
    const times = B.questTimes();
    if (!times) {
      setStatus("Waiting for Bitvest to load your quests…");
      return;
    }

    if (times.finish > 0) {
      if (inFlight) succeeded();
      const last =
        Date.now() - lastStartedAt < LAST_STARTED_SHOWN_MS
          ? ` Last auto-started ${formatTime(lastStartedAt)}.`
          : "";
      setStatus(`Next quests in ${clock(times.finish)}.${last}`, "ok");
      // Be there when the time is up, and no earlier than Bitvest's own clock.
      if (times.finish * 1000 < 2 * POLL_MS) recheckIn(times.finish * 1000 + 2000);
      return;
    }

    // Time's up: quests are ready.
    if (inFlight) return;
    if (Date.now() - lastStartedAt < SETTLE_MS) {
      setStatus("Quests started. Waiting for Bitvest's timer to reset…", "ok");
      return;
    }
    if (Date.now() < retryAt) {
      setStatus(`Couldn't start quests: ${retryReason} Trying again at ${formatTime(retryAt)}.`, "error");
      return;
    }
    tryStart();
  }

  function tryStart() {
    const button = findStartButton();
    if (!button) {
      failed("the Start button isn't available.");
      return;
    }

    inFlight = true;
    setStatus("Starting your quests…");
    document.dispatchEvent(new CustomEvent("bvplus:quest-watch"));
    button.click();
    clearTimeout(outcomeTimer);
    outcomeTimer = setTimeout(() => {
      if (!inFlight) return;
      inFlight = false;
      failed("Bitvest didn't start them.");
    }, OUTCOME_MS);
  }

  // Bitvest's answer to our start, from page-bridge.js.
  document.addEventListener("bvplus:quest-reply", (e) => {
    if (!inFlight) return;
    let reply = {};
    try {
      reply = JSON.parse(e.detail);
    } catch {}
    if (reply.ok) {
      succeeded();
      check();
    } else {
      inFlight = false;
      clearTimeout(outcomeTimer);
      failed(reply.msg ? `Bitvest said "${reply.msg}"` : "Bitvest didn't start them.");
    }
  });

  function succeeded() {
    inFlight = false;
    clearTimeout(outcomeTimer);
    retryAt = failures = 0;
    lastStartedAt = Date.now();
    ext.storage.local.set({ questLastStartedAt: lastStartedAt }).catch(() => {});
  }

  function failed(reason) {
    if (!/[.!?"]$/.test(reason)) reason += ".";
    retryReason = reason;
    const wait = ++failures > 2 ? RETRY_MS : SOON_MS;
    retryAt = Date.now() + wait;
    setStatus(`Couldn't start quests: ${reason} Trying again at ${formatTime(retryAt)}.`, "error");
    recheckIn(wait);
  }

  const onVisible = () => document.visibilityState === "visible" && check();

  function enable() {
    clearInterval(pollTimer);
    pollTimer = setInterval(check, POLL_MS);
    loginObserver ??= new MutationObserver(check);
    loginObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    loginObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("visibilitychange", onVisible);
    check();
  }

  function disable() {
    observer?.disconnect();
    observer = null;
    clearInterval(pollTimer);
    loginObserver?.disconnect();
    document.removeEventListener("visibilitychange", onVisible);
    clearTimeout(outcomeTimer);
    clearTimeout(recheckTimer);
    inFlight = false;
    retryAt = failures = 0;
    setStatus("");
  }

  const apply = () => (settings[KEY] ? enable() : disable());

  onChange(KEY, apply);
  onStart(async () => {
    try {
      ({ questLastStartedAt: lastStartedAt = 0 } = await ext.storage.local.get("questLastStartedAt"));
    } catch {}
    apply();
    B.onQuestTimes(() => settings[KEY] && check());
  });

  addRow("quests", () =>
    switchRow(
      KEY,
      "Quest Auto-Start",
      "Starts your daily quests as soon as they're ready.",
      status
    ),
    10
  );
})();
