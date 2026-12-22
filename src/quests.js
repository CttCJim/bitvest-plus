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
// So instead of polling, we watch that timer element and react when the site
// updates it, then click exactly that form's button. One tab claims each start
// (Web Locks + a timestamp in extension storage), and a failed start waits a
// few minutes before it is retried.
(() => {
  "use strict";

  const { ext, settings, define, onChange, el, switchRow, addRow, onStart } = BVPlus;

  const KEY = "questAutoStart";
  const CLAIM_MS = 2 * 60 * 1000; // other tabs stand back this long after a claim
  const RETRY_MS = 5 * 60 * 1000; // wait after a failed start
  const OUTCOME_MS = 45 * 1000; // how long to wait for the timer to reset after clicking
  const LAST_STARTED_SHOWN_MS = 36 * 60 * 60 * 1000;

  define(KEY, false);

  const status = el("span", { className: "bvplus-status" });
  let remainingEl = null;
  let observer = null;
  let inFlight = false; // clicked Start, waiting to see the timer reset
  let retryAt = 0;
  let retryReason = "";
  let lastStartedAt = 0;
  let outcomeTimer = 0;
  let recheckTimer = 0;

  // ------------------------------------------------------------- helpers

  function setStatus(text, kind = "") {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  // "H:MM" (hours can exceed 24) -> minutes, or null if unreadable.
  function parseMinutes(text) {
    const m = /^(\d+):(\d{2})$/.exec((text || "").trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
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

  // Claim this start for this tab, so only one open bitvest tab clicks.
  async function claim() {
    const run = async () => {
      const { questClaimAt = 0 } = await ext.storage.local.get("questClaimAt");
      if (Date.now() - questClaimAt < CLAIM_MS) return false;
      await ext.storage.local.set({ questClaimAt: Date.now() });
      return true;
    };
    return navigator.locks
      ? navigator.locks.request("bvplus-quest-start", run)
      : run();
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
    if (Date.now() < retryAt) {
      setStatus(`Couldn't start quests: ${retryReason} Trying again at ${formatTime(retryAt)}.`, "error");
      return;
    }
    tryStart();
  }

  async function tryStart() {
    const button = findStartButton();
    if (!button) {
      failed("the Start button isn't available.");
      return;
    }

    inFlight = true;
    let claimed = false;
    try {
      claimed = await claim();
    } catch (err) {
      console.warn("[Bitvest Plus] quest claim failed", err);
    }
    if (!claimed) {
      inFlight = false;
      setStatus("Another Bitvest tab is starting your quests.");
      recheckIn(CLAIM_MS); // take over if that tab doesn't manage it
      return;
    }
    if (!settings[KEY]) {
      inFlight = false; // switched off while claiming
      return;
    }

    setStatus("Starting your quests…");
    button.click();
    clearTimeout(outcomeTimer);
    outcomeTimer = setTimeout(() => {
      if (!inFlight) return;
      inFlight = false;
      failed("Bitvest didn't start them.");
    }, OUTCOME_MS);
  }

  function succeeded() {
    inFlight = false;
    clearTimeout(outcomeTimer);
    retryAt = 0;
    lastStartedAt = Date.now();
    ext.storage.local.set({ questLastStartedAt: lastStartedAt }).catch(() => {});
  }

  function failed(reason) {
    retryReason = reason;
    retryAt = Date.now() + RETRY_MS;
    setStatus(`Couldn't start quests: ${reason} Trying again at ${formatTime(retryAt)}.`, "error");
    recheckIn(RETRY_MS);
  }

  function enable() {
    remainingEl ??= document.querySelector(".quest-section .quest-time-remaining");
    if (remainingEl && !observer) {
      observer = new MutationObserver(check);
      observer.observe(remainingEl, { childList: true, characterData: true, subtree: true });
    }
    check();
  }

  function disable() {
    observer?.disconnect();
    observer = null;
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
