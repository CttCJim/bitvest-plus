// Bitvest Plus: PM alerts and flashing.
//
// PMs arrive in the Inbox room (.chat-section.chat-3). A received one has a
// .pm-participants b.pm without .pm-outgoing; data-chat-author is the sender.
// While the tab isn't in focus, a new PM can:
// - pop up a desktop alert (PM alerts),
// - flash the tab's title and badge its favicon with the count (Flash tab on new PMs),
// - flash the window's taskbar button (Flash taskbar on new PMs),
// - show the count on the extension's toolbar button (PM count on toolbar button).
// Each is its own switch, grouped under "PM notifications" (on), which turns
// them all off at once. Flashing stops as soon as you return to the tab.
(() => {
  "use strict";

  const B = BVPlus;
  const { ext, settings, define, onChange, el, switchRow, nest, addRow, onStart } = B;

  const INBOX = ".chat-section.chat-3 .chat-container";
  const FLASH_MS = 1000;

  define("pmOn", true); // the group's switch
  BVPlus.requires("pmOn", [[INBOX, "the PM Inbox"]]);
  define("pmAlerts", false);
  define("pmFlashTab", false);
  define("pmFlashTaskbar", false);
  define("pmBadge", false); // unread count on the toolbar button

  const seen = new Set();
  let unread = 0;
  let lastFrom = "";
  let flashTimer = 0;
  let flashPhase = false;
  let savedTitle = null;
  let attention = false;

  B.unreadPms = () => unread; // for the toolbar dashboard

  const on = (key) => settings.pmOn && settings[key];

  const msgId = (row) => Number(/^chat_(\d+)$/.exec(row.id || "")?.[1] || 0);
  const isIncoming = (row) => !!row.querySelector(".pm-participants b.pm:not(.pm-outgoing)");

  // ------------------------------------------------------------- flashing

  // Browsers slow timers in background tabs (Chrome to once a minute after
  // five minutes hidden), so every phase still shows the alert: the title
  // alternates between two versions that both carry the unread count, and
  // the favicon's count badge stays on until you come back.
  function tick() {
    flashPhase = !flashPhase;
    if (!on("pmFlashTab")) return;
    savedTitle ??= document.title;
    document.title = flashPhase ? `(${unread}) PM from ${lastFrom}` : `(${unread}) ${savedTitle}`;
  }

  function startFlash() {
    if (on("pmFlashTab")) {
      B.favicon?.alert(unread);
      flashPhase = false;
      tick(); // shows the new count straight away
      if (!flashTimer) flashTimer = setInterval(tick, FLASH_MS);
    }
    if (on("pmFlashTaskbar") && !attention) {
      attention = true;
      ext.runtime.sendMessage({ type: "attention", on: true }).catch(() => {});
    }
    showBadge();
  }

  // The unread count on the extension's toolbar button (this tab only).
  let badgeShown = false;
  function showBadge() {
    const count = on("pmBadge") ? unread : 0;
    if (!count && !badgeShown) return;
    badgeShown = count > 0;
    ext.runtime.sendMessage({ type: "badge", count }).catch(() => {});
  }

  function stopFlash() {
    clearInterval(flashTimer);
    flashTimer = 0;
    if (savedTitle !== null) {
      document.title = savedTitle;
      savedTitle = null;
    }
    B.favicon?.alert(0);
    if (attention) {
      attention = false;
      ext.runtime.sendMessage({ type: "attention", on: false }).catch(() => {});
    }
  }

  function seenByUser() {
    if (!B.isFocused()) return;
    unread = 0;
    stopFlash();
    showBadge();
  }

  // ---------------------------------------------------------------- PMs

  function handle(row) {
    const id = msgId(row);
    if (!id || seen.has(id)) return;
    seen.add(id);
    if (!isIncoming(row)) return;
    const from = B.cleanName(row.dataset.chatAuthor) || "someone";
    const text = row.querySelector(".pm-body")?.textContent.trim() || "";

    // Tip and rain PMs get their own alert from Tip & rain alerts while it's on.
    const money = /^\[TIP\]/i.test(row.dataset.chatAuthor || "") || /^rainbot$/i.test(row.dataset.chatAuthor || "");
    if (on("pmAlerts") && !(money && settings.tipAlerts)) {
      B.notify({ key: `pm:${id}`, slot: `pm:${from.toLowerCase()}`, title: `PM from ${from}`, message: text, feature: "PM alerts" });
    }
    if (!B.isFocused()) {
      unread += 1;
      lastFrom = from;
      startFlash();
    }
  }

  onStart(() => {
    const inbox = document.querySelector(INBOX);
    if (!inbox) return; // not logged in, or Bitvest changed its chat
    for (const row of inbox.querySelectorAll(".msg")) seen.add(msgId(row));
    new MutationObserver((muts) => {
      for (const m of muts)
        for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains("msg")) handle(n);
    }).observe(inbox, { childList: true });

    window.addEventListener("focus", seenByUser);
    document.addEventListener("visibilitychange", seenByUser);
  });

  // Switching a flash off mid-flash stops that part straight away.
  const stopTab = () => {
    if (on("pmFlashTab")) return;
    clearInterval(flashTimer);
    flashTimer = 0;
    if (savedTitle !== null) document.title = savedTitle;
    savedTitle = null;
    B.favicon?.alert(0);
  };
  const stopTaskbar = () => {
    if (!on("pmFlashTaskbar") && attention) {
      attention = false;
      ext.runtime.sendMessage({ type: "attention", on: false }).catch(() => {});
    }
  };
  onChange("pmFlashTab", stopTab);
  onChange("pmBadge", showBadge);
  onChange("pmFlashTaskbar", stopTaskbar);
  onChange("pmOn", () => {
    stopTab();
    stopTaskbar();
    showBadge();
  });

  addRow("chat", () =>
    nest("pmOn", switchRow("pmOn", "PM notifications", { short: "Know when a PM arrives.", full: "Ways to know a PM arrived while you're in another tab or window." }), [
      () => switchRow("pmAlerts", "PM alerts", { short: "When the Bitvest tab isn't in focus.", full: "Desktop alert when you get a PM and the Bitvest tab isn't in focus." }),
      () => switchRow("pmFlashTab", "Flash tab on new PMs", { short: "The title flashes and the icon shows the count.", full: "Flash the tab's title and show the unread count on its icon until you come back." }),
      () => switchRow("pmFlashTaskbar", "Flash taskbar on new PMs", "The browser's taskbar button flashes."),
      () =>
        switchRow(
          "pmBadge",
          "PM count on toolbar button",
          { short: "On the Bitvest Plus button (pin it to see it).", full: "Show how many PMs are waiting on the Bitvest Plus button next to the address bar (pin it to see it)." }
        ),
    ]),
    10
  );
})();
