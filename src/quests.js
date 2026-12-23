// Bitvest Plus: Quest Auto-Start. Starts the user's daily quests as soon as
// Bitvest allows it.
//
// How the site works: its regular update poll (about every second while the
// tab is visible, every 30 seconds in the background) writes the quest timers
// into the Daily Quests panel, open or not. Quests can be started when
// "Remaining" (.quest-time-remaining, H:MM) reaches 0:00. The Start button
// lives in the form that posts act=start_quest; the site's own click handler
// sends it.
//
// We watch that timer element and react when the site updates it, then click
// exactly that form's button. Bitvest only rewrites the timer when its value
// changes, so a timer already sitting at 0:00 never changes again: we also
// look every 30 seconds and whenever the tab comes back into view. Every open
// Bitvest tab may click Start: a second start is only wasted effort, while a
// missed one can cost the quest chain, so nothing holds a start back. Bitvest's
// answer to the start comes back through page-bridge.js; a failed start waits
// a few minutes before it is retried.
(() => {
  "use strict";

  const { ext, settings, define, onChange, el, switchRow, addRow, onStart } = BVPlus;

  const KEY = "questAutoStart";
  const SETTLE_MS = 2 * 60 * 1000; // after Bitvest said yes, give its timer this long to reset
  const RETRY_MS = 5 * 60 * 1000; // wait after a failed start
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

  // "H:MM" or "H:MM:SS" (hours can exceed 24) -> minutes (rounded up, so
  // 0:00:30 is not yet 0), or null if unreadable.
  function parseMinutes(text) {
    const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec((text || "").trim());
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]) + (Number(m[3] || 0) > 0 ? 1 : 0);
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
      setStatus("Off");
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
    const text = remainingEl?.textContent.trim();
    const mins = parseMinutes(text);
    if (mins === null) {
      setStatus("Waiting for the quest timer…");
      return;
    }

    if (mins > 0) {
      if (inFlight) succeeded();
      const last =
        Date.now() - lastStartedAt < LAST_STARTED_SHOWN_MS
          ? ` Last auto-started ${formatTime(lastStartedAt)}.`
          : "";
      setStatus(`Next quests in ${text}.${last}`, "ok");
      return;
    }

    // The timer is at 0:00: quests are ready.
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
    retryAt = 0;
    lastStartedAt = Date.now();
    ext.storage.local.set({ questLastStartedAt: lastStartedAt }).catch(() => {});
  }

  function failed(reason) {
    if (!/[.!?"]$/.test(reason)) reason += ".";
    retryReason = reason;
    retryAt = Date.now() + RETRY_MS;
    setStatus(`Couldn't start quests: ${reason} Trying again at ${formatTime(retryAt)}.`, "error");
    recheckIn(RETRY_MS);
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
    retryAt = 0;
    setStatus("Off");
  }

  const apply = () => (settings[KEY] ? enable() : disable());

  onChange(KEY, apply);
  onStart(async () => {
    try {
      ({ questLastStartedAt: lastStartedAt = 0 } = await ext.storage.local.get("questLastStartedAt"));
    } catch {}
    apply();
  });

  addRow("utilities", () =>
    switchRow(
      KEY,
      "Quest Auto-Start",
      "Start your daily quests automatically as soon as they're ready.",
      status
    )
  );
})();
