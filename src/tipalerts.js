// Bitvest Plus: Tip & rain alerts.
//
// What Bitvest shows (seen on the live site):
// - A tip to you arrives in your PM Inbox (chat room 3) from "[TIP] Name":
//   "Tipped you 0.00020000 BTC!".
// - A rain someone sends you arrives there from RainBot:
//   "Cool rained you 0.00100000 LTC!".
// - The regular TOK rain is a RainBot line in a public room:
//   "☔ @denny27 won 26,965, @anel 9,991, … ☔". Long lists can be cut short,
//   so not finding your name there doesn't prove you weren't rained on; the
//   "every rain" option says so instead of guessing.
// - A rainbow rain is several RainBot lines sent in the same second: "Rainbow
//   Rain! VIP bonuses included. @BEWAT3R won 107,428 (+3,759); …", then
//   "Double Rainbow! …", "Triple Rainbow! …". They're read as one rain.
// - A coin rain is one line: "Promo rained 0.03000000 ETH in total to: Aazzah,
//   Beckham, …!". Everyone in it also gets the RainBot PM above.
// Only messages that arrive after the page loaded count (not the backlog).
// While this is on, PM alerts leave these messages to it (see pms.js).
(() => {
  "use strict";

  const { settings, define, el, switchRow, selectRow, nest, addRow, onStart, onChange, notify, playSound, playOnce, SOUNDS } =
    BVPlus;

  const KEY = "tipAlerts";
  define(KEY, false);
  define("tipAlertTips", true);
  define("tipAlertRain", true);
  define("tipAlertAllRain", false);
  define("tipAlertSound", "coin");
  BVPlus.requires(KEY, [[".chat-section.chat-3 .chat-container", "the PM Inbox"]]);

  const INBOX_ROOM = "3";
  const msgId = (row) => /^chat_(\d+)$/.exec(row.id || "")?.[1] || "";
  const textOf = (node) => (node?.textContent || "").replace(/\s+/g, " ").trim();
  const me = () => textOf(document.querySelector(".self-username"));
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();

  function alert(key, title, message) {
    const sound = settings.tipAlertSound;
    notify({ key, slot: key, title, message, feature: "Tip & rain alerts", sound });
    playOnce(key, sound); // also while Bitvest is in focus, when there's no desktop alert
  }

  // A message in the PM Inbox.
  function inboxMessage(row, id) {
    if (!row.querySelector(".pm-participants b.pm:not(.pm-outgoing)")) return; // one you sent
    const author = row.dataset.chatAuthor || "";
    const body = textOf(row.querySelector(".pm-body"));
    const tip = /^\[TIP\]\s*(.+)$/i.exec(author);
    if (tip && settings.tipAlertTips) {
      const amount = /^Tipped you (.+?)!?$/i.exec(body)?.[1] || body;
      alert(`tip:${id}`, `${tip[1]} tipped you ${amount}`, "From Bitvest's tip PM in your Inbox.");
      return;
    }
    if (same(author, "RainBot") && settings.tipAlertRain) {
      const rain = /^(.+?) rained you (.+?)!?$/i.exec(body);
      if (rain) alert(`rain:${id}`, `${rain[1]} rained on you: ${rain[2]}`, "From RainBot's PM in your Inbox.");
    }
  }

  // A RainBot line in a public room. Lines sent in the same second are parts
  // of one rain, so wait a moment for the rest before alerting.
  const PARTS_MS = 400;
  const rains = new Map(); // room + time sent -> { id, texts, timer }
  function publicRain(row, id, room) {
    if (!same(row.dataset.chatAuthor || "", "RainBot")) return;
    const text = textOf(row).replace(/^\d+:\d+/, "");
    const coin = /([^\s:]+) rained (\S+ [A-Z]+) in total to: (.+?)!?$/.exec(text);
    if (coin) {
      const names = coin[3].split(",").map((n) => n.trim());
      if (settings.tipAlertAllRain && !names.some((n) => same(n, me()))) {
        alert(`rain:${id}`, `${coin[1]} rained ${coin[2]} in chat`, `On ${names.length} users. Your name isn't among them.`);
      }
      return;
    }
    if (!/\bwon\b/i.test(text)) return;
    const slot = `${room}:${row.querySelector("[data-chat-sent-at]")?.dataset.chatSentAt || id}`;
    const rain = rains.get(slot) || { id, texts: [] };
    rains.set(slot, rain);
    rain.texts.push(text);
    clearTimeout(rain.timer);
    rain.timer = setTimeout(() => {
      rains.delete(slot);
      finishRain(rain);
    }, PARTS_MS);
  }

  // "@name won 1,234, @other 567, …" or "@name won 1,234 (+56); @other won …".
  function finishRain({ id, texts }) {
    const text = texts.join(" ");
    const rainbow = /\brainbow\b/i.test(text);
    const winners = [...text.matchAll(/@([A-Za-z0-9_.-]+)\s+(?:won\s+)?([\d,.]+\s*[KMB]?)/g)].map((m) => ({
      name: m[1],
      amount: m[2].trim().replace(/[,.]+$/, ""), // the comma before the next name
    }));
    if (!winners.length) return;
    const mine = me() && winners.find((w) => same(w.name, me()));
    if (mine && settings.tipAlertRain) {
      alert(
        `rain:${id}`,
        `You won ${mine.amount} TOK in the ${rainbow ? "rainbow rain" : "rain"}`,
        `RainBot's rain in chat: ${winners.length} names shown.`
      );
    } else if (!mine && settings.tipAlertAllRain) {
      alert(
        `rain:${id}`,
        rainbow ? "Rainbow rain in chat" : "Rain in chat",
        `RainBot rained on ${winners.length} users shown in chat. Your name isn't among them, but Bitvest may have cut the list short.`
      );
    }
  }

  const seen = new Set();
  function handle(row, room) {
    const id = msgId(row);
    if (!id || seen.has(id)) return;
    seen.add(id);
    if (!settings[KEY]) return;
    if (room === INBOX_ROOM) inboxMessage(row, id);
    else publicRain(row, id, room);
  }

  onStart(() => {
    for (const section of document.querySelectorAll(".chat-section")) {
      const room = /\bchat-(\d+)\b/.exec(section.className)?.[1];
      const box = section.querySelector(".chat-container");
      if (!room || !box) continue;
      for (const row of box.querySelectorAll(".msg")) seen.add(msgId(row)); // backlog
      new MutationObserver((muts) => {
        for (const m of muts)
          for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains("msg")) handle(n, room);
      }).observe(box, { childList: true });
    }
  });

  addRow("chat", () => {
    const test = el("button", { type: "button", className: "bvplus-link-button", textContent: "Play it" });
    test.addEventListener("click", (e) => {
      e.preventDefault();
      playSound(settings.tipAlertSound);
    });
    const soundRow = selectRow("tipAlertSound", "Tip alert sound", { short: "Plays even while you're looking at Bitvest.", full: "Played for each tip or rain picked above, in one Bitvest tab, even while Bitvest is in focus. Browsers only let a page play sound after you've clicked on it once." }, SOUNDS);
    soundRow.querySelector(".bvplus-setting-text")?.append(test);
    const showTest = () => (test.hidden = settings.tipAlertSound === "none");
    showTest();
    onChange("tipAlertSound", showTest);
    return nest(KEY, switchRow(KEY, "Tip & rain alerts", "Know when someone tips you or it rains on you."), [
      () => switchRow("tipAlertTips", "Tips to you", "A desktop alert when someone tips you."),
      () =>
        switchRow(
          "tipAlertRain",
          "Rain to you",
          { short: "Someone rains on you, or RainBot names you.", full: "A desktop alert when someone rains on you, or RainBot's rain in chat names you." }
        ),
      () =>
        switchRow(
          "tipAlertAllRain",
          "Every rain in chat",
          { short: "RainBot rains that don't show your name, too.", full: "Also alert for RainBot rains that don't show your name. Long lists get cut short in chat, so you may still have won." }
        ),
      soundRow,
    ]);
  }, 20);
})();
