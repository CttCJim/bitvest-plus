// Bitvest Plus: visible chat times. Bitvest keeps each message's send time
// (data-chat-sent-at, in seconds) on its name link and shows the full date
// only on hover. This puts the time, like "[12:55 PM]", in front of the name
// instead. Bitvest's own short "mm:ss" time (its Chat Times: Always option) is
// hidden while this is on, so the two don't double up. Off by default.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, onChange, el, switchRow, addRow, onStart } = B;

  define("chatTimes", false);
  BVPlus.requires("chatTimes", [
    [".chat-section .chat-container", "the chat"],
    ["[data-chat-sent-at]", "the send time on chat messages"],
  ], { loggedIn: false });

  const SENT = "[data-chat-sent-at]";
  const format = (seconds) => {
    const d = new Date(Number(seconds) * 1000);
    return isNaN(d) ? "" : `[${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}]`;
  };

  function stamp(msg) {
    const sent = msg.querySelector(SENT);
    if (!sent || msg.querySelector(".bvplus-chat-time")) return;
    const text = format(sent.getAttribute("data-chat-sent-at"));
    if (text) sent.before(el("span", { className: "bvplus-chat-time", textContent: text + " " }));
  }

  const observer = new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1 && n.classList.contains("msg")) stamp(n);
  });

  function apply() {
    observer.disconnect();
    const on = settings.chatTimes;
    document.body.classList.toggle("bvplus-chat-times", on);
    if (!on) {
      document.querySelectorAll(".bvplus-chat-time").forEach((n) => n.remove());
      return;
    }
    for (const box of document.querySelectorAll(".chat-section .chat-container")) {
      box.querySelectorAll(".msg").forEach(stamp);
      observer.observe(box, { childList: true });
    }
  }

  onStart(() => {
    apply();
    onChange("chatTimes", apply);
  });

  addRow("chat", () => switchRow("chatTimes", "Chat timestamps", "Show the time before each name in chat, like [12:55 PM] Name: Hi."));
})();
