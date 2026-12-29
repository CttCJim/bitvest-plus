// Bitvest Plus: Chat timestamps. With Bitvest's own Chat Times setting on
// "Always", each message starts with the minutes and seconds it was sent. This
// writes that time with the hour instead, in your computer's time zone.
//
// Bitvest puts a .chat-time in every row, right before the element carrying the
// time sent (data-chat-sent-at, in seconds), and hides it on "On hover".
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, onChange, selectRow, addRow, onStart } = B;

  const FORMATS = [
    { value: "ms", label: "MM:SS (Bitvest's)" },
    { value: "hms", label: "HH:MM:SS" },
    { value: "hm", label: "HH:MM" },
  ];
  define("chatTimeFormat", "ms");

  function format(seconds) {
    const d = new Date(seconds * 1000);
    const [h, m, s] = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0"));
    return { hms: `${h}:${m}:${s}`, hm: `${h}:${m}` }[settings.chatTimeFormat] || `${m}:${s}`;
  }

  function stamp(root) {
    for (const time of root.querySelectorAll(".chat-time")) {
      const sent = Number(time.nextElementSibling?.dataset.chatSentAt);
      if (!(sent > 0)) continue;
      const text = format(sent);
      if (time.textContent !== text) time.textContent = text;
    }
  }

  onStart(() => {
    const rooms = document.querySelectorAll(".chat-section .chat-container");
    const all = () => rooms.forEach(stamp);
    if (settings.chatTimeFormat !== "ms") all();
    onChange("chatTimeFormat", all);
    const seen = new MutationObserver((changes) => {
      if (settings.chatTimeFormat === "ms") return;
      for (const c of changes) for (const n of c.addedNodes) if (n.nodeType === 1) stamp(n);
    });
    rooms.forEach((room) => seen.observe(room, { childList: true }));
  });

  addRow("chat", () =>
    selectRow(
      "chatTimeFormat",
      "Chat timestamps",
      { short: "Needs Bitvest's Chat Times on Always.", full: "How the time before each chat message looks. Bitvest shows it when its own Chat Times setting is on Always." },
      FORMATS
    )
  , 60);
})();
